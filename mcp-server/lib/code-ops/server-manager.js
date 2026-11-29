/**
 * Language-server manager (E-356, T:4162): one server per language and
 * project folder, started on the first call that needs it, kept warm for the
 * session, stopped after it has been idle, and killed with the MCP server.
 *
 * Lazy because they are heavy (T:4160: ~1.5 GB gopls, ~1.8 GB tsserver on
 * web/, ~1 GB Dart). One per folder because a server's view is its workspace
 * folder (api/, web/, mobile/), and this repo has no go.work to join them.
 *
 * The manager is also what keeps a warm server's view of the files true.
 * The agent edits files between calls without telling anyone, and gopls in
 * particular trusts the client to report file changes. Before every query the
 * handle re-syncs: open documents whose disk content moved get didChange, and
 * files git sees as changed since the last sync are sent as
 * workspace/didChangeWatchedFiles.
 */

import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { LspConnection } from './lsp-connection.js';
import { NotAvailableError } from './languages.js';
import { changedBetween, dirtyUnder, gitHead, toRel } from './checkout.js';

export const DEFAULT_IDLE_MS = 15 * 60 * 1000;
const MAX_OPEN_DOCUMENTS = 64;
const MAX_WATCH_EVENTS = 5000;

/** What the client tells every server it can do. */
export const CLIENT_CAPABILITIES = Object.freeze({
  general: { positionEncodings: ['utf-16'] },
  window: { workDoneProgress: true },
  workspace: {
    workspaceFolders: true,
    configuration: true,
    applyEdit: false,
    workspaceEdit: { documentChanges: true, resourceOperations: ['create', 'rename', 'delete'] },
    didChangeWatchedFiles: { dynamicRegistration: true },
    fileOperations: { willRename: true, didRename: true },
  },
  textDocument: {
    synchronization: { didSave: false, willSave: false, dynamicRegistration: false },
    references: {},
    documentSymbol: { hierarchicalDocumentSymbolSupport: true },
    definition: { linkSupport: true },
    rename: { prepareSupport: true },
    codeAction: {
      resolveSupport: { properties: ['edit'] },
      codeActionLiteralSupport: {
        codeActionKind: { valueSet: ['source', 'source.organizeImports', 'refactor', 'quickfix'] },
      },
    },
  },
});

function mtimeOf(abs) {
  try {
    return statSync(abs).mtimeMs;
  } catch {
    return null;
  }
}

/**
 * A running server for one folder, with the documents it has open and the
 * git snapshot it was last synced to.
 */
export class ServerHandle {
  constructor({ language, folder, root, connection, initializeResult, startedAt, now }) {
    this.language = language;
    this.folder = folder;
    this.root = root;
    this.connection = connection;
    this.capabilities = initializeResult?.capabilities || {};
    this.serverInfo = initializeResult?.serverInfo || { name: language.id };
    this.startedAt = startedAt;
    this.now = now;
    this.everReady = false;
    this.open = new Map(); // abs → { version, text }
    this.snapshot = null; // { head, mtimes: Map rel → mtime }
    this.lastUsed = now();
  }

  get folderRel() {
    return toRel(this.root, this.folder);
  }

  /** The server name and version as reported, for results. */
  describe() {
    let version = this.serverInfo.version;
    // gopls reports its whole build info as a JSON string; keep the version.
    if (typeof version === 'string' && version.startsWith('{')) {
      try {
        const info = JSON.parse(version);
        version = info.Version || info.Main?.Version;
      } catch {
        version = version.slice(0, 40);
      }
    }
    return { name: this.serverInfo.name || this.language.id, ...(version && { version }) };
  }

  takeSnapshot() {
    const rel = this.folderRel;
    const mtimes = new Map();
    for (const p of dirtyUnder(this.root, rel)) mtimes.set(p, mtimeOf(path.join(this.root, p)));
    return { head: gitHead(this.root), mtimes };
  }

  /**
   * Bring the server's view up to date with the disk. Cheap when nothing
   * changed: one `git status` of the folder.
   */
  sync() {
    const conn = this.connection;
    for (const [abs, doc] of [...this.open.entries()]) {
      let text;
      try {
        text = readFileSync(abs, 'utf8');
      } catch {
        conn.notify('textDocument/didClose', { textDocument: { uri: pathToFileURL(abs).href } });
        this.open.delete(abs);
        continue;
      }
      if (text !== doc.text) {
        doc.version++;
        doc.text = text;
        conn.notify('textDocument/didChange', {
          textDocument: { uri: pathToFileURL(abs).href, version: doc.version },
          contentChanges: [{ text }],
        });
      }
    }

    const current = this.takeSnapshot();
    if (this.snapshot) {
      const changed = new Set();
      for (const [p, m] of current.mtimes) if (this.snapshot.mtimes.get(p) !== m) changed.add(p);
      for (const p of this.snapshot.mtimes.keys()) if (!current.mtimes.has(p)) changed.add(p);
      if (this.snapshot.head && current.head && this.snapshot.head !== current.head) {
        for (const p of changedBetween(this.root, this.snapshot.head, current.head, this.folderRel)) changed.add(p);
      }
      this.notifyWatched([...changed]);
    }
    this.snapshot = current;
  }

  /** Report repo-relative paths as created/changed/deleted, from what is on disk now. */
  notifyWatched(relPaths) {
    if (relPaths.length === 0) return;
    const changes = relPaths.slice(0, MAX_WATCH_EVENTS).map((p) => {
      const abs = path.join(this.root, p);
      const exists = mtimeOf(abs) !== null;
      return { uri: pathToFileURL(abs).href, type: exists ? 2 : 3 };
    });
    this.connection.notify('workspace/didChangeWatchedFiles', { changes });
  }

  /** Open `abs` (or refresh it) so the server answers about the current text. */
  ensureOpen(abs) {
    const text = readFileSync(abs, 'utf8');
    const doc = this.open.get(abs);
    const uri = pathToFileURL(abs).href;
    if (doc) {
      this.open.delete(abs);
      this.open.set(abs, doc); // most recently used last
      if (doc.text !== text) {
        doc.version++;
        doc.text = text;
        this.connection.notify('textDocument/didChange', { textDocument: { uri, version: doc.version }, contentChanges: [{ text }] });
      }
      return doc;
    }
    if (this.open.size >= MAX_OPEN_DOCUMENTS) {
      const [oldest] = this.open.keys();
      this.connection.notify('textDocument/didClose', { textDocument: { uri: pathToFileURL(oldest).href } });
      this.open.delete(oldest);
    }
    const fresh = { version: 1, text };
    this.open.set(abs, fresh);
    this.connection.notify('textDocument/didOpen', {
      textDocument: { uri, languageId: this.language.languageIdFor(abs), version: 1, text },
    });
    return fresh;
  }

  /**
   * Sync, open the file, and wait until the server has finished loading.
   * The first call waits for the project load; later ones only for whatever
   * the open itself started (a file in a new tsconfig project, say).
   *
   * @returns {Promise<{ms: number, complete: boolean}>}
   */
  async prepare(abs, { maxMs = 120000 } = {}) {
    this.lastUsed = this.now();
    const started = this.now();
    this.sync();
    this.ensureOpen(abs);
    const ready = await this.connection.waitForReady({ graceMs: this.everReady ? 300 : 3000, maxMs });
    if (ready.complete) this.everReady = true;
    return { ms: this.now() - started, complete: ready.complete, sinceStartMs: this.now() - this.startedAt };
  }

  request(method, params, options) {
    this.lastUsed = this.now();
    return this.connection.request(method, params, options);
  }

  notify(method, params) {
    this.connection.notify(method, params);
  }

  /** After this process wrote files itself: tell the server, and move the snapshot on. */
  afterWrite(relPaths, renames = []) {
    if (renames.length > 0 && this.capabilities.workspace?.fileOperations?.didRename) {
      this.notify('workspace/didRenameFiles', {
        files: renames.map(({ from, to }) => ({
          oldUri: pathToFileURL(path.join(this.root, from)).href,
          newUri: pathToFileURL(path.join(this.root, to)).href,
        })),
      });
    }
    this.sync();
    this.notifyWatched(relPaths);
  }
}

/**
 * Starts and keeps servers. Everything with side effects is injected, so the
 * manager is tested with a fake LSP over stdio and no real server installed.
 */
export class LanguageServerManager {
  constructor({
    spawnConnection = (cmd, args, opts) => LspConnection.spawn(cmd, args, opts),
    idleMs = Number(process.env.EZMODO_CODE_OPS_IDLE_MS) || DEFAULT_IDLE_MS,
    env = process.env,
    now = () => Date.now(),
    processId = process.pid,
  } = {}) {
    this.spawnConnection = spawnConnection;
    this.idleMs = idleMs;
    this.env = env;
    this.now = now;
    this.processId = processId;
    this.handles = new Map(); // key → Promise<ServerHandle>
    this.live = new Map(); // key → ServerHandle, once started
    this.timers = new Map();
  }

  key(language, folder) {
    return `${language.id}:${folder}`;
  }

  /**
   * The handle for this language and folder, starting the server if needed.
   * Throws NotAvailableError, naming the fix, when the server or one of its
   * prerequisites is missing. Never returns a server that cannot answer
   * fully without saying so.
   */
  async acquire(language, folder, root) {
    const problems = language.prerequisites(folder, this.env, root);
    if (problems.length > 0) {
      const [first] = problems;
      throw new NotAvailableError(
        `${language.name} code operations are not available in ${toRel(root, folder) || '.'}: ${first.problem}`,
        { language: language.id, fix: first.fix }
      );
    }
    const key = this.key(language, folder);
    let pending = this.handles.get(key);
    if (pending) {
      const handle = await pending.catch(() => null);
      if (handle && !handle.connection.exited) {
        this.touch(key, handle);
        return handle;
      }
      this.handles.delete(key);
    }
    pending = this.start(language, folder, root);
    this.handles.set(key, pending);
    try {
      const handle = await pending;
      this.live.set(key, handle);
      this.touch(key, handle);
      return handle;
    } catch (error) {
      this.handles.delete(key);
      throw error;
    }
  }

  async start(language, folder, root) {
    const { command, args } = language.resolveServer(this.env);
    const startedAt = this.now();
    const folderUri = pathToFileURL(folder).href;
    const workspaceFolders = [{ uri: folderUri, name: path.basename(folder) }];
    const connection = this.spawnConnection(command, args, {
      cwd: folder,
      onServerRequest: (method) => (method === 'workspace/workspaceFolders' ? workspaceFolders : null),
    });
    let initializeResult;
    try {
      initializeResult = await connection.request('initialize', {
        processId: this.processId,
        clientInfo: { name: 'ezmodo-mcp-server' },
        rootUri: folderUri,
        rootPath: folder,
        workspaceFolders,
        initializationOptions: language.initializationOptions(folder, root),
        capabilities: CLIENT_CAPABILITIES,
      }, { timeoutMs: 60000 });
      connection.notify('initialized', {});
    } catch (error) {
      connection.kill();
      if (error.code === 'ENOENT') {
        throw new NotAvailableError(`${command} could not be started (not found)`, { language: language.id });
      }
      throw new Error(`${language.name} language server failed to start: ${error.message}`);
    }
    const handle = new ServerHandle({ language, folder, root, connection, initializeResult, startedAt, now: this.now });
    handle.snapshot = handle.takeSnapshot();
    return handle;
  }

  touch(key, handle) {
    clearTimeout(this.timers.get(key));
    const timer = setTimeout(() => {
      if (this.now() - handle.lastUsed >= this.idleMs) this.stop(key);
      else this.touch(key, handle);
    }, this.idleMs);
    timer.unref?.();
    this.timers.set(key, timer);
  }

  async stop(key) {
    clearTimeout(this.timers.get(key));
    this.timers.delete(key);
    const pending = this.handles.get(key);
    this.handles.delete(key);
    this.live.delete(key);
    const handle = await pending?.catch(() => null);
    await handle?.connection.shutdown();
  }

  /** Stop every server. */
  async shutdownAll() {
    await Promise.all([...this.handles.keys()].map((key) => this.stop(key)));
  }

  /** Synchronous last resort, for process exit: promises cannot run there. */
  killAll() {
    for (const handle of this.live.values()) handle.connection.kill();
    for (const timer of this.timers.values()) clearTimeout(timer);
  }

  /** What is running, for diagnostics and tests. */
  async running() {
    const out = [];
    for (const [key, pending] of this.handles) {
      const handle = await pending.catch(() => null);
      if (handle && !handle.connection.exited) out.push({ key, pid: handle.connection.pid });
    }
    return out;
  }
}

let shared = null;

/**
 * The process-wide manager. The stdio MCP server is one process per session,
 * so this is "kept warm for the session". Servers die with this process:
 * killed on exit, and they also watch our pid (processId in initialize).
 */
export function getManager() {
  if (!shared) {
    shared = new LanguageServerManager();
    process.once('exit', () => shared?.killAll());
  }
  return shared;
}

/** Test seam: replace the shared manager. */
export function setManagerForTests(manager) {
  shared = manager;
}

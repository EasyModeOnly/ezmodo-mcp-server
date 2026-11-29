#!/usr/bin/env node
// T:4160 spike (E:356 code operations): drive gopls, typescript-language-server
// and the Dart analysis server over stdio JSON-RPC from Node, and time cold
// start, find-references and a rename computed as a WorkspaceEdit.
//
// It NEVER applies an edit: rename / willRenameFiles / organizeImports results
// are counted and thrown away, and a workspace/applyEdit request from a server
// is answered { applied: false }.
//
// Usage (from the repo root):
//   node mcp-server/scripts/spike-lsp/spike.mjs [go|ts-web|ts-mcp|dart ...] [--json]
//   TSLS=/path/to/typescript-language-server/lib/cli.mjs  (else resolved from PATH / node_modules)
//   GOPLS=/path/to/gopls                                  (else PATH, then $(go env GOPATH)/bin/gopls)

import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { resolve, join, basename } from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO = resolve(process.cwd());

// ---------------------------------------------------------------- client --

class LspClient {
  constructor(cmd, args, opts = {}) {
    this.cmd = cmd;
    this.args = args;
    this.opts = opts;
    this.nextId = 1;
    this.pending = new Map();
    this.buf = Buffer.alloc(0);
    this.progress = { begun: 0, ended: 0, lastEndAt: null, titles: new Set() };
    this.lastAnalyzerIdleAt = null;
    this.stderr = '';
    this.serverRequests = new Map();
  }

  start() {
    this.t0 = performance.now();
    this.proc = spawn(this.cmd, this.args, { cwd: this.opts.cwd, env: { ...process.env, ...this.opts.env } });
    this.proc.stdout.on('data', (d) => this.onData(d));
    this.proc.stderr.on('data', (d) => { this.stderr += d.toString(); });
    this.proc.on('exit', (code) => {
      for (const { reject } of this.pending.values()) reject(new Error(`server exited (${code})`));
      this.pending.clear();
    });
  }

  elapsed() { return performance.now() - this.t0; }

  send(msg) {
    const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...msg }), 'utf8');
    this.proc.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
    this.proc.stdin.write(body);
  }

  request(method, params, timeoutMs = 180000) {
    const id = this.nextId++;
    return new Promise((res, rej) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rej(new Error(`${method} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); res(v); },
        reject: (e) => { clearTimeout(timer); rej(e); },
      });
      this.send({ id, method, params });
    });
  }

  notify(method, params) { this.send({ method, params }); }

  onData(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    for (;;) {
      const sep = this.buf.indexOf('\r\n\r\n');
      if (sep < 0) return;
      const header = this.buf.subarray(0, sep).toString();
      const m = /Content-Length: (\d+)/i.exec(header);
      if (!m) throw new Error(`bad header: ${header}`);
      const len = Number(m[1]);
      if (this.buf.length < sep + 4 + len) return;
      const msg = JSON.parse(this.buf.subarray(sep + 4, sep + 4 + len).toString('utf8'));
      this.buf = this.buf.subarray(sep + 4 + len);
      this.dispatch(msg);
    }
  }

  dispatch(msg) {
    if (msg.id !== undefined && msg.method === undefined) {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(`${msg.error.code}: ${msg.error.message}`));
      else p.resolve(msg.result);
      return;
    }
    if (msg.id !== undefined) {
      this.serverRequests.set(msg.method, (this.serverRequests.get(msg.method) || 0) + 1);
      this.send({ id: msg.id, result: this.answerServerRequest(msg) });
      return;
    }
    if (msg.method === '$/progress') {
      const v = msg.params?.value || {};
      if (v.kind === 'begin') { this.progress.begun++; if (v.title) this.progress.titles.add(v.title); }
      if (v.kind === 'end') { this.progress.ended++; this.progress.lastEndAt = this.elapsed(); }
    }
    if (msg.method === '$/analyzerStatus' && msg.params?.isAnalyzing === false) {
      this.lastAnalyzerIdleAt = this.elapsed();
    }
  }

  answerServerRequest(msg) {
    switch (msg.method) {
    case 'workspace/configuration':
      return (msg.params?.items || []).map(() => null);
    case 'workspace/applyEdit':
      return { applied: false, failureReason: 'spike never applies edits' };
    case 'workspace/workspaceFolders':
      return this.opts.folders || null;
    default:
      return null; // client/registerCapability, window/workDoneProgress/create, ...
    }
  }

  async shutdown() {
    try { await this.request('shutdown', null, 10000); } catch { /* ignore */ }
    try { this.notify('exit', null); } catch { /* ignore */ }
    setTimeout(() => { try { this.proc.kill('SIGKILL'); } catch { /* gone */ } }, 3000).unref();
  }
}

// ----------------------------------------------------------------- utils --

// Resident memory of a process and all its descendants, in MB (Linux /proc).
function treeRssMb(rootPid) {
  const parent = new Map();
  const rss = new Map();
  for (const d of readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const stat = readFileSync(`/proc/${d}/stat`, 'utf8');
      const ppid = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
      parent.set(Number(d), ppid);
      const m = /VmRSS:\s+(\d+) kB/.exec(readFileSync(`/proc/${d}/status`, 'utf8'));
      rss.set(Number(d), m ? Number(m[1]) : 0);
    } catch { /* raced */ }
  }
  let total = 0;
  let procs = 0;
  for (const [pid] of parent) {
    for (let p = pid; p; p = parent.get(p)) {
      if (p === rootPid) { total += rss.get(pid) || 0; procs++; break; }
    }
  }
  return { mb: Math.round(total / 1024), procs };
}

function positionOf(text, re) {
  const m = re.exec(text);
  if (!m) throw new Error(`symbol ${re} not found`);
  const idx = m.index + m[0].indexOf(m[1]);
  const before = text.slice(0, idx).split('\n');
  return { line: before.length - 1, character: before[before.length - 1].length };
}

function countEdit(we) {
  if (!we) return { files: 0, edits: 0, fileOps: 0 };
  const files = new Set();
  let edits = 0;
  let fileOps = 0;
  for (const [uri, list] of Object.entries(we.changes || {})) { files.add(uri); edits += list.length; }
  for (const dc of we.documentChanges || []) {
    if (dc.kind) { fileOps++; continue; }
    files.add(dc.textDocument.uri);
    edits += dc.edits.length;
  }
  return { files: files.size, edits, fileOps };
}

function which(bin) {
  try { return execFileSync('which', [bin], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; }
}

function findGopls() {
  if (process.env.GOPLS) return process.env.GOPLS;
  const onPath = which('gopls');
  if (onPath) return onPath;
  try {
    const gopath = execFileSync('go', ['env', 'GOPATH'], { encoding: 'utf8' }).trim();
    const p = join(gopath, 'bin', 'gopls');
    if (existsSync(p)) return p;
  } catch { /* no go */ }
  return null;
}

function findTsls() {
  if (process.env.TSLS) return process.env.TSLS;
  const local = join(REPO, 'node_modules', 'typescript-language-server', 'lib', 'cli.mjs');
  if (existsSync(local)) return local;
  return which('typescript-language-server');
}

// --------------------------------------------------------------- targets --

const TARGETS = {
  go: () => ({
    cmd: findGopls(), args: ['serve'], root: 'api', languageId: 'go',
    file: 'api/internal/core/refs/format.go', symbol: /func (Format)\(/, newName: 'FormatRefSpike',
    movedTo: 'api/internal/core/refs/format_spike.go',
  }),
  'ts-web': () => {
    const tsls = findTsls();
    return {
      cmd: tsls && tsls.endsWith('.mjs') ? process.execPath : tsls, args: tsls && tsls.endsWith('.mjs') ? [tsls, '--stdio'] : ['--stdio'],
      root: 'web', languageId: 'typescript',
      file: 'web/src/lib/utils.ts', symbol: /export function (cn)\(/, newName: 'cnSpike',
      movedTo: 'web/src/lib/utils-spike.ts',
    };
  },
  'ts-mcp': () => {
    const t = TARGETS['ts-web']();
    return {
      ...t, root: 'mcp-server', languageId: 'javascript',
      file: 'mcp-server/lib/http-client.js', symbol: /export async function (callEzmodoAPI)\b/, newName: 'callEzmodoApiSpike',
      movedTo: 'mcp-server/lib/http-client-spike.js',
    };
  },
  dart: () => ({
    cmd: which('dart'), args: ['language-server', '--protocol=lsp', '--client-id=ezmodo-spike', '--client-version=0'],
    root: 'mobile', languageId: 'dart',
    file: 'mobile/lib/services/auth_service.dart', symbol: /class (AuthService)\b/, newName: 'AuthServiceSpike',
    movedTo: 'mobile/lib/services/auth_service_spike.dart',
    initializationOptions: { onlyAnalyzeProjectsWithOpenFiles: false, allowOpenUri: true },
  }),
};

// ------------------------------------------------------------------- run --

async function time(fn) {
  const t = performance.now();
  try {
    const value = await fn();
    return { ms: Math.round(performance.now() - t), value };
  } catch (e) {
    return { ms: Math.round(performance.now() - t), error: e.message };
  }
}

function waitReady(c, timeoutMs) {
  return new Promise((res) => {
    const startedAt = c.elapsed();
    const iv = setInterval(() => {
      const p = c.progress;
      const progressDone = p.begun > 0 && p.ended >= p.begun;
      // tsserver on a JS folder with no jsconfig reports no progress at all.
      const quietNoProgress = p.begun === 0 && c.elapsed() - startedAt > 3000;
      if (progressDone || quietNoProgress || c.elapsed() - startedAt > timeoutMs) {
        clearInterval(iv);
        res(Math.round(c.elapsed()));
      }
    }, 25);
  });
}

async function runTarget(name) {
  const t = TARGETS[name]();
  const out = { target: name, root: t.root, file: t.file };
  if (!t.cmd) { out.error = 'server binary not found'; return out; }
  out.server = t.cmd === process.execPath ? t.args[0] : t.cmd;

  const rootAbs = join(REPO, t.root);
  const folders = [{ uri: pathToFileURL(rootAbs).href, name: basename(rootAbs) }];
  const c = new LspClient(t.cmd, t.args, { cwd: rootAbs, folders });
  c.start();

  const init = await time(() => c.request('initialize', {
    processId: process.pid,
    clientInfo: { name: 'ezmodo-spike', version: '0' },
    rootUri: folders[0].uri,
    workspaceFolders: folders,
    initializationOptions: t.initializationOptions || {},
    capabilities: {
      window: { workDoneProgress: true },
      workspace: {
        workspaceEdit: { documentChanges: true, resourceOperations: ['create', 'rename', 'delete'] },
        workspaceFolders: true, configuration: true,
        fileOperations: { willRename: true, didRename: true },
      },
      textDocument: {
        rename: { prepareSupport: true },
        references: {}, definition: {},
        codeAction: { codeActionLiteralSupport: { codeActionKind: { valueSet: ['source.organizeImports', 'refactor'] } } },
        synchronization: { didSave: true },
      },
    },
  }));
  if (init.error) { out.error = `initialize: ${init.error}`; out.stderr = c.stderr.slice(-2000); await c.shutdown(); return out; }
  const caps = init.value.capabilities || {};
  out.serverInfo = init.value.serverInfo && { name: init.value.serverInfo.name,
    version: String(init.value.serverInfo.version || '').slice(0, 80) };
  out.capabilities = {
    rename: !!caps.renameProvider, prepareRename: !!caps.renameProvider?.prepareProvider,
    willRenameFiles: !!caps.workspace?.fileOperations?.willRename,
    codeActionKinds: caps.codeActionProvider?.codeActionKinds || (caps.codeActionProvider ? ['(any)'] : []),
  };
  out.initializeMs = init.ms;
  c.notify('initialized', {});

  const fileAbs = join(REPO, t.file);
  const text = readFileSync(fileAbs, 'utf8');
  const uri = pathToFileURL(fileAbs).href;
  const position = positionOf(text, t.symbol);
  c.notify('textDocument/didOpen', { textDocument: { uri, languageId: t.languageId, version: 1, text } });

  // Readiness: a server answers before it has loaded the project, with partial
  // results (tsserver returned 1 reference for `cn` instead of 650+). Wait for
  // its work-done progress to end (gopls, tsls and Dart all report it). Dart also
  // sends $/analyzerStatus, but an early isAnalyzing:false precedes the real run.
  out.readyMs = await waitReady(c, t.readyTimeoutMs || 120000);

  const refParams = { textDocument: { uri }, position, context: { includeDeclaration: true } };
  const ref1 = await time(() => c.request('textDocument/references', refParams));
  out.firstReferences = { ms: ref1.ms, sinceSpawnMs: Math.round(c.elapsed()), count: ref1.value?.length ?? null, error: ref1.error };
  const ref2 = await time(() => c.request('textDocument/references', refParams));
  out.warmReferences = { ms: ref2.ms, count: ref2.value?.length ?? null, error: ref2.error };

  const def = await time(() => c.request('textDocument/definition', { textDocument: { uri }, position }));
  out.definition = { ms: def.ms, error: def.error };

  if (out.capabilities.prepareRename) {
    const pr = await time(() => c.request('textDocument/prepareRename', { textDocument: { uri }, position }));
    out.prepareRename = { ms: pr.ms, ok: !!pr.value, error: pr.error };
  }
  const rn = await time(() => c.request('textDocument/rename', { textDocument: { uri }, position, newName: t.newName }));
  out.rename = { ms: rn.ms, ...countEdit(rn.value), error: rn.error };
  const rn2 = await time(() => c.request('textDocument/rename', { textDocument: { uri }, position, newName: t.newName + '2' }));
  out.warmRename = { ms: rn2.ms, ...countEdit(rn2.value), error: rn2.error };

  const oi = await time(() => c.request('textDocument/codeAction', {
    textDocument: { uri },
    range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
    context: { diagnostics: [], only: ['source.organizeImports'] },
  }));
  out.organizeImports = { ms: oi.ms, actions: oi.value?.length ?? null, error: oi.error,
    hasEdit: !!(oi.value || []).find((a) => a.edit), needsResolve: !!(oi.value || []).find((a) => !a.edit && !a.command) };

  if (out.capabilities.willRenameFiles) {
    const newUri = pathToFileURL(join(REPO, t.movedTo)).href;
    const wr = await time(() => c.request('workspace/willRenameFiles', { files: [{ oldUri: uri, newUri }] }));
    out.willRenameFiles = { ms: wr.ms, ...countEdit(wr.value), error: wr.error };
  }

  out.rss = treeRssMb(c.proc.pid);
  out.progress = { begun: c.progress.begun, ended: c.progress.ended, lastEndAtMs: c.progress.lastEndAt && Math.round(c.progress.lastEndAt),
    titles: [...c.progress.titles] };
  if (c.lastAnalyzerIdleAt) out.analyzerIdleAtMs = Math.round(c.lastAnalyzerIdleAt);
  out.serverRequests = Object.fromEntries(c.serverRequests);
  out.totalMs = Math.round(c.elapsed());
  await c.shutdown();
  return out;
}

const argv = process.argv.slice(2);
const json = argv.includes('--json');
const names = argv.filter((a) => !a.startsWith('--'));
for (const n of names.length ? names : Object.keys(TARGETS)) {
  if (!TARGETS[n]) { console.error(`unknown target ${n}`); continue; }
  const r = await runTarget(n);
  console.log(json ? JSON.stringify(r) : JSON.stringify(r, null, 2));
}
process.exit(0);

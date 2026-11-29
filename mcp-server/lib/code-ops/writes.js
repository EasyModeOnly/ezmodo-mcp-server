/**
 * Code-ops writes (E-356, DEC:258): rename_symbol, move_file and
 * organize_imports share one path from a language server's WorkspaceEdit to
 * files on disk.
 *
 *   server edit → plan (in memory, per-file hashes, planId)
 *              → safety checks (root, ignored, dirty, conflicts, size)
 *              → dryRun: return the plan          (the default)
 *              → real run: same planId if one was given → atomic apply
 *              → tell the server → record changedFiles on the active task
 *
 * The language server never writes anything itself (workspace/applyEdit is
 * refused in lsp-connection.js); every byte written goes through here.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { buildPlan, describePlan, normalizeWorkspaceEdit, touchedPaths } from './workspace-edit.js';
import { checkTargets, RefusedError } from './safety.js';
import { applyPlan, defaultIo } from './apply-plan.js';
import { recordOnTask } from './task-record.js';
import { isDirectory, resolveCheckout, resolveInRoot, toRel } from './checkout.js';
import { languageForFile } from './languages.js';
import { isInside } from '../local-paths.js';
import { displayPosition, lineStarts, offsetAt } from './positions.js';

const IDENTIFIER_LIKE = /^[^\s()[\]{}"'`;,]+$/u;
const GO_PACKAGE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export class CodeWrites {
  /**
   * @param {object} deps
   * @param {import('./service.js').CodeOps} deps.ops reads, location and sessions
   * @param {(args: object) => Promise<any>} deps.updateTask manage_task
   * @param {typeof defaultIo} [deps.io]
   */
  constructor({ ops, updateTask, io = defaultIo }) {
    this.ops = ops;
    this.updateTask = updateTask;
    this.io = io;
  }

  /**
   * The shared tail of every write.
   *
   * @param {object} w
   * @param {object} w.loc from ops.locate
   * @param {object} w.handle ServerHandle
   * @param {object} w.ready
   * @param {string[]} w.warnings
   * @param {ReturnType<typeof normalizeWorkspaceEdit>} w.normalized text edits only
   * @param {Array<{kind:'rename', from: string, to: string}>} [w.moves] repo-relative
   * @param {object} w.args tool arguments (dryRun, force, planId, previewLines, taskId)
   * @param {(r: {oldText: string}) => boolean} [w.acceptEdit]
   * @param {string} w.operation tool name
   * @param {(plan: object) => string} w.summarize one line for the task
   * @param {object} [w.extra] fields merged into the result
   */
  async execute({ loc, handle, ready, warnings, normalized, moves = [], args, acceptEdit, operation, summarize, extra = {} }) {
    const { root } = loc;
    const dryRun = args.dryRun !== false;
    const force = args.force === true;

    // Versioned edits must be for the text the server has open, or it
    // computed them against something else.
    for (const [abs, version] of normalized.versions) {
      const open = handle.open.get(abs);
      if (open && version !== 0 && version !== open.version) {
        throw new RefusedError(`the server's copy of ${toRel(root, abs)} is out of date; run the operation again`);
      }
    }

    // Moves are planned (and hashed into planId) like any file operation;
    // the server's own file operations were already replaced by them.
    normalized.fileOps = moves.map((m) => ({ kind: 'rename', from: path.join(root, m.from), to: path.join(root, m.to) }));
    const plan = buildPlan({ root, normalized, readText: (abs) => readFileSync(abs, 'utf8'), acceptEdit });
    if (plan.suspect.length > 0 && !force) {
      const [s] = plan.suspect;
      throw new RefusedError(
        `the server's edits do not match the files (${s.path}:${s.line} would replace "${s.oldText.slice(0, 60)}"), ` +
          'so its view is out of date. Run the operation again; pass force:true only if the edits are right'
      );
    }

    const result = {
      operation,
      ...this.ops.header(loc, handle, ready, warnings),
      ...extra,
    };

    if (plan.files.length === 0 && moves.length === 0) {
      return { ...result, dryRun, applied: false, changed: false, note: 'Nothing to change.' };
    }

    const safety = checkTargets(root, {
      edited: plan.files.map((f) => f.path),
      sources: moves.map((m) => m.from),
      destinations: moves.map((m) => m.to),
    }, { force, exists: (rel) => existsSync(path.join(root, rel)) });
    if (safety.warnings.length > 0) result.warnings = [...(result.warnings || []), ...safety.warnings];

    const described = describePlan(plan, { previewLines: Number(args.previewLines) || 200 });

    if (dryRun) {
      return {
        ...result,
        dryRun: true,
        applied: false,
        ...described,
        next: `Nothing was written. To apply exactly this plan, call ${operation} again with the same arguments ` +
          `plus dryRun:false and planId:"${plan.planId}".`,
      };
    }

    if (args.planId && args.planId !== plan.planId) {
      throw new RefusedError(
        `the plan changed since the dryRun (planId ${args.planId}, now ${plan.planId}): files were edited in between. ` +
          'Run the dryRun again and review the new plan'
      );
    }

    applyPlan(plan, { root, moves, io: this.io });
    const touched = expandDirectoryMoves(root, touchedPaths(plan), moves);
    handle.afterWrite(touched, moves);
    const task = await recordOnTask({
      taskId: args.taskId,
      gitDir: loc.gitDir,
      changedFiles: touched,
      summary: summarize(plan),
      updateTask: this.updateTask,
    });

    return {
      ...result,
      dryRun: false,
      applied: true,
      ...described,
      task,
      followUp: `Check the build: ${loc.language.followUp(toRel(root, loc.folder))}`,
    };
  }

  async renameSymbol(args = {}) {
    const { newName } = args;
    if (typeof newName !== 'string' || newName === '' || !IDENTIFIER_LIKE.test(newName)) {
      throw new Error('newName must be a non-empty name with no spaces, quotes or brackets');
    }
    const loc = this.ops.locate(args.file);
    const { handle, ready, warnings } = await this.ops.session(loc);
    const position = await this.ops.position(handle, loc.abs, args);
    const uri = pathToFileURL(loc.abs).href;
    const at = `${loc.rel}:${displayPosition(position)}`;
    const text = this.ops.readText(handle, loc.abs);

    let oldName = wordAt(text, position);
    if (handle.capabilities.renameProvider?.prepareProvider) {
      const prepared = await handle.request('textDocument/prepareRename', { textDocument: { uri }, position });
      if (!prepared) throw new RefusedError(`the language server says nothing at ${at} can be renamed`);
      const range = prepared.range || (prepared.start ? prepared : null);
      if (prepared.placeholder) oldName = prepared.placeholder;
      else if (range) {
        const starts = lineStarts(text);
        oldName = text.slice(offsetAt(starts, text, range.start), offsetAt(starts, text, range.end));
      }
    }
    if (oldName === newName) throw new Error(`the symbol at ${at} is already called ${newName}`);

    const edit = await handle.request('textDocument/rename', { textDocument: { uri }, position, newName });
    if (!edit) throw new RefusedError(`the language server returned no rename for ${at}`);
    const normalized = normalizeWorkspaceEdit(edit, loc.root);
    if (normalized.fileOps.length > 0) {
      throw new RefusedError('this rename would also move or create files (renaming a Go package?); use move_file for that');
    }

    return this.execute({
      loc, handle, ready, warnings, normalized, args,
      operation: 'rename_symbol',
      // Each edit must replace the old name (possibly qualified): anything
      // else means the server computed it against different text.
      acceptEdit: oldName ? (r) => r.oldText.includes(oldName) : undefined,
      summarize: (plan) => `rename_symbol: ${oldName || '(symbol)'} → ${newName} at ${at}: ` +
        `${plan.totals.files} files, ${plan.totals.edits} edits`,
      extra: { at, oldName, newName },
    });
  }

  /**
   * Move a file and rewrite the imports that point at it (TS/JS and Dart,
   * through workspace/willRenameFiles, i.e. tsserver getEditsForFileRename),
   * or rename a Go package directory in place (gopls has no file moves; it
   * renames a package by its package clause, which moves the directory and
   * rewrites import paths). The move itself is `git mv`, so history follows.
   */
  async moveFile(args = {}) {
    const { root } = resolveCheckout(this.ops.cwd());
    const absFrom = resolveInRoot(root, args.from);
    const absTo = resolveInRoot(root, args.to, { mustExist: false });
    if (absFrom === absTo) throw new Error('from and to are the same path');
    if (existsSync(absTo)) throw new RefusedError(`${toRel(root, absTo)} already exists`);
    if (isInside(absFrom, absTo)) throw new RefusedError('cannot move a directory into itself');
    return isDirectory(absFrom) ? this.moveGoPackage(root, absFrom, absTo, args) : this.moveSourceFile(root, absFrom, absTo, args);
  }

  async moveSourceFile(root, absFrom, absTo, args) {
    const language = languageForFile(absFrom, this.ops.languages);
    if (language?.id === 'go') {
      throw new RefusedError(
        'Go moves are package-level: pass the package directory as `from` and a sibling directory named after ' +
          'the new package as `to` (gopls cannot move a single file and fix its imports)'
      );
    }
    const loc = this.ops.locate(toRel(root, absFrom));
    if (languageForFile(absTo, this.ops.languages) !== loc.language) {
      throw new RefusedError(`${toRel(root, absTo)} is not a ${loc.language.name} file name; keep the language when moving`);
    }
    const target = loc.language.projectFolder(path.dirname(absTo), root);
    if (!target || target.folder !== loc.folder) {
      throw new RefusedError(
        `the destination is outside the ${loc.language.name} project at ${toRel(root, loc.folder) || '.'}, ` +
          'so its imports cannot be rewritten by the same server'
      );
    }
    const { handle, ready, warnings } = await this.ops.session(loc);
    if (!handle.capabilities.workspace?.fileOperations?.willRename) {
      throw new RefusedError(`${handle.describe().name} cannot compute import updates for a move (no willRenameFiles)`);
    }
    const fromRel = toRel(root, absFrom);
    const toRelPath = toRel(root, absTo);
    const edit = await handle.request('workspace/willRenameFiles', {
      files: [{ oldUri: pathToFileURL(absFrom).href, newUri: pathToFileURL(absTo).href }],
    });
    const normalized = normalizeWorkspaceEdit(edit, root);
    if (normalized.fileOps.length > 0) {
      throw new RefusedError('the server asked for extra file operations alongside the move; refusing to guess');
    }
    return this.execute({
      loc, handle, ready, warnings, normalized, args,
      moves: [{ kind: 'rename', from: fromRel, to: toRelPath }],
      operation: 'move_file',
      summarize: (plan) => `move_file: ${fromRel} → ${toRelPath}, imports updated in ${plan.totals.files} files ` +
        `(${plan.totals.edits} edits)`,
      extra: { from: fromRel, to: toRelPath },
    });
  }

  async moveGoPackage(root, absFrom, absTo, args) {
    const fromRel = toRel(root, absFrom);
    const toRelPath = toRel(root, absTo);
    const goFiles = readdirSync(absFrom).filter((f) => f.endsWith('.go')).sort();
    if (goFiles.length === 0) {
      throw new RefusedError(
        `${fromRel} is a directory without Go files. Directory moves are supported for Go packages only; ` +
          'move TS/JS or Dart files one at a time'
      );
    }
    if (path.dirname(absTo) !== path.dirname(absFrom)) {
      throw new RefusedError(
        'gopls renames a package in place: `to` must be a sibling of `from` (same parent directory), ' +
          'named after the new package'
      );
    }
    const newName = path.basename(absTo);
    if (!GO_PACKAGE_NAME.test(newName)) throw new RefusedError(`${newName} is not a valid Go package name`);

    const file = goFiles.find((f) => !f.endsWith('_test.go')) || goFiles[0];
    const loc = this.ops.locate(path.posix.join(fromRel, file));
    const { handle, ready, warnings } = await this.ops.session(loc);
    const text = this.ops.readText(handle, loc.abs);
    const clause = /^package[ \t]+([A-Za-z_][A-Za-z0-9_]*)/m.exec(text);
    if (!clause) throw new RefusedError(`${loc.rel} has no package clause`);
    if (clause[1] !== path.basename(absFrom)) {
      throw new RefusedError(
        `package ${clause[1]} is in directory ${path.basename(absFrom)}; gopls only moves a package whose ` +
          'directory has its name'
      );
    }
    const offset = clause.index + clause[0].length - clause[1].length;
    const before = text.slice(0, offset).split(/\r\n|\r|\n/);
    const position = { line: before.length - 1, character: before[before.length - 1].length };

    const edit = await handle.request('textDocument/rename', {
      textDocument: { uri: pathToFileURL(loc.abs).href }, position, newName,
    });
    const normalized = normalizeWorkspaceEdit(edit, root);
    const strays = normalized.fileOps.filter((op) => (op.kind === 'rename'
      ? !isInside(absFrom, op.from) || path.relative(absFrom, op.from) !== path.relative(absTo, op.to)
      : op.kind !== 'delete' || !isInside(absFrom, op.path)));
    if (strays.length > 0 || !normalized.fileOps.some((op) => op.kind === 'rename')) {
      throw new RefusedError(
        'gopls did not answer with a move of this package directory, so nothing was planned' +
          (strays.length > 0 ? ` (unexpected: ${strays.map((o) => o.kind).join(', ')})` : '')
      );
    }
    return this.execute({
      loc, handle, ready, warnings, normalized, args,
      // The whole directory moves with git mv, not file by file: non-Go
      // files (testdata, embeds) go with it, and history follows.
      moves: [{ kind: 'rename', from: fromRel, to: toRelPath }],
      operation: 'move_file',
      summarize: (plan) => `move_file: Go package ${fromRel} → ${toRelPath} (package ${clause[1]} → ${newName}), ` +
        `${plan.totals.files} files edited (${plan.totals.edits} edits)`,
      extra: { from: fromRel, to: toRelPath, package: { from: clause[1], to: newName } },
    });
  }

  /** Organize a file's imports through the server's source.organizeImports code action. */
  async organizeImports(args = {}) {
    const loc = this.ops.locate(args.file);
    const { handle, ready, warnings } = await this.ops.session(loc);
    const text = this.ops.readText(handle, loc.abs);
    const lines = text.split(/\r\n|\r|\n/);
    const uri = pathToFileURL(loc.abs).href;
    const actions = await handle.request('textDocument/codeAction', {
      textDocument: { uri },
      range: { start: { line: 0, character: 0 }, end: { line: lines.length - 1, character: lines[lines.length - 1].length } },
      context: { diagnostics: [], only: ['source.organizeImports'], triggerKind: 1 },
    }) || [];
    let action = actions.find((a) => a && !a.disabled && typeof a.kind === 'string' && a.kind.startsWith('source.organizeImports'));
    if (action && !action.edit && handle.capabilities.codeActionProvider?.resolveProvider) {
      action = await handle.request('codeAction/resolve', action);
    }
    if (action && !action.edit) {
      throw new RefusedError(`${handle.describe().name} offers organize imports only as a command, which code ops do not run`);
    }
    const normalized = normalizeWorkspaceEdit(action?.edit || null, loc.root);
    if (normalized.fileOps.length > 0) throw new RefusedError('organize imports asked for file operations; refusing');
    return this.execute({
      loc, handle, ready, warnings, normalized, args,
      operation: 'organize_imports',
      summarize: (plan) => `organize_imports: ${loc.rel} (${plan.totals.edits} edits)`,
      extra: { file: loc.rel },
    });
  }
}

/** The identifier under a position, for messages and the sanity check. */
function wordAt(text, position) {
  const starts = lineStarts(text);
  const at = offsetAt(starts, text, position);
  const ident = /[\p{L}\p{N}_$]/u;
  let s = at;
  let e = at;
  while (s > 0 && ident.test(text[s - 1])) s--;
  while (e < text.length && ident.test(text[e])) e++;
  return text.slice(s, e);
}

/**
 * A directory move touches every file in it: name them (both ends), so the
 * server hears about each file and the task's changedFiles resolve to the
 * features that own them rather than to a bare directory.
 */
function expandDirectoryMoves(root, touched, moves) {
  const out = new Set(touched);
  for (const m of moves) {
    const absTo = path.join(root, m.to);
    if (!isDirectory(absTo)) continue;
    out.delete(m.from);
    out.delete(m.to);
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const abs = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(abs);
        else {
          const inside = toRel(absTo, abs);
          out.add(path.posix.join(m.to, inside));
          out.add(path.posix.join(m.from, inside));
        }
      }
    };
    walk(absTo);
  }
  return [...out].sort();
}

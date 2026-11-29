/**
 * The local checkout code operations run in, and the git questions they ask
 * about it (E-356). Code operations are local-only (DEC:258): they need the
 * files, and every write they make must be a git-visible change in the
 * user's own working tree. So the first thing every call does is prove it is
 * in one.
 *
 * Every git call is execFileSync with an argv array, never a shell string:
 * paths come from tool arguments and from language servers, and neither is
 * trusted.
 */

// A namespace import, read at call time: tests that mock child_process with
// only the functions they need must still be able to load this module.
import * as childProcess from 'node:child_process';
import { existsSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { isInside } from '../local-paths.js';

export class LocalOnlyError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LocalOnlyError';
    this.code = 'local_only';
  }
}

function git(cwd, args, { input, allowFail = false } = {}) {
  try {
    return childProcess.execFileSync('git', args, {
      cwd,
      input,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    if (allowFail) return { failed: true, status: error.status, stdout: error.stdout?.toString() || '' };
    const detail = error.stderr?.toString().trim() || error.message;
    throw new Error(`git ${args[0]} failed: ${detail}`);
  }
}

/** The nearest `.ezmodo/config.json` from `dir` upward, or null. */
function findEzmodoConfig(dir) {
  let current = dir;
  for (;;) {
    if (existsSync(path.join(current, '.ezmodo', 'config.json'))) return current;
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

/**
 * The checkout at `cwd`: its real top-level directory and git dir.
 * Throws LocalOnlyError when `cwd` is not inside a git working tree that
 * EzModo tracks.
 */
export function resolveCheckout(cwd = process.cwd()) {
  const out = git(cwd, ['rev-parse', '--show-toplevel', '--absolute-git-dir', '--is-bare-repository'], { allowFail: true });
  if (typeof out !== 'string') {
    throw new LocalOnlyError(
      'Code operations run only inside a local git checkout, and this server\'s working directory is not one.'
    );
  }
  const [top, gitDir, bare] = out.trim().split('\n');
  if (bare === 'true' || !top) {
    throw new LocalOnlyError('Code operations need a git working tree, not a bare repository.');
  }
  if (!findEzmodoConfig(cwd)) {
    throw new LocalOnlyError(
      'Code operations run only in a checkout EzModo tracks (.ezmodo/config.json); run initialize_project_context first.'
    );
  }
  return { root: realpathSync(top), gitDir };
}

/** Whether code operations can run from `cwd`. Never throws. */
export function isCodeOpsAvailable(cwd = process.cwd()) {
  try {
    resolveCheckout(cwd);
    return true;
  } catch {
    return false;
  }
}

/** Repo-relative, forward slashes. */
export function toRel(root, abs) {
  return path.relative(root, abs).split(path.sep).join('/');
}

/**
 * Resolve a caller-supplied path to an absolute one inside `root`, following
 * symlinks. For a path that does not exist yet (a move destination) the
 * nearest existing ancestor is resolved instead. Refuses anything outside.
 */
export function resolveInRoot(root, candidate, { mustExist = true } = {}) {
  if (typeof candidate !== 'string' || candidate.trim() === '' || candidate.includes('\0')) {
    throw new Error('A file path is required');
  }
  const lexical = path.resolve(root, candidate);
  const outside = () => new Error(`${candidate} is outside the repository root; code operations only touch files inside it`);
  // Checked before existence too, so a refusal never reveals whether a file
  // outside the checkout exists.
  if (!isInside(root, lexical)) throw outside();
  let real;
  if (existsSync(lexical)) {
    real = realpathSync(lexical);
  } else {
    if (mustExist) throw new Error(`${candidate} does not exist`);
    let ancestor = path.dirname(lexical);
    const rest = [path.basename(lexical)];
    while (!existsSync(ancestor)) {
      rest.unshift(path.basename(ancestor));
      const up = path.dirname(ancestor);
      if (up === ancestor) break;
      ancestor = up;
    }
    real = path.join(realpathSync(ancestor), ...rest);
  }
  if (!isInside(root, real)) throw outside();
  return real;
}

export function isDirectory(abs) {
  try {
    return statSync(abs).isDirectory();
  } catch {
    return false;
  }
}

function chunks(list, size = 400) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/**
 * `git status` for the given repo-relative paths: Map path → two-letter XY
 * code. Paths with no entry are clean and tracked (or do not exist).
 */
export function gitStatus(root, relPaths) {
  const status = new Map();
  for (const part of chunks(relPaths)) {
    const out = git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', ...part]);
    const fields = out.split('\0');
    for (let i = 0; i < fields.length; i++) {
      const entry = fields[i];
      if (!entry) continue;
      const code = entry.slice(0, 2);
      status.set(entry.slice(3), code);
      // A rename/copy entry is followed by its source path.
      if (code[0] === 'R' || code[0] === 'C') i++;
    }
  }
  return status;
}

/** Merge-conflict codes from `git status` (unmerged paths). */
export const CONFLICT_CODES = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU']);

/** The subset of repo-relative paths git ignores. */
export function gitIgnored(root, relPaths) {
  const ignored = new Set();
  for (const part of chunks(relPaths, 2000)) {
    const out = git(root, ['check-ignore', '-z', '--stdin'], { input: part.join('\0') + '\0', allowFail: true });
    const text = typeof out === 'string' ? out : out.stdout;
    for (const p of text.split('\0')) if (p) ignored.add(p);
  }
  return ignored;
}

/** Whether git tracks anything at this repo-relative path (a file, or files under a directory). */
export function isTracked(root, relPath) {
  return git(root, ['ls-files', '-z', '--', relPath]).length > 0;
}

/** Tracked files under a repo-relative directory. */
export function trackedFilesUnder(root, relDir) {
  return git(root, ['ls-files', '-z', '--', relDir]).split('\0').filter(Boolean);
}

/** `git mv`, so history follows the file. */
export function gitMove(root, fromRel, toRel) {
  git(root, ['mv', '--', fromRel, toRel]);
}

export function gitHead(root) {
  const out = git(root, ['rev-parse', '--verify', '-q', 'HEAD'], { allowFail: true });
  return typeof out === 'string' ? out.trim() : null;
}

/** Repo-relative paths changed between two commits, limited to `relDir`. */
export function changedBetween(root, from, to, relDir) {
  const out = git(root, ['diff', '--name-only', '-z', from, to, '--', relDir || '.'], { allowFail: true });
  return typeof out === 'string' ? out.split('\0').filter(Boolean) : [];
}

/** Every path `git status` reports under `relDir` (modified, staged, untracked). */
export function dirtyUnder(root, relDir) {
  return [...gitStatus(root, [relDir || '.']).keys()];
}

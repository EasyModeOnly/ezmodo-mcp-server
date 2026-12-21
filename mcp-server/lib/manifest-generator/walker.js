/**
 * Which files a generated manifest covers (T:5012).
 *
 * The list comes from git, not from walking the disk: `git ls-files` already
 * honours every .gitignore in the tree, which the old walker approximated with
 * the root .gitignore alone and the `ignore` package. Untracked files are left
 * out unless asked for, because a manifest uploaded for a whole team should
 * describe the repository, not one person's working tree.
 *
 * Scope is the same rule link_commit applies to a commit's files
 * (lib/manifest-delta.js): the include/exclude globs in
 * .ezmodo/manifest/config.json, else isLikelySourcePath. A manifest started
 * from a scan and kept current by commits therefore agrees on what belongs.
 */

import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { createScopeMatcher, loadManifestScope } from '../manifest-delta.js';

/** Extensions the analyzer cannot read, whatever the scope says. */
const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.ico', '.svg', '.webp', '.avif',
  '.woff', '.woff2', '.ttf', '.eot', '.otf',
  '.pdf', '.zip', '.tar', '.gz', '.bz2',
  '.mp3', '.mp4', '.wav', '.avi', '.mov',
  '.exe', '.dll', '.so', '.dylib',
  '.pyc', '.class', '.o', '.obj',
  '.db', '.sqlite', '.sqlite3',
]);

/** Directories skipped even when tracked: generated or vendored output. */
const ALWAYS_SKIPPED_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', '.next', 'coverage', 'coverage-integration',
  '__snapshots__', 'vendor',
]);

/** Dot-directories that still hold source worth describing. */
const KEPT_DOT_DIRS = new Set(['.github', '.ezmodo']);

/** Paths git can list without a shell, NUL-separated so any name survives. */
function gitListFiles(root, includeUntracked) {
  const args = ['ls-files', '-z', '--cached'];
  if (includeUntracked) args.push('--others', '--exclude-standard');
  const out = execFileSync('git', args, {
    cwd: root,
    encoding: 'utf-8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return [...new Set(out.split('\0').filter(Boolean))];
}

/** Whether `root` is the top of a git work tree. */
export function isGitWorkTree(root) {
  try {
    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: root,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return path.resolve(top) === path.resolve(root);
  } catch {
    return false;
  }
}

/**
 * Whether a repo-relative path is one the generator never describes: a
 * binary, something under generated output, or a dot-directory other than
 * .github and .ezmodo. Applied on top of the configured scope.
 *
 * @param {string} relativePath
 * @returns {boolean}
 */
export function isAlwaysSkipped(relativePath) {
  const segments = relativePath.split('/');
  const dirs = segments.slice(0, -1);
  if (dirs.some(seg => ALWAYS_SKIPPED_DIRS.has(seg))) return true;
  if (dirs.some(seg => seg.startsWith('.') && !KEPT_DOT_DIRS.has(seg))) return true;
  const basename = segments[segments.length - 1];
  if (/\.min\.(js|css)$/i.test(basename) || basename.endsWith('.map') || basename === 'package-lock.json') return true;
  return BINARY_EXTENSIONS.has(path.extname(basename).toLowerCase());
}

/**
 * List the files a manifest of `root` covers.
 *
 * @param {string} root - The repository root
 * @param {object} [options]
 * @param {boolean} [options.includeUntracked] - Also list untracked, unignored files
 * @param {string[]} [options.paths] - Only files at or under these repo-relative paths
 * @returns {{files: Array<{relativePath: string, absolutePath: string, extension: string, size: number}>,
 *   scope: 'config'|'default'}}
 */
export function listManifestFiles(root, options = {}) {
  const config = loadManifestScope(root);
  const inScope = createScopeMatcher(config);
  const under = normalisePrefixes(options.paths);

  const files = [];
  for (const relativePath of gitListFiles(root, Boolean(options.includeUntracked))) {
    if (under && !under.some(p => relativePath === p || relativePath.startsWith(`${p}/`))) continue;
    if (isAlwaysSkipped(relativePath) || !inScope(relativePath)) continue;
    const absolutePath = path.join(root, relativePath);
    let stats;
    try {
      stats = fs.statSync(absolutePath);
    } catch {
      continue; // deleted in the working tree but still in the index
    }
    if (!stats.isFile()) continue; // submodules and the like
    files.push({ relativePath, absolutePath, extension: path.extname(relativePath), size: stats.size });
  }
  files.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  return { files, scope: config ? 'config' : 'default' };
}

function normalisePrefixes(paths) {
  if (!Array.isArray(paths) || paths.length === 0) return null;
  return paths.map(p => p.replace(/\\/g, '/').replace(/\/+$/, '')).filter(Boolean);
}

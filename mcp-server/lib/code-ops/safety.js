/**
 * The safety rules a code-ops write must pass before anything is written
 * (DEC:258). Checked on the dryRun too, so a preview never promises a write
 * the real run would refuse.
 *
 * - Every path is inside the repository root (normalizeWorkspaceEdit and
 *   resolveInRoot already refuse otherwise; checked again here).
 * - Nothing git ignores, and nothing under dependency, build or VCS dirs.
 * - No target with uncommitted changes, unless `force`; never a file with a
 *   merge conflict, even with force. An agent's rename mixed into a person's
 *   half-finished edit is the failure this prevents.
 * - At most MAX_FILES files unless `force`.
 */

import path from 'node:path';
import { CONFLICT_CODES, gitIgnored, gitStatus } from './checkout.js';
import { isInside } from '../local-paths.js';

export const MAX_FILES = 1000;

/** Path segments a code op never writes under, ignored or not. */
export const PROTECTED_SEGMENTS = Object.freeze([
  '.git', 'node_modules', '.dart_tool', 'vendor', '.next', 'dist', 'build', 'coverage', '.ezmodo',
]);

export class RefusedError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'RefusedError';
    this.code = 'refused';
    this.details = details;
  }
}

function list(paths, n = 10) {
  return paths.slice(0, n).join(', ') + (paths.length > n ? `, and ${paths.length - n} more` : '');
}

/**
 * @param {string} root
 * @param {object} targets
 * @param {string[]} targets.edited repo-relative files that get text edits
 * @param {string[]} [targets.sources] repo-relative paths that move away
 * @param {string[]} [targets.destinations] repo-relative paths that must not exist yet
 * @param {object} [options]
 * @param {boolean} [options.force]
 * @param {(rel: string) => boolean} [options.exists]
 * @returns {{warnings: string[]}}
 */
export function checkTargets(root, { edited, sources = [], destinations = [] }, { force = false, exists } = {}) {
  const all = [...new Set([...edited, ...sources, ...destinations])];
  const warnings = [];

  const outside = all.filter((rel) => !isInside(root, path.resolve(root, rel)));
  if (outside.length > 0) throw new RefusedError(`outside the repository root: ${list(outside)}`);

  const protectedHits = all.filter((rel) => rel.split('/').some((seg) => PROTECTED_SEGMENTS.includes(seg)));
  if (protectedHits.length > 0) {
    throw new RefusedError(`refusing to write dependency, build or VCS paths: ${list(protectedHits)}`);
  }

  const ignored = [...gitIgnored(root, all)];
  if (ignored.length > 0) throw new RefusedError(`refusing to write files git ignores: ${list(ignored)}`);

  if (exists) {
    const taken = destinations.filter((rel) => exists(rel));
    if (taken.length > 0) throw new RefusedError(`destination already exists: ${list(taken)}`);
  }

  const status = gitStatus(root, [...edited, ...sources]);
  const conflicted = [...status].filter(([, code]) => CONFLICT_CODES.has(code)).map(([p]) => p);
  if (conflicted.length > 0) {
    throw new RefusedError(`files have unresolved merge conflicts (never overridden, even with force): ${list(conflicted)}`);
  }
  const dirty = [...status.keys()];
  if (dirty.length > 0) {
    if (!force) {
      throw new RefusedError(
        `files have uncommitted changes: ${list(dirty)}. Commit or stash them first, or pass force:true to edit them anyway`,
        { dirty }
      );
    }
    warnings.push(`force: editing files with uncommitted changes: ${list(dirty)}`);
  }

  if (edited.length > MAX_FILES) {
    if (!force) {
      throw new RefusedError(`this would edit ${edited.length} files (limit ${MAX_FILES}); pass force:true if that is intended`);
    }
    warnings.push(`force: editing ${edited.length} files, over the ${MAX_FILES}-file limit`);
  }
  return { warnings };
}

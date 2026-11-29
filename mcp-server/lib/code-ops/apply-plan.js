/**
 * Apply a code-ops plan all-or-nothing (DEC:258).
 *
 * 1. Re-read every target and compare its hash with the one the plan was
 *    computed from. Any difference refuses the whole plan: someone edited
 *    the file since, so the server's edits no longer fit it.
 * 2. Write each file's new content to a temp file beside it (same directory,
 *    so the rename is atomic on the same filesystem), keeping its mode.
 * 3. Rename the temps into place. If any step fails, restore every file
 *    already replaced from the original content held in memory, and remove
 *    the temps.
 * 4. Run file moves last (git mv when tracked, so history follows), and on a
 *    failure undo them in reverse order, then restore the text edits.
 *
 * All filesystem and git calls go through `io`, so tests can make any step
 * fail and check the rollback.
 */

import * as fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { sha256 } from './workspace-edit.js';
import { gitMove, isTracked } from './checkout.js';

export const defaultIo = {
  readFile: (abs) => fs.readFileSync(abs, 'utf8'),
  writeFile: (abs, text, mode) => fs.writeFileSync(abs, text, mode === undefined ? undefined : { mode }),
  rename: (from, to) => fs.renameSync(from, to),
  unlink: (abs) => fs.rmSync(abs, { force: true }),
  mode: (abs) => fs.statSync(abs).mode & 0o7777,
  chmod: (abs, mode) => fs.chmodSync(abs, mode),
  mkdirp: (dir) => fs.mkdirSync(dir, { recursive: true }),
  exists: (abs) => fs.existsSync(abs),
  isTracked,
  gitMove,
};

export class StaleError extends Error {
  constructor(paths) {
    super(`changed since the plan was computed: ${paths.join(', ')}. Run it again (a dryRun shows the new plan)`);
    this.name = 'StaleError';
    this.code = 'stale';
    this.paths = paths;
  }
}

/**
 * @param {object} plan from buildPlan; files carry abs, before, after, hash
 * @param {object} options
 * @param {string} options.root
 * @param {Array<{kind: 'rename', from: string, to: string}>} [options.moves] repo-relative moves to run after the edits
 * @param {typeof defaultIo} [options.io]
 * @returns {{written: string[], moved: Array<{from: string, to: string}>}}
 */
export function applyPlan(plan, { root, moves = [], io = defaultIo }) {
  const stale = plan.files.filter((f) => {
    try {
      return sha256(io.readFile(f.abs)) !== f.hash;
    } catch {
      return true;
    }
  });
  if (stale.length > 0) throw new StaleError(stale.map((f) => f.path));

  const temps = [];
  const replaced = [];
  const restoreText = () => {
    const failures = [];
    for (const f of replaced.reverse()) {
      try {
        io.writeFile(f.abs, f.before, f.mode);
      } catch (e) {
        failures.push(`${f.path}: ${e.message}`);
      }
    }
    for (const t of temps) {
      try {
        io.unlink(t);
      } catch {
        // best effort
      }
    }
    return failures;
  };

  try {
    for (const f of plan.files) {
      f.mode = io.mode(f.abs);
      const temp = path.join(path.dirname(f.abs), `.${path.basename(f.abs)}.ezmodo-${randomBytes(4).toString('hex')}.tmp`);
      io.writeFile(temp, f.after, f.mode);
      temps.push(temp);
      f.temp = temp;
    }
    for (const f of plan.files) {
      io.rename(f.temp, f.abs);
      temps.splice(temps.indexOf(f.temp), 1);
      replaced.push(f);
    }
  } catch (error) {
    const failures = restoreText();
    throw rollbackError(error, failures);
  }

  const moved = [];
  try {
    for (const m of moves) {
      const from = path.join(root, m.from);
      const to = path.join(root, m.to);
      if (io.exists(to)) throw new Error(`${m.to} already exists`);
      io.mkdirp(path.dirname(to));
      if (io.isTracked(root, m.from)) io.gitMove(root, m.from, m.to);
      else io.rename(from, to);
      moved.push(m);
    }
  } catch (error) {
    const failures = [];
    for (const m of moved.reverse()) {
      try {
        if (io.isTracked(root, m.to)) io.gitMove(root, m.to, m.from);
        else io.rename(path.join(root, m.to), path.join(root, m.from));
      } catch (e) {
        failures.push(`move back ${m.to} → ${m.from}: ${e.message}`);
      }
    }
    failures.push(...restoreText());
    throw rollbackError(error, failures);
  }

  return { written: plan.files.map((f) => f.path), moved };
}

function rollbackError(cause, failures) {
  const error = new Error(
    failures.length === 0
      ? `write failed and was rolled back; nothing changed: ${cause.message}`
      : `write failed (${cause.message}) and the rollback did not fully succeed: ${failures.join('; ')}. Check git status`
  );
  error.code = failures.length === 0 ? 'rolled_back' : 'rollback_incomplete';
  error.cause = cause;
  return error;
}

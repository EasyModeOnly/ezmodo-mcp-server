/**
 * Record a code-ops write on the active task (DEC:258): the touched paths go
 * to the task as `changedFiles` (so feature links derive from them, as they
 * do for any update) and one `context` knowledge item says what changed.
 *
 * The active task is the one this worktree's session file names
 * (<git-dir>/ezmodo-active-session.json, written when a task moves to
 * in_progress), or an explicit taskId. With neither, the write still stands;
 * the result says so and points at report_untracked_work.
 *
 * A failure to record never undoes the write: the files are already changed
 * and visible in git, and the agent can still record them itself.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * The per-worktree session file lib/active-session.js writes. Repeated
 * rather than imported (as plugins/ezmodo/hooks/lib.js does) because tests
 * across the suite mock active-session.js with only the functions they need.
 * __tests__/code-ops-write.test.js holds the two equal.
 */
export const WORKTREE_SESSION_FILENAME = 'ezmodo-active-session.json';

/** The active task id for this worktree, or null. */
export function activeTaskId(gitDir) {
  if (!gitDir) return null;
  try {
    const session = JSON.parse(readFileSync(path.join(gitDir, WORKTREE_SESSION_FILENAME), 'utf8'));
    return typeof session.taskId === 'string' && session.taskId ? session.taskId : null;
  } catch {
    return null;
  }
}

/**
 * @param {object} args
 * @param {string} [args.taskId] explicit task
 * @param {string} [args.gitDir]
 * @param {string[]} args.changedFiles repo-relative
 * @param {string} args.summary one line for the knowledge item
 * @param {(args: object) => Promise<any>} args.updateTask manage_task, injected
 */
export async function recordOnTask({ taskId, gitDir, changedFiles, summary, updateTask }) {
  const id = taskId || activeTaskId(gitDir);
  if (!id) {
    return {
      recorded: false,
      note: 'No active task in this worktree, so these changes are not recorded anywhere. ' +
        'Move the task you are working on to in_progress, or call report_untracked_work with these files.',
    };
  }
  try {
    const result = await updateTask({
      action: 'update',
      taskId: id,
      changedFiles,
      addKnowledge: [{ type: 'context', content: summary, tags: ['code-ops'] }],
    });
    return {
      recorded: true,
      taskId: id,
      ...(result?.linkSuggestions?.length > 0 && { linkSuggestions: result.linkSuggestions }),
    };
  } catch (error) {
    return {
      recorded: false,
      taskId: id,
      error: `the files were changed, but recording them on the task failed: ${error.message}. ` +
        'Pass them as changedFiles on manage_task yourself.',
    };
  }
}

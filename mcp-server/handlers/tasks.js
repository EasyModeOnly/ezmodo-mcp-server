/**
 * Task Handlers
 * Handler functions for task-related MCP tools
 *
 * Project-First Hierarchy: Tasks belong to projects (required), with optional epic grouping
 *
 * Code links are derived: the files a task touches (changedFiles / linkedFiles)
 * resolve to the features that own those paths (E-258). Agents name the feature
 * the work advances through `links`.
 * Tags: only the tagIds the caller passes are applied; keyword matches against
 * the local project cache come back as `suggestedTags` (see lib/auto-assign.js).
 */

import { previewEntityLinks, partitionProposals, attachSuggestionIds } from '../lib/autolink.js';
import { callEzmodoAPI } from '../lib/http-client.js';
import { resolveTaskAutoAssign } from '../lib/auto-assign.js';
import { suggestTags } from '../lib/suggested-tags.js';
import { buildTaskUrl } from '../lib/web-url.js';
import { getLogger } from '../lib/logger.js';
import { writeActiveSession, clearActiveSession } from '../lib/active-session.js';
import { attachLinks } from '../lib/links-at-create.js';
import { attachLinkUpdates, hasLinkUpdates } from '../lib/link-updates.js';
import { getContext } from './context-manifest.js';
import { getCommitFiles, getRepositoryRoot } from '../lib/git-helpers.js';
import { isRemoteRequest } from '../lib/request-context.js';
import { normalizeChangedFiles } from '../lib/changed-files.js';
import { applyCommitToManifest } from '../lib/commit-manifest.js';
import { MANIFEST_MISSING_REMOTE_MESSAGE } from '../lib/manifest-delta.js';
import { latestReviewFeedback } from '../lib/review-feedback.js';
import { getAgentSessionId } from '../lib/agent-session.js';
import { withRefResolved } from '../lib/ref-lookup.js';

/**
 * Dispatch manage_task actions to the appropriate handler
 */
export async function manageTask(args) {
  const { action, ...params } = args;
  switch (action) {
  case 'create': return createTask(params);
  case 'update': return updateTask(params);
  case 'complete': return completeTask(params);
  case 'defer': return deferTask(params);
  case 'link_commit': return linkCommitToTask(params);
  case 'unlink_commit': return unlinkCommitFromTask(params);
  case 'get_commits': return getTaskCommits(params);
  case 'generate_how_it_works': return generateTaskHowItWorks(params);
  case 'apply_how_it_works': return applyTaskHowItWorks(params);
  case 'how_it_works_context': return taskHowItWorksContext(params);
  case 'claim': return claimTask(params, false);
  case 'release': return claimTask(params, true);
  case 'list_suggested_edits': return suggestedEdits(params, false);
  case 'answer_suggested_edit': return suggestedEdits(params, true);
  case 'reminders': return taskReminders(params);
  default: throw new Error(`Unknown action: ${action}`);
  }
}

/**
 * Claim a task, or give it back (E-259 #2747). The server decides who may and
 * words the answer; a task someone else holds comes back as an error naming
 * them, which is the agent's cue to pick other work rather than retry.
 */
async function claimTask({ taskId, claimNote }, release) {
  if (!taskId) throw new Error(`taskId is required to ${release ? 'release' : 'claim'} a task`);
  return callEzmodoAPI('mcpClaimTask', release ? { taskId, release: true } : { taskId, note: claimNote });
}

/**
 * Suggested edits on a claimed task (E-259 #2809): list what is waiting, or
 * answer one. The server decides who may accept, reject or withdraw.
 */
async function suggestedEdits({ taskId, editId, answer, note }, answering) {
  if (!taskId) throw new Error('taskId is required');
  if (!answering) return callEzmodoAPI('mcpTaskSuggestedEdits', { taskId });
  if (!editId || !answer) throw new Error('editId and answer (accept, reject or withdraw) are required');
  return callEzmodoAPI('mcpTaskSuggestedEdits', { taskId, editId, answer, note });
}

/**
 * Personal reminders (E-265). With a taskId, apply reminders.add / .update /
 * .remove to
 * that task and return what the caller has on it; without one, list their
 * upcoming reminders everywhere. reminders.done marks fired reminders handled,
 * as the Inbox's Done does (T:4737); it needs no taskId, since a fired
 * reminder's id is enough.
 */
async function taskReminders({ taskId, reminders = {} }) {
  const done = reminders.done?.length
    ? await callEzmodoAPI('mcpDoneReminders', { reminderIds: reminders.done })
    : null;
  if (!taskId) {
    if (reminders.add?.length || reminders.update?.length || reminders.remove?.length) {
      throw new Error('taskId is required to add, update or remove reminders');
    }
    if (done) return done;
    return callEzmodoAPI('mcpListReminders', {});
  }
  const result = await callEzmodoAPI('mcpTaskReminders', {
    taskId,
    add: reminders.add || [],
    update: reminders.update || [],
    remove: reminders.remove || [],
  });
  return done ? { ...result, done: done.done, failed: done.failed } : result;
}

/** True when a `reminders` argument actually asks for a change. */
function hasReminderChanges(reminders) {
  return Boolean(reminders && (reminders.add?.length || reminders.update?.length
    || reminders.remove?.length || reminders.done?.length));
}

/**
 * Bridge user terminology ("dashboard") to code locations by searching the
 * manifest for the task's own words. Best-effort: returns null when there is
 * too little to go on or the search fails.
 */
async function resolveCodeContext({ projectId, title, description }) {
  const searchQuery = [title, description].filter(Boolean).join(' ');
  if (searchQuery.length <= 5) return null;
  try {
    const contextResult = await getContext({ projectId, query: searchQuery, limit: 10 });
    const topFiles = (contextResult?.topResults || []).slice(0, 5);
    if (topFiles.length === 0) return null;
    return {
      files: topFiles.map((f) => f.path),
      summary: topFiles.map((f) => `- ${f.path}: ${f.summary || ''}`).join('\n'),
    };
  } catch {
    return null;
  }
}

async function createTask(args) {
  // `links` is applied by the MCP layer after the task exists (E-225), so it is
  // kept out of the create payload.
  const { links, changedFiles, autolink = true, reminders, ...createArgs } = args;
  const { projectId, title, description } = createArgs;

  // Resolve the task's code context BEFORE creating it, so the files go in with
  // the create rather than being patched on afterwards (E-225).
  //
  // This used to run after create as one getContext plus up to six sequential
  // mcpUpdateTask calls — one for knowledge, one per file. Beyond the round
  // trips, each addLinkedFile independently triggered the autolink engine, so a
  // single task create fanned out into five redundant derivations. Folding the
  // files into the create means one trigger with the complete set, which is
  // also what lets the engine's fan-out collapse see the whole change at once.
  let autoContext = null;
  const explicitFiles = normalizeChangedFiles(changedFiles, createArgs.linkedFiles);
  if (explicitFiles.length > 0) {
    createArgs.linkedFiles = explicitFiles;
  } else if (autolink && projectId) {
    autoContext = await resolveCodeContext({ projectId, title, description });
    if (autoContext) {
      createArgs.linkedFiles = autoContext.files.map((path) => ({ path, source: 'mcp' }));
      createArgs.knowledge = [
        ...(createArgs.knowledge || []),
        {
          type: 'reference',
          content: `Auto-resolved code context:\n${autoContext.summary}`,
          tags: ['auto-context', 'code-reference'],
        },
      ];
    }
  }

  // Create the task
  const result = await callEzmodoAPI('mcpCreateTask', createArgs);

  // If the milestone is frozen and the operation was blocked, return guidance
  if (result?.blocked) {
    return {
      blocked: true,
      freezeType: result.freezeType,
      milestoneId: result.milestoneId,
      milestoneName: result.milestoneName,
      message: `Milestone Frozen (${result.milestoneName || 'unknown'}, ${result.freezeType}): ${result.reason || 'No reason provided'}`,
      allowedTaskTypes: result.allowedTaskTypes || [],
      suggestion: result.suggestion,
    };
  }

  // Suggest, never apply, keyword-matched tags (#2830).
  const suggestedTags = suggestTags(
    await resolveTaskAutoAssign(projectId, title, description),
    createArgs.tagIds,
  );
  if (suggestedTags.length && result?.taskId) {
    result.suggestedTags = suggestedTags;
  }

  if (autoContext) {
    result.autoContext = {
      filesFound: autoContext.files.length,
      topFiles: autoContext.files,
    };
  }

  // Surface what the engine did and what it wants confirmed, in the SAME
  // response that created the task — so an agent can resolve its suggestions in
  // the same turn instead of discovering them on a later read it may never do.
  let previewed = [];
  if (autolink && result?.taskId && projectId) {
    const { proposals } = await previewEntityLinks({
      projectId,
      subjectType: 'task',
      subjectId: result.taskId,
      paths: (createArgs.linkedFiles || []).map((f) => f.path),
      epicId: createArgs.epicId,
    });
    const { autoLinked, linkSuggestions } = partitionProposals(proposals);
    if (autoLinked.length > 0) result.autoLinked = autoLinked;
    previewed = linkSuggestions;
  }

  // Suggestions need the id resolve_link_suggestions takes; the preview is
  // read-only so its proposals have none. Read them back off the queue the
  // engine writes to (#2297).
  //
  // Deliberately outside the `autolink` guard above: that flag turns off the
  // codebase search this handler does, not the server's own linking. Rows get
  // queued either way, and a task created with autolink:false would otherwise
  // never learn it had suggestions waiting.
  if (result?.taskId) {
    const resolved = await attachSuggestionIds({
      subjectType: 'task',
      subjectId: result.taskId,
      linkSuggestions: previewed,
    });
    if (resolved.linkSuggestions.length > 0) {
      result.linkSuggestions = resolved.linkSuggestions;
      result.linkSuggestionsNote = resolved.partial
        ? 'Resolve these with resolve_link_suggestions using each suggestionId. Some have no '
          + 'suggestionId yet and more may still be queued — call list_agent_suggestions '
          + `action:"link" entityType:"task" entityId:"${result.taskId}" for the authoritative set.`
        : 'Resolve these with resolve_link_suggestions using each suggestionId.';
    }
  }

  // Attach create-time links (E-225) — best effort, never fails the create.
  await attachLinks(result, {
    sourceType: 'task',
    sourceId: result?.taskId,
    links: args.links,
  });

  // Reminders (E-265) — applied once the task exists. A bad time is reported
  // on the result rather than failing a create that already happened.
  if (hasReminderChanges(reminders) && result?.taskId) {
    try {
      const rem = await taskReminders({ taskId: result.taskId, reminders });
      result.reminders = rem?.reminders ?? rem;
      if (rem?.timezoneNote) result.timezoneNote = rem.timezoneNote;
    } catch (err) {
      result.remindersError = `Task created, but the reminder was not set: ${err.message}`;
    }
  }

  // Enrich with web URL
  const webUrl = await buildTaskUrl(result?.taskNumber, result);
  if (webUrl) result.webUrl = webUrl;

  // Write active session file if task starts in_progress
  if (args.status === 'in_progress' && result?.taskId) {
    await writeActiveSession({
      taskId: result.taskId,
      taskNumber: result.taskNumber,
      title: args.title,
      epicId: args.epicId,
    });
  }

  return result;
}

/**
 * Build a task description enriched with drift evidence (branch + changed
 * files), mirroring the desktop quick-create dialog so retroactively-captured
 * untracked work carries the same context.
 */
function buildUntrackedDescription({ description, branch, changedFiles }) {
  const parts = [];
  if (description && description.trim()) parts.push(description.trim());

  const evidence = [];
  if (branch) evidence.push(`**Branch:** ${branch}`);
  if (Array.isArray(changedFiles) && changedFiles.length > 0) {
    evidence.push(`**Changed files (${changedFiles.length}):**`);
    for (const f of changedFiles) evidence.push(`- ${f}`);
  }
  if (evidence.length > 0) {
    parts.push(`_Captured as untracked work._\n\n${evidence.join('\n')}`);
  }
  return parts.join('\n\n');
}

/**
 * Retroactively report work done without a task (E-200 #958). This is the
 * agent-side counterpart to the desktop quick-create dialog (#955): when Claude
 * realizes mid-conversation that it made changes without a tracked task (e.g. a
 * "just fix this real quick" request), it calls this to capture the work.
 *
 * Creates a task classified by `origin` (default "untracked"), enriches the
 * description with the branch + changed files, links the discovery chain when
 * provided, and starts it in_progress so it becomes the active task — which
 * also writes active-session.json for the desktop app to pick up (via the
 * shared createTask path). Returns the created task so the agent can continue
 * tracking against it.
 */
/**
 * Create many tasks in one API call (E-227 #2225).
 *
 * The win is per-REQUEST cost, not per-task work: N individual creates pay N
 * bcrypt compares, key lookups, plan checks, rate-limit counts and RLS
 * connection acquires. One call pays each once. A burst of individual creates is
 * what took the app down for 45 minutes on 2026-07-28.
 *
 * Deliberately thinner than createTask. The single-create path also resolves code
 * context (a getContext call), applies links, and previews autolink proposals —
 * all per task. Doing that here would reintroduce the per-item round trips this
 * exists to remove, and turn one call into 3N. So this creates the tasks and
 * reports what happened; enrich individually afterwards if a task needs it.
 *
 * Never throws on a partial failure — per-item outcomes come back in `results`
 * so the caller can retry precisely the failures instead of re-sending a batch
 * that would duplicate everything already created.
 */
export async function bulkCreateTasks(args) {
  const { projectId, epicId, tasks = [] } = args;

  if (!projectId) throw new Error('projectId is required');
  if (!Array.isArray(tasks) || tasks.length === 0) {
    throw new Error('tasks must be a non-empty array');
  }
  // Checked client-side too so an oversized batch fails immediately with
  // actionable advice rather than spending a request to be rejected.
  if (tasks.length > 40) {
    throw new Error(
      `cannot create ${tasks.length} tasks in one call (limit 40) — ` +
      'split into batches of 40 or fewer',
    );
  }

  const result = await callEzmodoAPI('mcpBulkCreateTasks', {
    projectId,
    epicId,
    tasks: tasks.map(({ changedFiles, linkedFiles, ...rest }) => ({
      ...rest,
      // Accept the same two spellings as manage_task so callers do not have to
      // remember which shape this tool wants.
      linkedFiles: normalizeChangedFiles(changedFiles, linkedFiles),
    })),
  });

  const created = result?.created ?? 0;
  const failed = result?.failed ?? 0;
  const results = result?.results ?? [];

  const out = {
    created,
    failed,
    results,
    message: failed === 0
      ? `Created ${created} task${created === 1 ? '' : 's'} in one request.`
      : `Created ${created} of ${created + failed}. ${failed} failed — retry ONLY the ` +
        'items listed in failures; the successful tasks already exist.',
  };

  // Surface failures separately: an agent scanning a 40-entry array can miss
  // three error fields, and re-running the whole batch is the costly mistake.
  if (failed > 0) {
    out.failures = results
      .filter((r) => r.error)
      .map((r) => ({ index: r.index, title: r.title, error: r.error }));
  }

  if (created > 0) {
    out.taskNumbers = results.filter((r) => r.taskNumber).map((r) => r.taskNumber);
  }

  return out;
}

export async function reportUntrackedWork(args) {
  const {
    projectId,
    title,
    description,
    origin = 'untracked',
    discoveredDuringTaskId,
    branch,
    changedFiles,
    epicId,
    featureId,
    links,
  } = args;

  if (!projectId) throw new Error('projectId is required');
  if (!title) throw new Error('title is required');

  // A featureId is just a link to the feature the work advanced — fold it into
  // the links array so untracked work still lands on the capability map.
  const allLinks = [
    ...(Array.isArray(links) ? links : []),
    ...(featureId ? [{ targetType: 'feature', targetId: featureId }] : []),
  ];

  const createArgs = {
    projectId,
    title,
    description: buildUntrackedDescription({ description, branch, changedFiles }),
    status: 'in_progress',
    origin,
    ...(discoveredDuringTaskId ? { discoveredDuringTaskId } : {}),
    ...(epicId ? { epicId } : {}),
    ...(allLinks.length > 0 ? { links: allLinks } : {}),
    ...(Array.isArray(changedFiles) && changedFiles.length > 0
      ? { linkedFiles: changedFiles.map((path) => ({ path, source: 'mcp' })) }
      : {}),
  };

  return createTask(createArgs);
}

async function updateTask(allArgs) {
  // addLinks/removeLinks are not fields of the task update endpoint; they are
  // applied through the links endpoint after it (#3414).
  const { reminders, addLinks, removeLinks, ...args } = allArgs;
  const linkChanges = { addLinks, removeLinks };
  const noTaskFields = Object.keys(args).every((k) => k === 'taskId');
  // A call that only changes reminders (E-265) and/or links is not a task
  // update at all.
  if (noTaskFields && (hasReminderChanges(reminders) || hasLinkUpdates(linkChanges))) {
    const base = hasReminderChanges(reminders)
      ? await taskReminders({ taskId: args.taskId, reminders })
      : { taskId: args.taskId };
    return attachLinkUpdates(base, { sourceType: 'task', sourceId: args.taskId, ...linkChanges });
  }

  const result = await callEzmodoAPI('mcpUpdateTask', args);
  if (hasReminderChanges(reminders) && !result?.blocked) {
    const rem = await taskReminders({ taskId: args.taskId, reminders });
    if (result && typeof result === 'object') {
      result.reminders = rem?.reminders ?? rem;
      if (rem?.timezoneNote) result.timezoneNote = rem.timezoneNote;
      if (rem?.done) result.remindersDone = rem.done;
      if (rem?.failed?.length) result.remindersFailed = rem.failed;
    }
  }

  // If the milestone is frozen and the operation was blocked, return guidance
  if (result?.blocked) {
    return {
      blocked: true,
      freezeType: result.freezeType,
      milestoneId: result.milestoneId,
      milestoneName: result.milestoneName,
      message: `Milestone Frozen (${result.milestoneName || 'unknown'}, ${result.freezeType}): ${result.reason || 'No reason provided'}`,
      allowedTaskTypes: result.allowedTaskTypes || [],
      suggestion: result.suggestion,
    };
  }

  // Manage active session file based on status transitions
  if (args.status) {
    const endStatuses = ['completed', 'cancelled', 'in_review', 'deferred'];
    if (args.status === 'in_progress') {
      // Fetch full task data to populate session file
      try {
        const taskResult = await callEzmodoAPI('mcpGetTask', { taskId: args.taskId });
        if (taskResult?.task) {
          await writeActiveSession({
            taskId: taskResult.task.id,
            taskNumber: taskResult.task.taskNumber,
            title: taskResult.task.title,
            epicId: taskResult.task.epicId,
          });
        }
      } catch (err) {
        getLogger().warn('Failed to fetch task for session file', { error: err.message });
      }
    } else if (endStatuses.includes(args.status)) {
      await clearActiveSession();
    }
  }

  return attachLinkUpdates(result, { sourceType: 'task', sourceId: args.taskId, ...linkChanges });
}

async function completeTask(args) {
  const result = await callEzmodoAPI('mcpCompleteTask', args);
  await clearActiveSession();
  return result;
}

async function deferTask(args) {
  // Required: taskId + reason. The API rejects on missing values but a JS-side
  // guard surfaces a clearer error to MCP callers without a round trip.
  if (!args.taskId) {
    throw new Error('taskId is required for defer');
  }
  if (!args.reason || !args.reason.trim()) {
    throw new Error('reason is required for defer');
  }
  return callEzmodoAPI('mcpDeferTask', {
    taskId: args.taskId,
    reason: args.reason,
    stepId: args.stepId,
    unblockedBy: args.unblockedBy,
  });
}

export async function searchTasks(args) {
  // Use semantic search if searchText is provided and projectId is available
  if (args.searchText && args.projectId) {
    try {
      // Transform args for semantic search API
      const semanticArgs = {
        projectId: args.projectId,
        query: args.searchText,
        entityType: 'task',
        minSimilarity: args.minSimilarity || 0.3,
        limit: args.limit || 10,
        // Pass through filter params
        status: args.status,
        priority: args.priority,
        labels: args.labels,
        assignees: args.assignees,
        epicId: args.epicId,
      };

      const result = await callEzmodoAPI('mcpSemanticTaskSearch', semanticArgs);

      // Fall back to basic search if semantic returns no results (e.g., no embeddings)
      if (!result.results || result.results.length === 0) {
        getLogger().info('Semantic search empty, falling back to basic search', { projectId: args.projectId });
        return callEzmodoAPI('mcpSearchTasks', args);
      }

      // Transform semantic search response to match expected format
      return {
        success: true,
        tasks: result.results,
        count: result.totalCount || result.results.length,
        searchType: 'semantic',
        query: args.searchText,
      };
    } catch (error) {
      // Fall back to basic search if semantic search fails
      getLogger().warn('Semantic search failed, falling back to basic search', { error: error.message });
      return callEzmodoAPI('mcpSearchTasks', args);
    }
  }

  // Use basic filter-based search when no searchText or projectId
  return callEzmodoAPI('mcpSearchTasks', args);
}

export async function getTask(rawArgs) {
  const args = await withRefResolved(rawArgs, 'taskId', 'task');
  // The session that asked questions on this task reading it counts as it
  // checking for answers (#3893).
  const sessionId = getAgentSessionId();
  const result = await callEzmodoAPI('mcpGetTask', sessionId ? { ...args, sessionId } : args);
  const webUrl = await buildTaskUrl(result?.task?.taskNumber, result?.task);
  if (webUrl && result?.task) result.task.webUrl = webUrl;
  return withReviewFeedback(result);
}

// A task sent back from review carries the reviewer's feedback in its
// knowledge (#3440). Lift the newest item to the top of the response, ahead of
// `task`, so a resumed agent reads it before anything else. Knowledge itself is
// left as it is.
function withReviewFeedback(result) {
  const reviewFeedback = latestReviewFeedback(result?.task?.context?.knowledge);
  if (!reviewFeedback) return result;
  return { reviewFeedback, ...result };
}

// Link a commit to a task, deriving its changed files when the caller did not
// supply them.
//
// `files` has always been optional and callers routinely omit it, which costs
// more than it looks: without paths the task is invisible to auto-linking
// forever, since the engine has nothing to resolve against the paths features
// own. Measured on saltpig, 359 of 1224 tasks carrying a commit had no
// linked files at all.
//
// The fix is derivation rather than discipline. The commit SHA is already
// required, and the MCP server runs in the working tree where the commit was
// made, so the file list is a fact one command away — the agent still just
// passes a SHA. Best-effort throughout: a commit link must never fail because
// the files could not be read.
//
// The same commit also updates the project's context manifest (the API holds
// the only copy; nothing regenerates it on push). That runs after the link
// succeeds, is skipped with `updateManifest: false`, and reports under the
// response's `manifest` key — including `needsSummary`, the paths the agent
// should now describe with update_manifest_entries. It never fails the link.
async function linkCommitToTask(args) {
  const { updateManifest = true, ...linkArgs } = args;
  if (isRemoteRequest()) {
    // Over the connector the checkout is not here: git and the manifest scope
    // file would be read from our container, at a caller-chosen
    // workingDirectory (E-297 #3354). The API derives what it needs itself.
    delete linkArgs.workingDirectory;
    const result = await callEzmodoAPI('mcpLinkCommitToTask', linkArgs);
    const manifest = { skipped: await remoteManifestSkip(linkArgs.projectId, linkArgs.taskId) };
    return result && typeof result === 'object' ? { ...result, manifest } : result;
  }
  const result = await callEzmodoAPI('mcpLinkCommitToTask', await withCommitFiles(linkArgs));
  if (updateManifest === false) {
    return result;
  }
  const manifest = await applyCommitToManifest({
    sha: linkArgs.sha,
    projectId: linkArgs.projectId,
    workingDirectory: linkArgs.workingDirectory,
  });
  return result && typeof result === 'object' ? { ...result, manifest } : result;
}

// Why a remote link_commit leaves the manifest alone. A project with no
// manifest at all is told how one is started (D:239 frame A, T:5012); asking
// is best-effort and never fails the link.
async function remoteManifestSkip(projectIdArg, taskId) {
  const fallback = 'remote connection: the manifest is updated from a local checkout';
  try {
    const projectId = projectIdArg ||
      (taskId ? (await callEzmodoAPI('mcpGetTask', { taskId }))?.task?.projectId : null);
    if (!projectId) return fallback;
    const status = await callEzmodoAPI('mcpGetManifestStatus', { projectId });
    return status && status.exists === false ? MANIFEST_MISSING_REMOTE_MESSAGE : fallback;
  } catch {
    return fallback;
  }
}

// The link args with `files` derived from git when the caller supplied none.
async function withCommitFiles(args) {
  if (Array.isArray(args.files) && args.files.length > 0) {
    return args;
  }

  let files = [];
  try {
    const repoRoot = getRepositoryRoot(args.workingDirectory || process.cwd());
    if (repoRoot) {
      files = getCommitFiles(repoRoot, args.sha);
    }
  } catch (error) {
    getLogger().warn('Could not derive commit files', { sha: args.sha, error: error.message });
  }

  if (files.length === 0) {
    return args;
  }
  getLogger().info('Derived commit files for link_commit', { sha: args.sha, count: files.length });
  return { ...args, files };
}

async function unlinkCommitFromTask(args) {
  return callEzmodoAPI('mcpUnlinkCommitFromTask', args);
}

async function getTaskCommits(args) {
  return callEzmodoAPI('mcpGetTaskCommits', args);
}

// Generate (and persist) the task's grounded "how it works" living description
// via the model. AI-quota gated server-side (mirrors projects.generateProjectHowItWorks).
async function generateTaskHowItWorks({ taskId }) {
  return callEzmodoAPI('mcpGenerateTaskHowItWorks', { taskId });
}

/**
 * Read the grounded context for a task's how-it-works before writing it with
 * apply_how_it_works: its intent plus every source ref apply will accept
 * (E-283 #3173). No model call.
 */
async function taskHowItWorksContext({ taskId }) {
  if (!taskId) throw new Error('taskId is required for how_it_works_context');
  return callEzmodoAPI('mcpTaskHowItWorksContext', { taskId });
}

// Apply (persist) a LOCAL-agent-authored "how it works" for a task (BYO-AI,
// E-190). The agent writes { markdown, sources }; the server validates the cited
// sources against the real grounded context before saving. No server model call.
async function applyTaskHowItWorks({ taskId, markdown, sources }) {
  return callEzmodoAPI('mcpApplyTaskHowItWorks', { taskId, markdown, sources });
}

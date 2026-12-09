/**
 * Epic Handlers
 * Handler functions for epic-related MCP tools
 *
 * Project-First Hierarchy: Epics belong to projects (required),
 * with optional milestone linking.
 *
 * Tags: only the tagIds the caller passes are applied, in the create request
 * itself. Keyword matches against the local project cache come back as
 * `suggestedTags` (see lib/auto-assign.js for why they are not applied).
 */

import { callEzmodoAPI } from '../lib/http-client.js';
import { resolveEpicAutoAssign } from '../lib/auto-assign.js';
import { suggestTags } from '../lib/suggested-tags.js';
import { buildEpicUrl } from '../lib/web-url.js';
import { attachLinks } from '../lib/links-at-create.js';
import { attachLinkUpdates, hasLinkUpdates } from '../lib/link-updates.js';
import { normalizeChangedFiles } from '../lib/changed-files.js';
import { moveOutDeferredFromEpic } from './move-out-deferred.js';
import { withRefResolved } from '../lib/ref-lookup.js';

// Statuses an epic may be created in (#3224). "active" is accepted only with
// `tasks`; the API enforces the same rule and answers 400 otherwise.
const CREATE_STATUSES = ['backlog', 'ready'];

/**
 * Flatten the nested-task result into the fields an agent acts on (#2247).
 *
 * Mutates `result` in place, mirroring create_tasks: failures are surfaced as
 * their own list because an agent scanning a 40-entry array can miss three error
 * fields, and re-running the create is the costly mistake — it would make a
 * second epic on top of duplicating the tasks that succeeded.
 */
function summarizeNestedTasks(result) {
  if (!result) return;
  const created = result.tasks?.created ?? 0;
  const failed = result.tasks?.failed ?? 0;
  const results = result.tasks?.results ?? [];

  if (result.tasksError) {
    result.message = `Epic created, but no tasks were: ${result.tasksError}. ` +
      'The epic exists — send the tasks with create_tasks rather than creating the epic again.';
    return;
  }

  result.message = failed === 0
    ? `Created the epic and ${created} task${created === 1 ? '' : 's'} in one request.`
    : `Epic created with ${created} of ${created + failed} tasks. ${failed} failed — the epic and the ` +
      'successful tasks exist, so retry ONLY the items listed in failures with create_tasks.';

  if (failed > 0) {
    result.failures = results
      .filter((r) => r.error)
      .map((r) => ({ index: r.index, title: r.title, error: r.error }));
  }
  if (created > 0) {
    result.taskNumbers = results.filter((r) => r.taskNumber).map((r) => r.taskNumber);
  }
}

/**
 * Dispatch manage_epic actions to the appropriate handler
 */
export async function manageEpic(args) {
  const { action, ...params } = args;
  switch (action) {
  case 'create': return createEpic(params);
  case 'update': return updateEpic(params);
  case 'generate_how_it_works': return generateEpicHowItWorks(params);
  case 'apply_how_it_works': return applyEpicHowItWorks(params);
  case 'how_it_works_context': return epicHowItWorksContext(params);
  case 'add_editor': return manageEpicEditor('add', params);
  case 'remove_editor': return manageEpicEditor('remove', params);
  case 'release': return releaseEpic(params);
  case 'move_out_deferred': return moveOutDeferredFromEpic(params);
  default: throw new Error(
    `Unknown action: ${action}. Expected create, update, generate_how_it_works, apply_how_it_works, ` +
    'add_editor, remove_editor, release or move_out_deferred.',
  );
  }
}

// Release this epic (E-262 #3067): a milestone named after the epic (E-366), the epic
// in it and, unless newCandidate is false, its first candidate — one call
// instead of three. An epic already in an unshipped milestone is refused with
// that milestone (409), because the next build of it is a new candidate there,
// not a second milestone.
async function releaseEpic({ epicId, version, name, parentMilestoneId, newCandidate, kind, deliverable }) {
  if (!epicId) throw new Error('epicId is required to release an epic');
  const body = { id: epicId };
  if (version !== undefined) body.version = version;
  if (name !== undefined) body.name = name;
  if (parentMilestoneId !== undefined) body.parentMilestoneId = parentMilestoneId;
  if (newCandidate !== undefined) body.newCandidate = newCandidate;
  if (kind !== undefined) body.kind = kind;
  if (deliverable !== undefined) body.deliverable = deliverable;
  return callEzmodoAPI('mcpReleaseEpic', body);
}

// Choose who else may change an epic's plan (E-259 #2802). The server decides
// who may do this; the tool only checks it was asked something answerable.
async function manageEpicEditor(action, { epicId, editorUserId }) {
  if (!epicId) throw new Error(`epicId is required to ${action} an editor`);
  if (!editorUserId) throw new Error(`editorUserId is required to ${action} an editor`);
  return callEzmodoAPI('mcpManageEpicEditors', { epicId, userId: editorUserId, action });
}

// (Re)generate the epic's grounded, source-attributed "how it works" living
// description (E-237 #2382). An epic's reality is its tasks — their status,
// captured decisions and linked commits — and its intent is the epic description
// plus the decisions reached by walking those tasks (settled model A, #2376).
// Server-side: one model call, AI-quota gated.
async function generateEpicHowItWorks({ epicId }) {
  return callEzmodoAPI('mcpGenerateEpicHowItWorks', { epicId });
}

/**
 * Read the grounded context for an epic's how-it-works before writing it with
 * apply_how_it_works: its intent plus every source ref apply will accept
 * (E-283 #3173). No model call.
 */
async function epicHowItWorksContext({ epicId }) {
  if (!epicId) throw new Error('epicId is required for how_it_works_context');
  return callEzmodoAPI('mcpEpicHowItWorksContext', { epicId });
}

// Apply (persist) a LOCAL-agent-authored "how it works" for an epic (BYO-AI,
// E-190). Cited sources are validated server-side against the real grounded
// context before saving; no model call, so no AI quota is spent.
async function applyEpicHowItWorks({ epicId, markdown, sources }) {
  return callEzmodoAPI('mcpApplyEpicHowItWorks', { epicId, markdown, sources });
}

async function createEpic(args) {
  // `links` is applied by the MCP layer after the epic exists (E-225).
  const { links, tasks, ...createArgs } = args;
  const { title, description } = createArgs;

  // Checked client-side too so an oversized breakdown fails immediately with
  // actionable advice rather than spending a request to be rejected.
  if (tasks?.length > 40) {
    throw new Error(
      `cannot create ${tasks.length} tasks with an epic in one call (limit 40) — ` +
      'create the epic with the first 40, then send the rest with create_tasks',
    );
  }

  // An epic starts in backlog or ready (#3224): scope creep is measured from
  // the moment it becomes active, so a bare create cannot skip that step. The
  // one exception is a create that brings its tasks, which the API creates in
  // backlog, fills, then activates. Checked here too so the agent gets the
  // advice without spending a request on the 400.
  const status = createArgs.status;
  if (status && !CREATE_STATUSES.includes(status) && !(status === 'active' && tasks?.length)) {
    throw new Error(
      `an epic cannot be created as "${status}": create the epic in backlog or ready, then set it active ` +
      'with action "update" once its tasks are in (or pass status "active" together with `tasks`)',
    );
  }

  // An epic with its breakdown goes to the composing endpoint (#2247) so the
  // whole thing is one request; without tasks nothing changes. Everything below
  // this line — suggested tags, links, web URL — acts on the EPIC and so is identical
  // either way.
  const result = tasks?.length
    ? await callEzmodoAPI('mcpCreateEpicWithTasks', {
      ...createArgs,
      tasks: tasks.map(({ changedFiles, linkedFiles, ...rest }) => ({
        ...rest,
        // Accept the same two spellings as manage_task, matching create_tasks.
        linkedFiles: normalizeChangedFiles(changedFiles, linkedFiles),
      })),
    })
    : await callEzmodoAPI('mcpCreateEpic', createArgs);

  if (tasks?.length) summarizeNestedTasks(result);
  if (result?.activationError) {
    result.message = `${result.message ?? 'Epic created.'} It was left in backlog because activating it failed: ` +
      `${result.activationError}. Set it active with action "update" when that is resolved.`;
  }

  // Suggest, never apply, keyword-matched tags (#2830).
  const suggestedTags = suggestTags(await resolveEpicAutoAssign(title, description), createArgs.tagIds);
  if (suggestedTags.length && result?.epicId) {
    result.suggestedTags = suggestedTags;
  }

  // Attach create-time links (E-225) — best effort, never fails the create.
  await attachLinks(result, { sourceType: 'epic', sourceId: result?.epicId, links });

  // Enrich with web URL
  const webUrl = await buildEpicUrl(result?.epicNumber, result);
  if (webUrl) result.webUrl = webUrl;

  return result;
}

async function updateEpic(allArgs) {
  // addLinks/removeLinks are not fields of the epic update endpoint; they are
  // applied through the links endpoint after it (#3414).
  const { addLinks, removeLinks, ...args } = allArgs;
  const linkChanges = { addLinks, removeLinks };
  const linksOnly = hasLinkUpdates(linkChanges)
    && Object.keys(args).every((k) => k === 'epicId');
  const result = linksOnly
    ? { epicId: args.epicId }
    : await callEzmodoAPI('mcpUpdateEpic', args);

  // If the milestone is frozen and the operation was blocked, return guidance
  if (result?.blocked) {
    return {
      blocked: true,
      freezeType: result.freezeType,
      milestoneId: result.milestoneId,
      milestoneName: result.milestoneName,
      message: `Milestone Frozen (${result.milestoneName || 'unknown'}, ${result.freezeType}): ${result.reason || 'No reason provided'}`,
      suggestion: result.suggestion,
    };
  }

  return attachLinkUpdates(result, { sourceType: 'epic', sourceId: args.epicId, ...linkChanges });
}

export async function searchEpics(args) {
  return callEzmodoAPI('mcpSearchEpics', args);
}

export async function listEpics(args) {
  return callEzmodoAPI('mcpListEpics', args);
}

export async function getEpic(rawArgs) {
  const args = await withRefResolved(rawArgs, 'epicId', 'epic');
  const result = await callEzmodoAPI('mcpGetEpic', args);
  const webUrl = await buildEpicUrl(result?.epic?.epicNumber, result?.epic);
  if (webUrl && result?.epic) result.epic.webUrl = webUrl;
  return result;
}

/**
 * Read an epic's plan with its current revision (E-259).
 */
export async function getEpicPlan(args) {
  return callEzmodoAPI('mcpGetEpicPlan', args);
}

/**
 * Save an epic's plan against the revision it was read at (E-259). A conflict
 * is returned as a result, not thrown: it is an expected outcome when several
 * people's AIs share a plan, and the agent needs the current plan and what
 * changed to redo its edit.
 */
export async function updateEpicPlan(args) {
  try {
    return await callEzmodoAPI('mcpUpdateEpicPlan', args);
  } catch (err) {
    if (err?.code === 'PLAN_CONFLICT') {
      const details = err.details || {};
      return {
        saved: false,
        conflict: true,
        message: `Someone else changed this plan since revision ${details.baseRevision}. ` +
          'Nothing was saved. Apply your change to the current plan below and save again with ' +
          `baseRevision ${details.currentRevision}. Do not resend your old copy.`,
        currentRevision: details.currentRevision,
        changesSince: details.changesSince || [],
        currentPlan: details.current || null,
      };
    }
    throw err;
  }
}

/**
 * Catch me up (E-259 #2746): what changed on an epic since the caller last
 * looked. Marks it caught up unless markSeen is false.
 */
export async function getEpicActivity(args) {
  const params = { epicId: args.epicId };
  if (args.since) params.since = args.since;
  if (args.markSeen === false) params.markSeen = 'false';
  // Live mode (#2748): the API waits for news, up to its own cap.
  if (args.waitSeconds > 0) params.waitSeconds = Math.min(Math.floor(args.waitSeconds), 25);
  return callEzmodoAPI('mcpGetEpicActivity', params);
}

/**
 * An epic's discussion, oldest first (E-259).
 */
export async function listEpicComments(args) {
  return callEzmodoAPI('mcpListEpicComments', args);
}

/**
 * Post to an epic's discussion, or reply in a thread (E-259).
 */
export async function addEpicComment(args) {
  return callEzmodoAPI('mcpAddEpicComment', args);
}

/**
 * Suggest a change to an epic's plan, and answer suggestions (E-259 #2745).
 *
 * One tool with actions rather than five tool names: the tool list is read by
 * every agent on every call, so each new name costs everyone.
 */
export async function managePlanProposal(args = {}) {
  const { action } = args;

  switch (action) {
  case 'propose': {
    if (!args.epicId) throw new Error('epicId is required to suggest a change');
    if (!args.plan && !args.ops) {
      throw new Error('Send the plan you want (or the individual changes) to suggest a change');
    }
    return callEzmodoAPI('mcpProposePlanChange', {
      epicId: args.epicId,
      plan: args.plan,
      ops: args.ops,
      title: args.title,
      rationale: args.rationale,
    });
  }

  case 'list': {
    if (!args.epicId) throw new Error('epicId is required to list proposals');
    const params = { epicId: args.epicId };
    if (args.status) params.status = args.status;
    return callEzmodoAPI('mcpListPlanProposals', params);
  }

  case 'get': {
    if (!args.proposalId) throw new Error('proposalId is required');
    return callEzmodoAPI('mcpListPlanProposals', { proposalId: args.proposalId });
  }

  case 'review': {
    if (!args.proposalId) throw new Error('proposalId is required to answer a proposal');
    if (!args.accept?.length && !args.reject?.length) {
      throw new Error('Say which changes you are taking (accept) and which you are not (reject)');
    }
    return callEzmodoAPI('mcpReviewPlanProposal', {
      proposalId: args.proposalId,
      accept: args.accept || [],
      reject: args.reject || [],
      note: args.note,
    });
  }

  case 'withdraw': {
    if (!args.proposalId) throw new Error('proposalId is required to take back a proposal');
    return callEzmodoAPI('mcpReviewPlanProposal', { proposalId: args.proposalId, withdraw: true });
  }

  default:
    throw new Error(
      `Unknown action "${action}". Use propose, list, get, review or withdraw.`
    );
  }
}

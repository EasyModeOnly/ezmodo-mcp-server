/**
 * Question Handlers (E-333 #3829)
 * manage_question and list_questions: thin wrappers over /api/mcp/v1/questions.
 * Validation and who may do what are server-side, in core/questions.Service.
 */

import { callEzmodoAPI } from '../lib/http-client.js';
import { getAgentSessionId } from '../lib/agent-session.js';
import { localProjectFor } from '../lib/local-project.js';

/** The longest a single wait call may hold (the API caps it at 50 s too). */
const MAX_WAIT_SECONDS = 50;

/** Dispatch manage_question actions. */
export async function manageQuestion(args = {}) {
  const { action, ...params } = args;
  switch (action) {
  case 'create': return createQuestion(params);
  case 'update': return updateQuestion(params);
  case 'withdraw': return withdrawQuestion(params);
  case 'wait': return waitForAnswer(params);
  case 'route': return routeQuestion(params);
  default:
    throw new Error(`Unknown action: ${action}. Expected create, update, withdraw, wait or route.`);
  }
}

async function createQuestion({
  taskId, epicId, kind, title, body, link, blocking, ownerId, sessionId, followUpTaskId, choices,
  teamId, topic, routeReason, subjectType, subjectId,
}) {
  if (!taskId && !epicId) {
    throw new Error('taskId or epicId is required: ask on the task (or epic) the answer unblocks');
  }
  return callEzmodoAPI('mcpCreateQuestion', compact({
    taskId, epicId, kind, title, body, link, blocking, ownerId,
    // Default to this process's session, so reads from it can be matched (#3893).
    sessionId: sessionId ?? getAgentSessionId() ?? undefined,
    followUpTaskId,
    // Approval only (T:4380): the structured choices the card renders.
    choices,
    // Ask a team (E-381 T:4864): by id or by a topic it answers.
    teamId, topic, routeReason,
    // What it is about (T:4944), when the link does not say.
    subject: subjectOf(subjectType, subjectId),
  }));
}

/**
 * The API's subject {type, id} from the flat tool params (T:4944). Nothing
 * when subjectId is not given; "" clears it (update). The type defaults to
 * "design", the only one there is.
 */
export function subjectOf(subjectType, subjectId) {
  if (subjectId === undefined || subjectId === null) return undefined;
  const id = String(subjectId).trim();
  if (id === '') return { type: '', id: '' };
  return { type: subjectType || 'design', id };
}

/**
 * route (E-381 T:4864): move an open question to the team that answers it,
 * by teamId or topic. An unknown topic is refused with the valid ones.
 */
async function routeQuestion({ questionId, teamId, topic, routeReason, note }) {
  if (!questionId) throw new Error('questionId is required');
  if (!teamId && !topic) throw new Error('teamId or topic is required: the team to send it to');
  return callEzmodoAPI('mcpRouteQuestion', compact({ questionId, teamId, topic, reason: routeReason, note }));
}

async function updateQuestion({
  questionId, title, body, link, blocking, ownerId, followUpTaskId, choices, subjectType, subjectId,
}) {
  if (!questionId) throw new Error('questionId is required');
  return callEzmodoAPI('mcpUpdateQuestion', compact({
    questionId, title, body, link, blocking, ownerId, followUpTaskId, choices,
    subject: subjectOf(subjectType, subjectId),
  }));
}

async function withdrawQuestion({ questionId }) {
  if (!questionId) throw new Error('questionId is required');
  return callEzmodoAPI('mcpWithdrawQuestion', { questionId });
}

/**
 * wait (#3893): hold until one of the questions (or decisions to make) you
 * asked is answered, or about 50 seconds pass. While you wait the person's
 * Inbox shows you as waiting for their answer. Call it again to keep waiting.
 */
async function waitForAnswer({ questionId, questionIds, timeoutSeconds }) {
  const ids = [...new Set([...(questionIds || []), ...(questionId ? [questionId] : [])])];
  if (ids.length === 0) {
    throw new Error('questionIds is required: the questions (or decisions to make) you asked and are waiting on');
  }
  const seconds = Number.isFinite(timeoutSeconds) && timeoutSeconds > 0
    ? Math.min(Math.floor(timeoutSeconds), MAX_WAIT_SECONDS)
    : undefined;
  return callEzmodoAPI('mcpWaitQuestions', compact({ questionIds: ids, timeoutSeconds: seconds }));
}

/**
 * list_questions: by task, by epic, or everything asked with this key in an
 * organization. An organization-wide read in a checkout is narrowed to the
 * checkout's project (T:4896), so a session reads, and with unseen uses up,
 * only its own project's answers. Over the remote connector there is no
 * checkout, so only a projectId the agent passes narrows it.
 */
export async function listQuestions(args = {}) {
  const { taskId, epicId, organizationId, answeredSince, status, unseen, limit, offset } = args;
  if (args.report) return questionsReport(args);
  if (!taskId && !epicId && !organizationId) {
    throw new Error('Pass taskId, epicId, or organizationId');
  }
  return callEzmodoAPI('mcpListQuestions', compact({
    taskId, epicId, organizationId,
    projectId: await listProjectId(args),
    answeredSince, status,
    unseen: unseen ? 'true' : undefined,
    limit: limit || undefined,
    offset: offset || undefined,
    // The asking session reading its own open questions counts as it
    // checking for answers (#3893).
    sessionId: getAgentSessionId() ?? undefined,
  }));
}

/**
 * list_questions report:true (E-381 T:4868): questions asked of teams, by
 * team and by asker, with median time to claim and answer and the longest
 * waiting. Workspace-wide unless projectId is passed: unlike the list, the
 * report is not narrowed to the checkout's project, because comparing
 * teams across projects is what it is for.
 */
async function questionsReport({ organizationId, projectId, days }) {
  if (!organizationId) throw new Error('report needs organizationId');
  return callEzmodoAPI('mcpQuestionsReport', compact({
    organizationId, projectId, days: days || undefined,
  }));
}

/**
 * The project an organization-wide list_questions reads (T:4896): the one
 * the agent names, else this checkout's. None with a task or epic (it names
 * its own project, and the API refuses another), or with no checkout (the
 * remote connector).
 */
async function listProjectId({ projectId, taskId, epicId, organizationId }) {
  if (taskId || epicId) return undefined;
  if (projectId) return projectId;
  return localProjectFor(organizationId);
}

/**
 * "Answered while you were away" for session start (#3831): what people
 * answered on questions asked with this key that no agent has been shown yet,
 * in the checkout's project (T:4896). Only those are marked shown, so a
 * session in another repo of the workspace still gets its own. Best effort:
 * session start must not fail because of it, so any error returns an empty
 * list.
 */
export async function answeredWhileAway(organizationId, projectId) {
  if (!organizationId) return [];
  try {
    const result = await callEzmodoAPI('mcpListQuestions', compact({
      organizationId, projectId: projectId || undefined, unseen: 'true', limit: 20,
    }));
    const data = result?.data ?? result;
    return Array.isArray(data?.items) ? data.items : [];
  } catch {
    return [];
  }
}

/** Most teams listed in a session's context; the rest by manage_team list_routable. */
const MAX_CONTEXT_TEAMS = 30;

/**
 * The teams an agent can route a question to (E-381 T:4864): each team's
 * id, name and the topics it answers with their one-line descriptions, so a
 * question the developer cannot answer goes to the team whose topics match
 * (manage_question / manage_decision with teamId or topic). Fetched live, not
 * cached in config.json, because a team can stop taking agents' questions at
 * any time. Teams that do not take agents' questions are left out, and so,
 * given the checkout's projectId, are teams nobody on which can see that
 * project (T:4995): routing to them is refused. Best effort: session start
 * must not fail because of it.
 */
export async function fetchRoutableTeams(organizationId, projectId) {
  if (!organizationId) return [];
  try {
    const teams = await routableTeams(organizationId, projectId);
    return teams
      .filter((t) => t && t.acceptsAgentQuestions !== false && !t.unavailableReason)
      .slice(0, MAX_CONTEXT_TEAMS)
      .map((t) => ({
        id: t.id,
        name: t.name,
        ...(t.description ? { description: t.description } : {}),
        topics: (t.topics || []).map((tp) => ({
          name: tp.name,
          ...(tp.description ? { description: tp.description } : {}),
        })),
        hasDefaultOwner: Boolean(t.defaultOwnerId),
      }));
  } catch {
    return [];
  }
}

/**
 * The routable teams, each saying whether it can take a question about
 * projectId. An older API, or a project the key cannot open, falls back to
 * the plain list rather than listing nothing.
 */
async function routableTeams(organizationId, projectId) {
  const read = async (params) => {
    const result = await callEzmodoAPI('mcpListRoutableTeams', params);
    const data = result?.data ?? result;
    return Array.isArray(data?.teams) ? data.teams : [];
  };
  if (projectId) {
    try {
      return await read({ organizationId, projectId });
    } catch {
      // fall through to the plain list
    }
  }
  return read({ organizationId });
}

/** Drops undefined values so they are not sent as empty fields. */
function compact(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
}

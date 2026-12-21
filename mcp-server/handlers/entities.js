/**
 * Entity Handlers
 * Handler functions for goals, teams, and labels
 *
 * Consolidated: manageGoal dispatches create/update/delete.
 * manageTeam dispatches create, update (T:4898), list_routable and set_routing (E-381).
 * getGoal unifies get (by ID or number) and list.
 */

import { callEzmodoAPI } from '../lib/http-client.js';
import { buildGoalUrl } from '../lib/web-url.js';

/**
 * Dispatch manage_goal actions to the appropriate handler
 */
export async function manageGoal(args) {
  const { action, ...params } = args;
  switch (action) {
  case 'create': return createGoal(params);
  case 'update': return updateGoal(params);
  case 'delete': return deleteGoal(params);
  case 'generate_how_it_works': return generateGoalHowItWorks(params);
  case 'apply_how_it_works': return applyGoalHowItWorks(params);
  case 'how_it_works_context': return goalHowItWorksContext(params);
  default: throw new Error(`Unknown action: ${action}`);
  }
}

/**
 * Dispatch manage_team actions to the appropriate handler
 */
export async function manageTeam(args) {
  const { action, ...params } = args;
  switch (action) {
  case 'create': return createTeam(params);
  case 'update': return updateTeam(params);
  case 'list_routable':
    return callEzmodoAPI('mcpListRoutableTeams', pickDefined(params, ['organizationId', 'projectId']));
  case 'set_routing': return setTeamRouting(params);
  default: throw new Error(`Unknown action: ${action}`);
  }
}

/**
 * Unified get/list handler for goals
 */
export async function getGoal(args) {
  // Single goal lookup by ID or number
  if (args.goalId || args.goalNumber) {
    const result = await callEzmodoAPI('mcpGetGoal', args);
    const goalId = result?.goal?.id || result?.goal?.goalId;
    const webUrl = await buildGoalUrl(goalId, result?.goal);
    if (webUrl && result?.goal) result.goal.webUrl = webUrl;
    return result;
  }

  // List mode
  return callEzmodoAPI('mcpListGoals', args);
}

// --- Private helpers ---

async function createGoal(args) {
  const result = await callEzmodoAPI('mcpCreateGoal', args);
  const webUrl = await buildGoalUrl(result?.goalId, result);
  if (webUrl) result.webUrl = webUrl;
  return result;
}

async function updateGoal(args) {
  return callEzmodoAPI('mcpUpdateGoal', args);
}

async function deleteGoal(args) {
  return callEzmodoAPI('mcpDeleteGoal', args);
}

// Generate (and persist) the goal's grounded "how it works" living description
// via the model. AI-quota gated server-side (mirrors features.generateHowItWorks).
async function generateGoalHowItWorks({ goalId }) {
  const result = await callEzmodoAPI('mcpGenerateGoalHowItWorks', { goalId });
  const id = result?.goal?.id || result?.goal?.goalId || goalId;
  const webUrl = await buildGoalUrl(id, result?.goal);
  if (webUrl && result?.goal) result.goal.webUrl = webUrl;
  return result;
}

/**
 * Read the grounded context for a goal's how-it-works before writing it with
 * apply_how_it_works: its intent plus every source ref apply will accept
 * (E-283 #3173). No model call.
 */
async function goalHowItWorksContext({ goalId }) {
  if (!goalId) throw new Error('goalId is required for how_it_works_context');
  return callEzmodoAPI('mcpGoalHowItWorksContext', { goalId });
}

// Apply (persist) a LOCAL-agent-authored "how it works" for a goal (BYO-AI,
// E-190). Cited sources are validated server-side before saving; no model call.
async function applyGoalHowItWorks({ goalId, markdown, sources }) {
  const result = await callEzmodoAPI('mcpApplyGoalHowItWorks', { goalId, markdown, sources });
  const id = result?.goal?.id || result?.goal?.goalId || goalId;
  const webUrl = await buildGoalUrl(id, result?.goal);
  if (webUrl && result?.goal) result.goal.webUrl = webUrl;
  return result;
}

async function createTeam(args) {
  return callEzmodoAPI('mcpCreateTeam', args);
}

// update: a team's parent team and its own projects (T:4898). Only the
// fields given are sent; parentTeamId "" makes the team top-level.
async function updateTeam(args) {
  if (!args.teamId) throw new Error('teamId is required for update');
  if (args.parentTeamId === undefined && args.projectIds === undefined) {
    throw new Error('update needs parentTeamId or projectIds');
  }
  return callEzmodoAPI('mcpUpdateTeam', pickDefined(args, ['organizationId', 'teamId', 'parentTeamId', 'projectIds']));
}

// set_routing: what a team answers and who gets its questions (E-381 T:4861).
// Only the fields given are sent, so an omitted one is left alone.
async function setTeamRouting(args) {
  if (!args.teamId) throw new Error('teamId is required for set_routing');
  return callEzmodoAPI('mcpSetTeamRouting',
    pickDefined(args, ['organizationId', 'teamId', 'topics', 'defaultOwnerId', 'escalationContactId',
      'escalationRemindDays', 'escalationAskerDays', 'escalateToParent', 'acceptsAgentQuestions', 'moveTopics']));
}

function pickDefined(args, keys) {
  const out = {};
  for (const k of keys) {
    if (args[k] !== undefined) out[k] = args[k];
  }
  return out;
}

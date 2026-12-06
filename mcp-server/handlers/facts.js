/**
 * Fact Handlers
 * Handler functions for fact-related MCP tools
 *
 * Facts are project-scoped knowledge entries for tracking:
 * - Decisions and conventions
 * - Reference information
 * - Key context for humans and AI agents
 *
 * Write operations (create, update, delete) invalidate the cache.
 */

import { callEzmodoAPI } from '../lib/http-client.js';
import { invalidateCacheSection } from '../lib/local-cache.js';
import { getAgentSessionId } from '../lib/agent-session.js';
import { scheduleKnowledgeIndexRefresh } from '../lib/knowledge-index.js';

/**
 * Dispatch manage_fact actions to the appropriate handler
 */
export async function manageFact(args) {
  const { action, ...params } = args;
  switch (action) {
  case 'create': return createFact(params);
  case 'update': return updateFact(params);
  case 'delete': return deleteFact(params);
  case 'confirm': return signalFact('confirm', params);
  case 'contradict': return signalFact('contradict', params);
  default: throw new Error(`Unknown action: ${action}`);
  }
}

/**
 * List facts for a project, optionally retrieving a single fact by ID.
 */
export async function listFacts(args) {
  const { projectId, factId, excludeStale } = args;
  return callEzmodoAPI('mcpListFacts', { projectId, factId, excludeStale });
}

/**
 * A fact changed, so the SessionStart knowledge index is out of date (E:363
 * T:4204). Rewritten now rather than at the next session's start, which only
 * reads it. Not awaited; a no-op over HTTP.
 */
function refreshIndex(projectId) {
  if (projectId) scheduleKnowledgeIndexRefresh({ projectId, force: true });
}

/**
 * Create a new fact
 */
async function createFact(args) {
  const result = await callEzmodoAPI('mcpCreateFact', args);
  await invalidateCacheSection('facts');
  refreshIndex(args.projectId);
  return result;
}

/**
 * Update an existing fact
 */
async function updateFact(args) {
  const result = await callEzmodoAPI('mcpUpdateFact', args);
  await invalidateCacheSection('facts');
  refreshIndex(args.projectId);
  return result;
}

/**
 * Delete a fact
 */
async function deleteFact(args) {
  const result = await callEzmodoAPI('mcpDeleteFact', args);
  await invalidateCacheSection('facts');
  refreshIndex(args.projectId);
  return result;
}

/**
 * Confirm or contradict a fact (E:363 T:4203). The stdio server's session id
 * goes with it so the API counts this session once; over HTTP there is none
 * and the API counts the user instead.
 */
async function signalFact(kind, args) {
  const { projectId, factId, note } = args;
  if (!projectId || !factId) {
    throw new Error(`${kind} needs projectId and factId`);
  }
  if (kind === 'contradict' && !note) {
    throw new Error('contradict needs a note saying what you found');
  }
  const body = { projectId, factId, kind, note };
  const sessionId = getAgentSessionId();
  if (sessionId) body.sessionId = sessionId;
  const result = await callEzmodoAPI('mcpSignalFact', body);
  await invalidateCacheSection('facts');
  refreshIndex(args.projectId);
  return result;
}

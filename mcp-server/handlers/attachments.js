/**
 * Attachment Handlers (E-21 #158, Files tab E:382 T:4935)
 * Handler functions for attachment-related MCP tools. Uploads go through the
 * app's two-phase signed-URL flow, not MCP.
 */

import { callEzmodoAPI } from '../lib/http-client.js';
import { localProjectFor } from '../lib/local-project.js';

/**
 * List attachments for a single entity (entityType + entityId) or the
 * project-wide aggregate (projectId). Validation of the mutually-exclusive
 * modes is enforced server-side. summary:true returns the Files tab's counts
 * instead (projectId defaulting to this checkout's project).
 */
export async function listAttachments(args = {}) {
  if (!args.summary) {
    const { summary: _summary, epicSearch: _search, epicLimit: _limit, ...rest } = args;
    return callEzmodoAPI('mcpListAttachments', rest);
  }
  const projectId = await projectOf(args);
  const params = { projectId };
  for (const key of ['epicId', 'epicSearch', 'epicLimit', 'limit', 'offset']) {
    if (args[key] !== undefined && args[key] !== null && args[key] !== '') params[key] = args[key];
  }
  return callEzmodoAPI('mcpAttachmentSummary', params);
}

/**
 * Get a signed download/preview URL for an attachment.
 */
export async function getAttachmentUrl(args) {
  return callEzmodoAPI('mcpGetAttachmentUrl', args);
}

/**
 * Delete one attachment (attachmentId), or many by attachmentIds or match,
 * where dryRun returns the counts and deletes nothing.
 */
export async function deleteAttachment(args = {}) {
  const many = args.attachmentIds !== undefined || args.match !== undefined;
  if (!many) {
    if (!args.attachmentId) throw new Error('Give attachmentId, attachmentIds or match');
    return callEzmodoAPI('mcpDeleteAttachment', { attachmentId: args.attachmentId });
  }
  if (args.attachmentId) {
    throw new Error('Give attachmentId for one file, or attachmentIds / match for many, not both');
  }
  const body = await selection(args);
  if (args.dryRun) body.dryRun = true;
  return callEzmodoAPI('mcpBulkDeleteAttachments', body);
}

/**
 * Folders on a project's Files tab: list, create, rename, move, delete.
 */
export async function manageFileFolder(args = {}) {
  const { action, folderId, name, parentFolderId, position } = args;
  switch (action) {
  case 'list':
    return callEzmodoAPI('mcpListFileFolders', { projectId: await projectOf(args) });
  case 'create': {
    if (!name) throw new Error('name is required to create a folder');
    const body = { projectId: await projectOf(args), name };
    if (parentFolderId) body.parentFolderId = parentFolderId;
    return callEzmodoAPI('mcpCreateFileFolder', body);
  }
  case 'rename':
    requireFolder(folderId, action);
    if (!name) throw new Error('name is required to rename a folder');
    return callEzmodoAPI('mcpUpdateFileFolder', { folderId, name });
  case 'move': {
    requireFolder(folderId, action);
    if (parentFolderId === undefined && position === undefined) {
      throw new Error('move needs parentFolderId (a folder, or "" for the top level) or position');
    }
    const body = { folderId };
    // null moves the folder to the top level; absent leaves its parent alone.
    if (parentFolderId !== undefined) body.parentFolderId = parentFolderId || null;
    if (position !== undefined) body.position = position;
    return callEzmodoAPI('mcpUpdateFileFolder', body);
  }
  case 'delete':
    requireFolder(folderId, action);
    return callEzmodoAPI('mcpDeleteFileFolder', { folderId });
  default:
    throw new Error('action must be list, create, rename, move or delete');
  }
}

/**
 * File files into a folder, move them to a task or epic, or undo either
 * with restore. One request for every file, by attachmentIds or match.
 */
export async function moveAttachments(args = {}) {
  const hasFolder = args.folderId !== undefined && args.folderId !== null;
  const hasTarget = Boolean(args.to || args.targetId);
  const hasRestore = Array.isArray(args.restore);
  if ([hasFolder, hasTarget, hasRestore].filter(Boolean).length !== 1) {
    throw new Error('Give exactly one of folderId (file), to / targetType + targetId (move) or restore (undo)');
  }
  if (hasRestore) {
    if (args.attachmentIds !== undefined || args.match !== undefined) {
      throw new Error('restore takes the previous placements only, not attachmentIds or match');
    }
    return callEzmodoAPI('mcpMoveAttachments', { action: 'restore', items: args.restore });
  }
  const body = await selection(args);
  if (hasFolder) {
    return callEzmodoAPI('mcpMoveAttachments', { action: 'file', folderId: args.folderId, ...body });
  }
  const target = await moveTarget(args);
  return callEzmodoAPI('mcpMoveAttachments', { action: 'move', target, ...body });
}

// --- Private helpers ---

function requireFolder(folderId, action) {
  if (!folderId) throw new Error(`folderId is required to ${action} a folder`);
}

async function projectOf(args) {
  const projectId = args.projectId || (await localProjectFor(args.organizationId));
  if (!projectId) {
    throw new Error('projectId is required (no .ezmodo/config.json in this checkout)');
  }
  return projectId;
}

/**
 * The files a bulk call acts on: ids, or a match whose projectId defaults
 * to this checkout's project. Exactly one.
 */
async function selection(args) {
  const hasIds = Array.isArray(args.attachmentIds) && args.attachmentIds.length > 0;
  const hasMatch = Boolean(args.match) && typeof args.match === 'object';
  if (hasIds === hasMatch) {
    throw new Error('Give exactly one of attachmentIds and match');
  }
  if (hasIds) return { ids: args.attachmentIds };
  const match = { ...args.match };
  if (!match.projectId) match.projectId = await projectOf(args);
  return { match };
}

const MOVE_TARGET_TYPES = new Set(['task', 'epic']);

/**
 * The task or epic to move to: targetType + targetId as given, or the ref in
 * `to` resolved (a bare ref means this checkout's project).
 */
async function moveTarget(args) {
  if (args.targetId) {
    if (!MOVE_TARGET_TYPES.has(args.targetType)) {
      throw new Error('targetType must be task or epic');
    }
    return { entityType: args.targetType, entityId: args.targetId };
  }
  const projectId = args.projectId || (await localProjectFor(args.organizationId));
  const result = await callEzmodoAPI('mcpResolveRefs', {
    refs: [args.to], projectId, organizationId: args.organizationId,
  });
  if (result?.invalid?.length) {
    throw new Error(`"${args.to}" is not a reference. Write it as T:12 or E:3 (web/T:12 for another project).`);
  }
  const hit = result?.refs?.[0];
  if (!hit || !hit.resolved) {
    throw new Error(`"${args.to}" did not resolve${hit?.reason ? ` (${hit.reason})` : ''}.`);
  }
  if (!MOVE_TARGET_TYPES.has(hit.entityType)) {
    throw new Error(`"${args.to}" names a ${hit.entityType}; files move only to a task or an epic.`);
  }
  return { entityType: hit.entityType, entityId: hit.id };
}

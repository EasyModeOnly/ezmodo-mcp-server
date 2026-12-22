/**
 * Note Handlers (E-204)
 * Handler functions for the personal-notes MCP tools.
 *
 * manageNote dispatches create/update/delete/move/pin/promote and the
 * sharing actions (T:5029: share, unshare, list_shares);
 * manageNoteFolder dispatches list/create/rename/move/delete.
 * move and pin are conveniences over the one update route, so an agent does not
 * have to know that "move to root" is an empty folderId.
 */

import { callEzmodoAPI } from '../lib/http-client.js';

export async function listNotes(args) {
  const { sharedWithMe, ...rest } = args || {};
  // T:5029: the notes other people shared with the caller, read only.
  if (sharedWithMe) {
    return callEzmodoAPI('mcpListSharedNotes', pick(rest, ['workspaceId', 'query', 'limit', 'offset']));
  }
  return callEzmodoAPI('mcpListNotes', rest);
}

export async function getNote(args) {
  return callEzmodoAPI('mcpGetNote', { noteId: args?.noteId });
}

/**
 * Dispatch manage_note actions to the appropriate handler
 */
export async function manageNote(args) {
  const { action, ...params } = args;
  switch (action) {
  case 'create': return createNote(params);
  case 'update': return updateNote(params);
  case 'delete': return deleteNote(params);
  case 'move': return moveNote(params);
  case 'move_to_workspace': return moveNoteToWorkspace(params);
  case 'pin': return pinNote(params);
  case 'promote': return promoteNote(params);
  case 'share': return shareNote(params);
  case 'unshare': return unshareNote(params);
  case 'list_shares': return listNoteShares(params);
  default: throw new Error(`Unknown action: ${action}`);
  }
}

/**
 * Dispatch manage_note_folder actions to the appropriate handler
 */
export async function manageNoteFolder(args) {
  const { action, ...params } = args;
  switch (action) {
  case 'list': return callEzmodoAPI('mcpListNoteFolders', pick(params, ['workspaceId']));
  case 'create': return createNoteFolder(params);
  case 'rename': return renameNoteFolder(params);
  case 'move': return moveNoteFolder(params);
  case 'delete': return deleteNoteFolder(params);
  default: throw new Error(`Unknown action: ${action}`);
  }
}

// --- Private helpers ---

/** "root" and "" both mean "no folder"; anything else is a folder id. */
function isRoot(folderId) {
  return folderId === undefined || folderId === null || folderId === '' || folderId === 'root';
}

/** Copy only the keys that were actually supplied, so the API sees no stray nulls. */
function pick(source, keys) {
  const out = {};
  for (const key of keys) {
    if (source[key] !== undefined) out[key] = source[key];
  }
  return out;
}

function requireField(params, field, action) {
  if (params[field] === undefined || params[field] === null || params[field] === '') {
    throw new Error(`${field} is required for ${action}`);
  }
}

async function createNote(params) {
  requireField(params, 'title', 'create');
  const body = pick(params, ['title', 'content', 'workspaceId']);
  if (!isRoot(params.folderId)) body.folderId = params.folderId;
  return callEzmodoAPI('mcpCreateNote', body);
}

async function updateNote(params) {
  requireField(params, 'noteId', 'update');
  const fields = pick(params, ['title', 'content', 'append', 'isPinned']);
  if (params.folderId !== undefined) {
    fields.folderId = isRoot(params.folderId) ? '' : params.folderId;
  }
  if (Object.keys(fields).length === 0) {
    throw new Error(
      'No updates provided. Specify at least one of: title, content, append, folderId, isPinned.'
    );
  }
  return callEzmodoAPI('mcpUpdateNote', { noteId: params.noteId, ...fields });
}

async function deleteNote(params) {
  requireField(params, 'noteId', 'delete');
  await callEzmodoAPI('mcpDeleteNote', { noteId: params.noteId });
  return { deleted: true, noteId: params.noteId };
}

async function moveNote(params) {
  requireField(params, 'noteId', 'move');
  if (params.folderId === undefined) {
    throw new Error('folderId is required for move (use "root" to move out of any folder)');
  }
  return callEzmodoAPI('mcpUpdateNote', {
    noteId: params.noteId,
    folderId: isRoot(params.folderId) ? '' : params.folderId,
  });
}

// E:384: to the person's own desk in another workspace, outside any folder.
async function moveNoteToWorkspace(params) {
  requireField(params, 'noteId', 'move_to_workspace');
  requireField(params, 'workspaceId', 'move_to_workspace');
  return callEzmodoAPI('mcpMoveNote', { noteId: params.noteId, workspaceId: params.workspaceId });
}

async function pinNote(params) {
  requireField(params, 'noteId', 'pin');
  return callEzmodoAPI('mcpUpdateNote', {
    noteId: params.noteId,
    isPinned: params.isPinned !== false,
  });
}

async function promoteNote(params) {
  requireField(params, 'noteId', 'promote');
  requireField(params, 'kind', 'promote');
  requireField(params, 'organizationId', 'promote');
  requireField(params, 'projectId', 'promote');
  return callEzmodoAPI('mcpPromoteNote', {
    noteId: params.noteId,
    ...pick(params, [
      'kind', 'organizationId', 'projectId', 'title', 'description', 'priority', 'epicId',
      'featureId',
    ]),
  });
}

// T:5029: read only, with active members or teams of the note's workspace.
async function shareNote(params) {
  requireField(params, 'noteId', 'share');
  const userIds = Array.isArray(params.userIds) ? params.userIds : [];
  const teamIds = Array.isArray(params.teamIds) ? params.teamIds : [];
  if (userIds.length === 0 && teamIds.length === 0) {
    throw new Error('userIds or teamIds is required for share');
  }
  return callEzmodoAPI('mcpShareNote', { noteId: params.noteId, userIds, teamIds });
}

async function unshareNote(params) {
  requireField(params, 'noteId', 'unshare');
  requireField(params, 'shareId', 'unshare');
  return callEzmodoAPI('mcpUnshareNote', { noteId: params.noteId, shareId: params.shareId });
}

async function listNoteShares(params) {
  requireField(params, 'noteId', 'list_shares');
  return callEzmodoAPI('mcpListNoteShares', { noteId: params.noteId });
}

async function createNoteFolder(params) {
  requireField(params, 'name', 'create');
  const body = { name: params.name, ...pick(params, ['workspaceId']) };
  if (!isRoot(params.parentId)) body.parentId = params.parentId;
  return callEzmodoAPI('mcpCreateNoteFolder', body);
}

async function renameNoteFolder(params) {
  requireField(params, 'folderId', 'rename');
  requireField(params, 'name', 'rename');
  return callEzmodoAPI('mcpUpdateNoteFolder', { folderId: params.folderId, name: params.name });
}

async function moveNoteFolder(params) {
  requireField(params, 'folderId', 'move');
  if (params.parentId === undefined) {
    throw new Error('parentId is required for move (use "root" to move to the top level)');
  }
  return callEzmodoAPI('mcpUpdateNoteFolder', {
    folderId: params.folderId,
    parentId: isRoot(params.parentId) ? null : params.parentId,
  });
}

async function deleteNoteFolder(params) {
  requireField(params, 'folderId', 'delete');
  await callEzmodoAPI('mcpDeleteNoteFolder', { folderId: params.folderId });
  return { deleted: true, folderId: params.folderId };
}

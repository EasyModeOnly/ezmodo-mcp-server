import { jest } from '@jest/globals';

// The Files tab over MCP (E:382 T:4935): manage_file_folder, move_attachments,
// list_attachments summary and bulk delete_attachment.

const mockCallEzmodoAPI = jest.fn();
jest.unstable_mockModule('../lib/http-client.js', () => ({
  callEzmodoAPI: mockCallEzmodoAPI,
}));
const mockLocalProject = jest.fn();
jest.unstable_mockModule('../lib/local-project.js', () => ({
  localProjectFor: mockLocalProject,
}));

const {
  listAttachments,
  deleteAttachment,
  manageFileFolder,
  moveAttachments,
} = await import('../handlers/attachments.js');

beforeEach(() => {
  mockCallEzmodoAPI.mockReset().mockResolvedValue({ ok: true });
  mockLocalProject.mockReset().mockResolvedValue('local-proj');
});

describe('list_attachments', () => {
  it('lists files as before without summary, dropping summary-only params', async () => {
    await listAttachments({ projectId: 'p1', folderId: 'f1', epicSearch: 'x', epicLimit: 5 });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListAttachments', { projectId: 'p1', folderId: 'f1' });
  });

  it('summary:true reads the counts for the checkout project', async () => {
    await listAttachments({ summary: true, epicSearch: 'auth', epicLimit: 10 });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpAttachmentSummary', {
      projectId: 'local-proj', epicSearch: 'auth', epicLimit: 10,
    });
  });

  it('summary with epicId asks for the epic\'s groups', async () => {
    await listAttachments({ summary: true, projectId: 'p1', epicId: 'e1', limit: 20, offset: 0 });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpAttachmentSummary', {
      projectId: 'p1', epicId: 'e1', limit: 20, offset: 0,
    });
  });

  it('summary without a project anywhere says so', async () => {
    mockLocalProject.mockResolvedValue(undefined);
    await expect(listAttachments({ summary: true })).rejects.toThrow('projectId is required');
    expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
  });
});

describe('manage_file_folder', () => {
  it('lists the checkout project\'s folders by default', async () => {
    await manageFileFolder({ action: 'list' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListFileFolders', { projectId: 'local-proj' });
  });

  it('creates a folder, inside a parent when given', async () => {
    await manageFileFolder({ action: 'create', projectId: 'p1', name: 'Specs', parentFolderId: 'f0' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpCreateFileFolder', {
      projectId: 'p1', name: 'Specs', parentFolderId: 'f0',
    });
  });

  it('renames', async () => {
    await manageFileFolder({ action: 'rename', folderId: 'f1', name: 'New' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpUpdateFileFolder', { folderId: 'f1', name: 'New' });
  });

  it('moves to the top level with parentFolderId ""', async () => {
    await manageFileFolder({ action: 'move', folderId: 'f1', parentFolderId: '' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpUpdateFileFolder', { folderId: 'f1', parentFolderId: null });
  });

  it('moves into another folder and reorders', async () => {
    await manageFileFolder({ action: 'move', folderId: 'f1', parentFolderId: 'f2', position: 3 });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpUpdateFileFolder', {
      folderId: 'f1', parentFolderId: 'f2', position: 3,
    });
  });

  it('refuses a move with nowhere to go', async () => {
    await expect(manageFileFolder({ action: 'move', folderId: 'f1' })).rejects.toThrow('parentFolderId');
  });

  it('deletes by folderId', async () => {
    await manageFileFolder({ action: 'delete', folderId: 'f1' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpDeleteFileFolder', { folderId: 'f1' });
  });

  it('requires a folderId and a known action', async () => {
    await expect(manageFileFolder({ action: 'delete' })).rejects.toThrow('folderId is required');
    await expect(manageFileFolder({ action: 'shred' })).rejects.toThrow('action must be');
  });
});

describe('move_attachments', () => {
  it('files ids into a folder in one request', async () => {
    await moveAttachments({ attachmentIds: ['a1', 'a2'], folderId: 'f1' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpMoveAttachments', {
      action: 'file', folderId: 'f1', ids: ['a1', 'a2'],
    });
  });

  it('unfiles with folderId ""', async () => {
    await moveAttachments({ attachmentIds: ['a1'], folderId: '' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpMoveAttachments', {
      action: 'file', folderId: '', ids: ['a1'],
    });
  });

  it('moves a match to a task ref, defaulting the match project', async () => {
    mockCallEzmodoAPI.mockImplementation(async (endpoint) => (endpoint === 'mcpResolveRefs'
      ? { refs: [{ resolved: true, entityType: 'task', id: 'task-12' }] }
      : { ok: true }));
    await moveAttachments({ match: { q: 'spec' }, to: 'T:12' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpResolveRefs', expect.objectContaining({
      refs: ['T:12'], projectId: 'local-proj',
    }));
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpMoveAttachments', {
      action: 'move',
      target: { entityType: 'task', entityId: 'task-12' },
      match: { q: 'spec', projectId: 'local-proj' },
    });
  });

  it('refuses a ref that is not a task or epic', async () => {
    mockCallEzmodoAPI.mockResolvedValueOnce({ refs: [{ resolved: true, entityType: 'goal', id: 'g1' }] });
    await expect(moveAttachments({ attachmentIds: ['a1'], to: 'G:1' })).rejects.toThrow('only to a task or an epic');
  });

  it('takes targetType + targetId without resolving', async () => {
    await moveAttachments({ attachmentIds: ['a1'], targetType: 'epic', targetId: 'e1' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledTimes(1);
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpMoveAttachments', {
      action: 'move', target: { entityType: 'epic', entityId: 'e1' }, ids: ['a1'],
    });
  });

  it('restores the previous placements', async () => {
    const previous = [{ id: 'a1', folderId: null, entityType: 'task', entityId: 't1' }];
    await moveAttachments({ restore: previous });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpMoveAttachments', { action: 'restore', items: previous });
  });

  it('needs exactly one destination and one selection', async () => {
    await expect(moveAttachments({ attachmentIds: ['a1'] })).rejects.toThrow('exactly one of folderId');
    await expect(moveAttachments({ attachmentIds: ['a1'], folderId: 'f1', to: 'T:1' })).rejects.toThrow('exactly one of folderId');
    await expect(moveAttachments({ folderId: 'f1' })).rejects.toThrow('exactly one of attachmentIds and match');
    await expect(moveAttachments({ attachmentIds: ['a1'], match: {}, folderId: 'f1' })).rejects.toThrow('exactly one of attachmentIds and match');
    expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
  });
});

describe('delete_attachment', () => {
  it('deletes one file as before', async () => {
    await deleteAttachment({ attachmentId: 'a1' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpDeleteAttachment', { attachmentId: 'a1' });
  });

  it('dry-runs a bulk delete by match', async () => {
    await deleteAttachment({ match: { projectId: 'p1', category: 'images' }, dryRun: true });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpBulkDeleteAttachments', {
      match: { projectId: 'p1', category: 'images' }, dryRun: true,
    });
  });

  it('deletes many by ids', async () => {
    await deleteAttachment({ attachmentIds: ['a1', 'a2'] });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpBulkDeleteAttachments', { ids: ['a1', 'a2'] });
  });

  it('refuses one and many together, or nothing at all', async () => {
    await expect(deleteAttachment({ attachmentId: 'a1', attachmentIds: ['a2'] })).rejects.toThrow('not both');
    await expect(deleteAttachment({})).rejects.toThrow('Give attachmentId');
  });
});

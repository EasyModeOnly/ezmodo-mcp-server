import { jest } from '@jest/globals';

const mockCallEzmodoAPI = jest.fn();
jest.unstable_mockModule('../lib/http-client.js', () => ({
  callEzmodoAPI: mockCallEzmodoAPI,
}));

const { listNotes, manageNote } = await import('../handlers/notes.js');
const { NOTE_TOOLS } = await import('../tools/notes.js');
const { ENDPOINT_MAP } = await import('../config/endpoint-map.js');

// T:5029: share a note, read only, with people or teams of its workspace.
describe('note sharing', () => {
  afterEach(() => jest.clearAllMocks());

  it('shares with people and teams', async () => {
    mockCallEzmodoAPI.mockResolvedValueOnce({ shares: [] });
    await manageNote({ action: 'share', noteId: 'n1', userIds: ['u1'], teamIds: ['t1'], title: 'ignored' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpShareNote', { noteId: 'n1', userIds: ['u1'], teamIds: ['t1'] });
    expect(ENDPOINT_MAP.mcpShareNote).toEqual({ route: 'mcp/v1/notes/{noteId}/shares', method: 'POST' });
  });

  it('refuses a share with nobody, or without a note', async () => {
    await expect(manageNote({ action: 'share', noteId: 'n1' })).rejects.toThrow(/userIds or teamIds/);
    await expect(manageNote({ action: 'share', userIds: ['u1'] })).rejects.toThrow(/noteId/);
    expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
  });

  it('unshares one share and lists them', async () => {
    mockCallEzmodoAPI.mockResolvedValue({ shares: [] });
    await manageNote({ action: 'unshare', noteId: 'n1', shareId: 's1' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpUnshareNote', { noteId: 'n1', shareId: 's1' });
    expect(ENDPOINT_MAP.mcpUnshareNote.method).toBe('DELETE');
    await manageNote({ action: 'list_shares', noteId: 'n1' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListNoteShares', { noteId: 'n1' });
    await expect(manageNote({ action: 'unshare', noteId: 'n1' })).rejects.toThrow(/shareId/);
  });

  it('lists the notes shared with me instead of my own', async () => {
    mockCallEzmodoAPI.mockResolvedValue({ notes: [] });
    await listNotes({ sharedWithMe: true, workspaceId: 'w1', folderId: 'ignored', limit: 5 });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListSharedNotes', { workspaceId: 'w1', limit: 5 });
    await listNotes({ sharedWithMe: false, query: 'x' });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpListNotes', { query: 'x' });
  });

  it('tells the agent a shared note is read only', () => {
    const manage = NOTE_TOOLS.find((t) => t.name === 'manage_note');
    expect(manage.inputSchema.properties.action.enum).toEqual(expect.arrayContaining(['share', 'unshare', 'list_shares']));
    expect(manage.description).toMatch(/READ it \(never edit\)/);
    const get = NOTE_TOOLS.find((t) => t.name === 'get_note');
    expect(get.description).toMatch(/access is "view"/);
  });
});

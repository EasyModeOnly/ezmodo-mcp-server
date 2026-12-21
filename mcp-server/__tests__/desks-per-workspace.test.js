import { jest } from '@jest/globals';

// E:384: todos and notes per workspace. Each tool takes an optional
// workspaceId; without one the personal workspace is used, as before.

const mockCallEzmodoAPI = jest.fn();
jest.unstable_mockModule('../lib/http-client.js', () => ({
  callEzmodoAPI: mockCallEzmodoAPI,
}));

const { manageTodo, listTodos } = await import('../handlers/todos.js');
const { manageNote, manageNoteFolder, listNotes } = await import('../handlers/notes.js');
const { TODO_TOOLS } = await import('../tools/todos.js');
const { NOTE_TOOLS } = await import('../tools/notes.js');
const { ENDPOINT_MAP } = await import('../config/endpoint-map.js');

afterEach(() => jest.clearAllMocks());

describe('todos per workspace', () => {
  it('creates a todo on the desk of the named workspace', async () => {
    mockCallEzmodoAPI.mockResolvedValueOnce({ todoId: 't1' });
    await manageTodo({ action: 'create', title: 'Ward round', workspaceId: 'w1' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpCreateTodo', { title: 'Ward round', workspaceId: 'w1' });
  });

  it('lists one workspace or all of them', async () => {
    mockCallEzmodoAPI.mockResolvedValue({ todos: [] });
    await listTodos({ workspaceId: 'all', limit: 10, offset: 20 });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListTodos', { workspaceId: 'all', limit: 10, offset: 20 });
  });

  it('moves a todo to the desk in another workspace', async () => {
    mockCallEzmodoAPI.mockResolvedValueOnce({});
    await manageTodo({ action: 'move_to_workspace', todoId: 't1', workspaceId: 'w2', title: 'ignored' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpMoveTodo', { todoId: 't1', workspaceId: 'w2' });
  });

  it('refuses move_to_workspace without a todo or a workspace', async () => {
    await expect(manageTodo({ action: 'move_to_workspace', todoId: 't1' })).rejects.toThrow(/workspaceId/);
    await expect(manageTodo({ action: 'move_to_workspace', workspaceId: 'w' })).rejects.toThrow(/todoId/);
    expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
  });

  it('keeps move_to_project a move to a project', async () => {
    mockCallEzmodoAPI.mockResolvedValueOnce({});
    await manageTodo({ action: 'move_to_project', todoId: 't1', projectId: 'p1', workspaceId: 'w2' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpMoveTodo', { todoId: 't1', projectId: 'p1' });
  });

  it('describes the workspace parameter', () => {
    const manage = TODO_TOOLS.find((t) => t.name === 'manage_todo');
    expect(manage.inputSchema.properties.action.enum).toContain('move_to_workspace');
    expect(manage.inputSchema.properties.workspaceId.description).toMatch(/personal workspace/);
    const list = TODO_TOOLS.find((t) => t.name === 'list_todos');
    expect(list.inputSchema.properties.workspaceId.description).toMatch(/"all"/);
  });
});

describe('notes per workspace', () => {
  it('creates a note on the desk of the named workspace', async () => {
    mockCallEzmodoAPI.mockResolvedValueOnce({ id: 'n1' });
    await manageNote({ action: 'create', title: 'Handover', workspaceId: 'w1' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpCreateNote', { title: 'Handover', workspaceId: 'w1' });
  });

  it('moves a note to the desk in another workspace', async () => {
    mockCallEzmodoAPI.mockResolvedValueOnce({});
    await manageNote({ action: 'move_to_workspace', noteId: 'n1', workspaceId: 'w2' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpMoveNote', { noteId: 'n1', workspaceId: 'w2' });
    expect(ENDPOINT_MAP.mcpMoveNote).toEqual({ route: 'mcp/v1/notes/{noteId}/move', method: 'POST' });
  });

  it('refuses move_to_workspace without a workspace', async () => {
    await expect(manageNote({ action: 'move_to_workspace', noteId: 'n1' })).rejects.toThrow(/workspaceId/);
  });

  it('lists all workspaces and folders of one', async () => {
    mockCallEzmodoAPI.mockResolvedValue({});
    await listNotes({ workspaceId: 'all', offset: 50 });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListNotes', { workspaceId: 'all', offset: 50 });
    await manageNoteFolder({ action: 'list', workspaceId: 'w1' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListNoteFolders', { workspaceId: 'w1' });
    await manageNoteFolder({ action: 'list' });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpListNoteFolders', {});
    await manageNoteFolder({ action: 'create', name: 'Ward 3', workspaceId: 'w1' });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpCreateNoteFolder', { name: 'Ward 3', workspaceId: 'w1' });
  });

  it('describes notes as private, per workspace', () => {
    const manage = NOTE_TOOLS.find((t) => t.name === 'manage_note');
    expect(manage.description).toMatch(/PRIVATE/);
    expect(manage.inputSchema.properties.action.enum).toContain('move_to_workspace');
  });
});

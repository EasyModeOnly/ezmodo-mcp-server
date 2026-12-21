import { jest } from '@jest/globals';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

// E-333 #3831: a new session leads with what people answered on the questions
// this key asked while no agent was there.
const mockCallEzmodoAPI = jest.fn();
jest.unstable_mockModule('../lib/http-client.js', () => ({
  callEzmodoAPI: mockCallEzmodoAPI,
}));
jest.unstable_mockModule('../lib/logger.js', () => ({
  getLogger: () => ({ info() {}, warn() {}, debug() {}, error() {} }),
}));
// The checkout's project (T:4896); undefined = no checkout (remote connector).
const mockLocalProjectFor = jest.fn(async () => undefined);
jest.unstable_mockModule('../lib/local-project.js', () => ({
  localProjectFor: mockLocalProjectFor,
}));

const { listQuestions, answeredWhileAway, fetchRoutableTeams, manageQuestion } = await import('../handlers/questions.js');
const { getCurrentProjectContext } = await import('../handlers/git-context.js');

afterEach(() => {
  jest.clearAllMocks();
});

describe('answered while you were away', () => {
  it('list_questions sends unseen only when asked', async () => {
    mockCallEzmodoAPI.mockResolvedValue({ items: [] });
    await listQuestions({ organizationId: 'o1', unseen: true });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListQuestions', { organizationId: 'o1', unseen: 'true' });
    await listQuestions({ organizationId: 'o1' });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpListQuestions', { organizationId: 'o1' });
  });

  it('answeredWhileAway returns the unseen rows and never throws', async () => {
    mockCallEzmodoAPI.mockResolvedValueOnce({ items: [{ id: 'q1' }] });
    await expect(answeredWhileAway('o1')).resolves.toEqual([{ id: 'q1' }]);
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListQuestions', { organizationId: 'o1', unseen: 'true', limit: 20 });

    mockCallEzmodoAPI.mockRejectedValueOnce(new Error('503'));
    await expect(answeredWhileAway('o1')).resolves.toEqual([]);
    await expect(answeredWhileAway(undefined)).resolves.toEqual([]);
  });

  it('answeredWhileAway reads only the project it is given (T:4896)', async () => {
    mockCallEzmodoAPI.mockResolvedValueOnce({ items: [] });
    await answeredWhileAway('o1', 'p1');
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListQuestions', {
      organizationId: 'o1', projectId: 'p1', unseen: 'true', limit: 20,
    });
  });

  it('list_questions defaults an organization-wide read to the checkout\'s project (T:4896)', async () => {
    mockCallEzmodoAPI.mockResolvedValue({ items: [] });
    mockLocalProjectFor.mockResolvedValue('p-local');
    try {
      await listQuestions({ organizationId: 'o1', unseen: true });
      expect(mockLocalProjectFor).toHaveBeenCalledWith('o1');
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpListQuestions', {
        organizationId: 'o1', projectId: 'p-local', unseen: 'true',
      });

      // A project the agent names wins over the checkout's.
      await listQuestions({ organizationId: 'o1', projectId: 'p-named' });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpListQuestions', { organizationId: 'o1', projectId: 'p-named' });

      // A task names its own project: none is sent with it.
      await listQuestions({ taskId: 't1', projectId: 'p-named' });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpListQuestions', { taskId: 't1' });
    } finally {
      mockLocalProjectFor.mockReset();
      mockLocalProjectFor.mockResolvedValue(undefined);
    }
  });

  it('list_questions over the remote connector passes projectId only when given (T:4896)', async () => {
    mockCallEzmodoAPI.mockResolvedValue({ items: [] });
    await listQuestions({ organizationId: 'o1' });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpListQuestions', { organizationId: 'o1' });
    await listQuestions({ organizationId: 'o1', projectId: 'p2' });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpListQuestions', { organizationId: 'o1', projectId: 'p2' });
  });

  it('get_current_project_context reads only the checkout\'s project answers (T:4896)', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ezmodo-away-proj-'));
    await fs.mkdir(path.join(dir, '.ezmodo'));
    await fs.writeFile(path.join(dir, '.ezmodo', 'config.json'), JSON.stringify({
      projectId: 'p1', projectName: 'P', organizationId: 'o1', orgSlug: 'emo',
      lastUpdatedAt: new Date().toISOString(), tags: [],
    }));
    try {
      mockCallEzmodoAPI.mockResolvedValue({ items: [] });
      await getCurrentProjectContext({ workingDirectory: dir });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListQuestions', {
        organizationId: 'o1', projectId: 'p1', unseen: 'true', limit: 20,
      });
    } finally {
      mockCallEzmodoAPI.mockReset();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('get_current_project_context leads with them, and omits the key when there are none', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ezmodo-away-'));
    await fs.mkdir(path.join(dir, '.ezmodo'));
    await fs.writeFile(path.join(dir, '.ezmodo', 'config.json'), JSON.stringify({
      projectId: 'p1', projectName: 'P', organizationId: 'o1', orgSlug: 'emo',
      lastUpdatedAt: new Date().toISOString(), tags: [],
    }));
    try {
      mockCallEzmodoAPI.mockResolvedValueOnce({ items: [{ id: 'q1', status: 'answered' }] });
      const withAway = await getCurrentProjectContext({ workingDirectory: dir });
      expect(Object.keys(withAway)[0]).toBe('answeredWhileAway');
      expect(withAway.answeredWhileAway).toEqual([{ id: 'q1', status: 'answered' }]);
      expect(withAway.projectId).toBe('p1');

      mockCallEzmodoAPI.mockResolvedValueOnce({ items: [] });
      const none = await getCurrentProjectContext({ workingDirectory: dir });
      expect(none).not.toHaveProperty('answeredWhileAway');
      expect(none.projectId).toBe('p1');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('get_current_project_context lists the teams an agent can route to (E-381 T:4864)', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ezmodo-teams-'));
    await fs.mkdir(path.join(dir, '.ezmodo'));
    await fs.writeFile(path.join(dir, '.ezmodo', 'config.json'), JSON.stringify({
      projectId: 'p1', projectName: 'P', organizationId: 'o1', orgSlug: 'emo',
      lastUpdatedAt: new Date().toISOString(), tags: [],
    }));
    mockCallEzmodoAPI.mockImplementation(async (endpoint) => {
      if (endpoint === 'mcpListRoutableTeams') {
        return { data: { teams: [
          { id: 't1', name: 'Security', defaultOwnerId: 'u1', acceptsAgentQuestions: true, memberIds: ['u1'],
            topics: [{ tagId: 'g1', name: 'HIPAA', description: 'Patient data' }] },
          { id: 't2', name: 'Legal', acceptsAgentQuestions: false, topics: [] },
        ] } };
      }
      return { items: [] };
    });
    try {
      const ctx = await getCurrentProjectContext({ workingDirectory: dir });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListRoutableTeams', { organizationId: 'o1', projectId: 'p1' });
      expect(ctx.routableTeams).toEqual([
        { id: 't1', name: 'Security', topics: [{ name: 'HIPAA', description: 'Patient data' }], hasDefaultOwner: true },
      ]);
    } finally {
      mockCallEzmodoAPI.mockReset();
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('fetchRoutableTeams never fails session start', async () => {
    mockCallEzmodoAPI.mockRejectedValueOnce(new Error('503'));
    await expect(fetchRoutableTeams('o1')).resolves.toEqual([]);
    await expect(fetchRoutableTeams(undefined)).resolves.toEqual([]);
  });

  it('fetchRoutableTeams leaves out teams that cannot see the project (T:4995)', async () => {
    mockCallEzmodoAPI.mockReset();
    mockCallEzmodoAPI.mockResolvedValueOnce({ data: { teams: [
      { id: 't1', name: 'Security', topics: [] },
      { id: 't2', name: 'Ops', topics: [], unavailableReason: 'cannot_see_project', unavailableMessage: "Can't see the Pipelines project" },
    ] } });
    await expect(fetchRoutableTeams('o1', 'p1')).resolves.toEqual([
      { id: 't1', name: 'Security', topics: [], hasDefaultOwner: false },
    ]);
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListRoutableTeams', { organizationId: 'o1', projectId: 'p1' });
  });

  it('fetchRoutableTeams falls back to the plain list when the project lookup fails', async () => {
    mockCallEzmodoAPI.mockReset();
    mockCallEzmodoAPI
      .mockRejectedValueOnce(new Error('404'))
      .mockResolvedValueOnce({ teams: [{ id: 't1', name: 'Security', topics: [] }] });
    await expect(fetchRoutableTeams('o1', 'p9')).resolves.toHaveLength(1);
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpListRoutableTeams', { organizationId: 'o1' });
  });

  it('manage_question asks a team by topic and routes one (E-381 T:4864)', async () => {
    mockCallEzmodoAPI.mockResolvedValue({ question: { id: 'q1' } });
    await manageQuestion({ action: 'create', taskId: 'task1', kind: 'question', title: 'PHI?', topic: 'HIPAA', routeReason: 'patient field' });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpCreateQuestion', expect.objectContaining({
      taskId: 'task1', topic: 'HIPAA', routeReason: 'patient field',
    }));
    await manageQuestion({ action: 'route', questionId: 'q1', teamId: 't1', routeReason: 'wrong team', note: 'hi' });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpRouteQuestion', {
      questionId: 'q1', teamId: 't1', reason: 'wrong team', note: 'hi',
    });
    await expect(manageQuestion({ action: 'route', questionId: 'q1' })).rejects.toThrow('teamId or topic');
  });
});

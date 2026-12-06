import { jest } from '@jest/globals';

// E:363 T:4203: an agent confirms or contradicts a fact, and its session counts
// once. The stdio server's session id travels with the signal; over HTTP there
// is none and the API counts the user instead.
const mockCallEzmodoAPI = jest.fn();
jest.unstable_mockModule('../lib/http-client.js', () => ({
  callEzmodoAPI: mockCallEzmodoAPI,
}));
jest.unstable_mockModule('../lib/local-cache.js', () => ({
  invalidateCacheSection: jest.fn(async () => {}),
}));
// A fact write refreshes the SessionStart knowledge index (T:4204); here that
// would write into this checkout's real git dir.
const mockScheduleRefresh = jest.fn();
jest.unstable_mockModule('../lib/knowledge-index.js', () => ({
  scheduleKnowledgeIndexRefresh: mockScheduleRefresh,
}));
jest.unstable_mockModule('../lib/logger.js', () => ({
  getLogger: () => ({ info() {}, warn() {}, debug() {}, error() {} }),
}));

const { manageFact, listFacts } = await import('../handlers/facts.js');
const { startAgentSession, resetAgentSessionForTests } = await import('../lib/agent-session.js');
const { ENDPOINT_MAP } = await import('../config/endpoint-map.js');
const { FACT_TOOLS: TOOLS } = await import('../tools/facts.js');

afterEach(() => {
  jest.clearAllMocks();
  resetAgentSessionForTests();
});

describe('manage_fact confirm and contradict', () => {
  it('sends the stdio session id with a confirmation', async () => {
    const sessionId = startAgentSession();
    mockCallEzmodoAPI.mockResolvedValue({ fact: { trust: 'unverified' } });
    await manageFact({ action: 'confirm', projectId: 'p1', factId: 'f1' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpSignalFact', {
      projectId: 'p1', factId: 'f1', kind: 'confirm', note: undefined, sessionId,
    });
    // T:4204: the next session's knowledge index is rewritten at once.
    expect(mockScheduleRefresh).toHaveBeenCalledWith({ projectId: 'p1', force: true });
  });

  it('sends no session id over HTTP, where there is none', async () => {
    mockCallEzmodoAPI.mockResolvedValue({});
    await manageFact({ action: 'contradict', projectId: 'p1', factId: 'f1', note: 'tsc is on PATH now' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpSignalFact', {
      projectId: 'p1', factId: 'f1', kind: 'contradict', note: 'tsc is on PATH now',
    });
  });

  it('refuses a contradiction without a note, or a signal without ids, before calling the API', async () => {
    await expect(manageFact({ action: 'contradict', projectId: 'p1', factId: 'f1' })).rejects.toThrow(/note/);
    await expect(manageFact({ action: 'confirm', projectId: 'p1' })).rejects.toThrow(/factId/);
    expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
  });

  it('passes excludeStale through on list_facts', async () => {
    mockCallEzmodoAPI.mockResolvedValue({ facts: [] });
    await listFacts({ projectId: 'p1', excludeStale: true });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListFacts', { projectId: 'p1', factId: undefined, excludeStale: true });
  });

  it('is mapped and documented on the tools', () => {
    expect(ENDPOINT_MAP.mcpSignalFact).toEqual({ route: 'mcp/v1/facts/signal', method: 'POST' });
    const manage = TOOLS.find((t) => t.name === 'manage_fact');
    expect(manage.inputSchema.properties.action.enum).toEqual(
      expect.arrayContaining(['create', 'update', 'delete', 'confirm', 'contradict']),
    );
    expect(manage.inputSchema.properties.staleAfter.type).toBe('string');
    expect(manage.description).toMatch(/machine_confirmed/);
    const list = TOOLS.find((t) => t.name === 'list_facts');
    expect(list.inputSchema.properties.excludeStale.type).toBe('boolean');
    expect(list.description).toMatch(/human_reviewed/);
  });
});

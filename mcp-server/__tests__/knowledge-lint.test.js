import { jest } from '@jest/globals';

const mockCallEzmodoAPI = jest.fn();
jest.unstable_mockModule('../lib/http-client.js', () => ({
  callEzmodoAPI: mockCallEzmodoAPI,
}));
const mockLocalProjectFor = jest.fn();
jest.unstable_mockModule('../lib/local-project.js', () => ({
  localProjectFor: mockLocalProjectFor,
}));

const { lintKnowledge } = await import('../handlers/knowledge-lint.js');
const { KNOWLEDGE_LINT_TOOLS, KNOWLEDGE_LINT_KINDS } = await import('../tools/knowledge-lint.js');
const { ENDPOINT_MAP } = await import('../config/endpoint-map.js');

describe('lint_knowledge (T:4206)', () => {
  afterEach(() => jest.clearAllMocks());

  it('sends projectId, kinds as a comma list, and limit', async () => {
    mockCallEzmodoAPI.mockResolvedValue({ success: true });
    await lintKnowledge({ projectId: 'p1', kinds: ['stale_fact', 'unlinked_document'], limit: 10 });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpLintKnowledge', {
      projectId: 'p1', kinds: 'stale_fact,unlinked_document', limit: 10,
    });
  });

  it('defaults to the checkout project', async () => {
    mockLocalProjectFor.mockResolvedValue('local-p');
    await lintKnowledge({});
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpLintKnowledge', { projectId: 'local-p' });
  });

  it('refuses without a project', async () => {
    mockLocalProjectFor.mockResolvedValue(undefined);
    await expect(lintKnowledge({})).rejects.toThrow('projectId is required');
    expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
  });

  it('describes every kind the API reports, and how to fix it', () => {
    const [tool] = KNOWLEDGE_LINT_TOOLS;
    expect(tool.name).toBe('lint_knowledge');
    for (const kind of KNOWLEDGE_LINT_KINDS) {
      expect(tool.description).toContain(`- ${kind}:`);
    }
    expect(tool.description).toMatch(/Deterministic/);
    expect(tool.description).toContain('apply_how_it_works');
    expect(tool.description).toContain('manage_feature action "paths"');
  });

  it('maps to the MCP route', () => {
    expect(ENDPOINT_MAP.mcpLintKnowledge).toEqual({ route: 'mcp/v1/knowledge-lint', method: 'GET' });
  });
});

import { jest } from '@jest/globals';

const mockCall = jest.fn();
const mockLocal = jest.fn();
jest.unstable_mockModule('../lib/http-client.js', () => ({ callEzmodoAPI: mockCall }));
jest.unstable_mockModule('../lib/local-project.js', () => ({ localProjectFor: mockLocal }));

const { decide } = await import('../handlers/judge.js');
const { JUDGE_TOOLS } = await import('../tools/judge.js');

describe('decide', () => {
  beforeEach(() => {
    mockCall.mockReset();
    mockLocal.mockReset();
  });

  it('defaults the project to the checkout and passes the question through', async () => {
    mockLocal.mockResolvedValue('proj-1');
    mockCall.mockResolvedValue({ method: 'judge-knn/bge-base-en-v1.5', answers: [{ key: 'task_type', answer: 'unsure', reason: 'not_measured' }] });
    const out = await decide({ state: { title: 'Crash' }, questions: [{ key: 'task_type' }] });
    expect(mockCall).toHaveBeenCalledWith('mcpJudge', { projectId: 'proj-1', state: { title: 'Crash' }, questions: [{ key: 'task_type' }] });
    expect(out.answers[0].reason).toBe('not_measured');
    expect(out.method).toBe('judge-knn/bge-base-en-v1.5');
  });

  it('refuses a call it cannot answer before spending an API call', async () => {
    await expect(decide({ questions: [{ key: 'task_type' }] })).rejects.toThrow(/state/);
    await expect(decide({ state: 'x', questions: [] })).rejects.toThrow(/question/);
    await expect(decide({ state: 'x', questions: new Array(6).fill({ key: 'a' }) })).rejects.toThrow(/5/);
    mockLocal.mockResolvedValue(undefined);
    await expect(decide({ state: 'x', questions: [{ key: 'a' }] })).rejects.toThrow(/projectId/);
    expect(mockCall).not.toHaveBeenCalled();
  });

  it('tells agents when not to use it, and offers only the v1 question keys', () => {
    const tool = JUDGE_TOOLS.find((t) => t.name === 'decide');
    expect(tool.description).toMatch(/WHEN NOT TO USE IT/);
    expect(tool.inputSchema.properties.questions.items.properties.key.enum).toEqual(['task_type', 'feature_owner', 'duplicate']);
  });
});

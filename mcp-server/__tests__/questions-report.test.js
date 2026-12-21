import { jest } from '@jest/globals';

// E-381 T:4868: list_questions report:true reads the team routing report.
const mockCallEzmodoAPI = jest.fn();
jest.unstable_mockModule('../lib/http-client.js', () => ({
  callEzmodoAPI: mockCallEzmodoAPI,
}));
jest.unstable_mockModule('../lib/logger.js', () => ({
  getLogger: () => ({ info() {}, warn() {}, debug() {}, error() {} }),
}));
const mockLocalProjectFor = jest.fn(async () => 'checkout-project');
jest.unstable_mockModule('../lib/local-project.js', () => ({
  localProjectFor: mockLocalProjectFor,
}));

const { listQuestions } = await import('../handlers/questions.js');

afterEach(() => {
  jest.clearAllMocks();
});

describe('list_questions report', () => {
  it('reads the whole workspace, not the checkout project, unless a project is named', async () => {
    mockCallEzmodoAPI.mockResolvedValue({ teams: [] });
    await listQuestions({ organizationId: 'o1', report: true });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpQuestionsReport', { organizationId: 'o1' });

    await listQuestions({ organizationId: 'o1', projectId: 'p1', days: 7, report: true });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpQuestionsReport', { organizationId: 'o1', projectId: 'p1', days: 7 });
  });

  it('needs an organization', async () => {
    await expect(listQuestions({ report: true, taskId: 't1' })).rejects.toThrow('organizationId');
    expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
  });
});

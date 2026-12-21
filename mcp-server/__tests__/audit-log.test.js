import { jest } from '@jest/globals';

// get_audit_log (E-378 T:4892): the workspace audit log for owners and admins.
const mockCallEzmodoAPI = jest.fn();
const mockReadConfig = jest.fn();
jest.unstable_mockModule('../lib/http-client.js', () => ({
  callEzmodoAPI: mockCallEzmodoAPI,
}));
jest.unstable_mockModule('../lib/local-cache.js', () => ({
  readConfig: mockReadConfig,
}));

const { getAuditLog } = await import('../handlers/audit-log.js');
const { AUDIT_LOG_TOOLS } = await import('../tools/audit-log.js');
const { READ_ONLY_TOOLS } = await import('../lib/tool-annotations.js');

describe('get_audit_log', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCallEzmodoAPI.mockResolvedValue({ entries: [], hasMore: false });
    mockReadConfig.mockResolvedValue(undefined);
  });

  it('sends the filters the REST audit log takes, lists comma-joined', async () => {
    await getAuditLog({
      organizationId: 'org-1',
      actorType: 'ai',
      onBehalfOf: 'u-1',
      itemType: ['task', 'api_key'],
      action: ['key_created_revoked'],
      from: '2026-12-01T00:00:00Z',
      limit: 20,
      cursor: 'abc',
      includeTotal: true,
    });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpGetAuditLog', {
      organizationId: 'org-1',
      actorType: 'ai',
      onBehalfOf: 'u-1',
      itemType: 'task,api_key',
      action: 'key_created_revoked',
      from: '2026-12-01T00:00:00Z',
      limit: 20,
      cursor: 'abc',
      includeTotal: true,
    });
  });

  it('leaves out filters that were not given', async () => {
    await getAuditLog({ organizationId: 'org-1', itemType: [], actorId: '' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpGetAuditLog', { organizationId: 'org-1' });
  });

  it("defaults to the checkout's workspace", async () => {
    mockReadConfig.mockResolvedValue({ organizationId: 'org-local', projectId: 'p1' });
    await getAuditLog({});
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpGetAuditLog', { organizationId: 'org-local' });
  });

  it('needs a workspace when no checkout names one', async () => {
    await expect(getAuditLog({})).rejects.toThrow('organizationId is required');
    expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
  });

  it('passes the API refusal through (not an admin)', async () => {
    mockCallEzmodoAPI.mockRejectedValueOnce(Object.assign(new Error('only workspace owners and admins can read the audit log'), { status: 403 }));
    await expect(getAuditLog({ organizationId: 'org-1' })).rejects.toThrow('owners and admins');
  });

  it('is registered as a read-only tool', () => {
    expect(AUDIT_LOG_TOOLS.map((t) => t.name)).toEqual(['get_audit_log']);
    expect(READ_ONLY_TOOLS.has('get_audit_log')).toBe(true);
  });
});

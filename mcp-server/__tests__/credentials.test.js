import { jest } from '@jest/globals';

const mockGetApiKey = jest.fn();
const mockGetAccessToken = jest.fn();
const mockGetSignedInIdentity = jest.fn();
const mockReadCliCredential = jest.fn();

jest.unstable_mockModule('../lib/env.js', () => ({
  getApiKey: mockGetApiKey,
  getApiUrl: jest.fn(),
}));

jest.unstable_mockModule('../lib/oauth.js', () => ({
  getAccessToken: mockGetAccessToken,
  getSignedInIdentity: mockGetSignedInIdentity,
  beginLogin: jest.fn(),
  signOut: jest.fn(),
}));

jest.unstable_mockModule('../lib/cli-credential.js', () => ({
  readCliCredential: mockReadCliCredential,
}));

const { resolveCredential, describeCredentialSync, describeCliCredential, hostRefusal, resetCredentialCache } = await import(
  '../lib/credentials.js'
);
const { withRequestContext } = await import('../lib/request-context.js');

const OURS = 'https://ezmodo.com/api/mcp/v1/tasks';

beforeEach(() => {
  jest.clearAllMocks();
  resetCredentialCache();
  mockGetApiKey.mockReturnValue(undefined);
  mockGetAccessToken.mockResolvedValue(null);
  mockGetSignedInIdentity.mockReturnValue(null);
  mockReadCliCredential.mockReturnValue(null);
});

describe('resolveCredential precedence', () => {
  it('prefers the request context over everything — the HTTP surface', async () => {
    mockGetApiKey.mockReturnValue('env_key');
    mockGetAccessToken.mockResolvedValue('oauth_token');
    mockReadCliCredential.mockReturnValue({ key: 'cli_key', source: 'cli' });

    const result = await withRequestContext({ apiKey: 'request_key' }, () => resolveCredential(OURS));

    expect(result).toEqual({ token: 'request_key', source: 'request', stored: false });
  });

  it('prefers an explicit EZMODO_API_KEY over an OAuth token', async () => {
    mockGetApiKey.mockReturnValue('env_key');
    mockGetAccessToken.mockResolvedValue('oauth_token');

    expect(await resolveCredential(OURS)).toEqual({ token: 'env_key', source: 'EZMODO_API_KEY', stored: false });
  });

  it('prefers its OWN OAuth token over the CLI credential', async () => {
    // Both are implicit, so neither wins on explicitness. The OAuth token is
    // preferred because it was granted to THIS connector on a consent screen,
    // rather than borrowed from another program.
    mockGetAccessToken.mockResolvedValue('oauth_token');
    mockGetSignedInIdentity.mockReturnValue({ email: 'someone@example.com' });
    mockReadCliCredential.mockReturnValue({ key: 'cli_key', source: 'cli' });

    expect(await resolveCredential(OURS)).toEqual({
      token: 'oauth_token',
      source: 'OAuth (someone@example.com)',
      stored: true,
    });
  });

  it('falls back to the CLI credential when nothing else is set', async () => {
    mockReadCliCredential.mockReturnValue({ key: 'cli_key', source: 'ezmodo CLI' });

    expect(await resolveCredential(OURS)).toEqual({ token: 'cli_key', source: 'ezmodo CLI', stored: true });
  });

  it('returns null rather than throwing when there is nothing to use', async () => {
    // Null is the contract: every caller is on a tool-call path, and "sign in
    // first" is actionable where an exception is not.
    expect(await resolveCredential(OURS)).toBeNull();
  });
});

describe('CLI credential lookup', () => {
  it('is read at most once — on macOS it shells out to the Keychain', async () => {
    mockReadCliCredential.mockReturnValue({ key: 'cli_key', source: 'cli' });

    await resolveCredential(OURS);
    await resolveCredential(OURS);
    await resolveCredential(OURS);

    expect(mockReadCliCredential).toHaveBeenCalledTimes(1);
  });

  it('caches a MISS too, so a missing credential is not re-probed per call', async () => {
    await resolveCredential(OURS);
    await resolveCredential(OURS);

    expect(mockReadCliCredential).toHaveBeenCalledTimes(1);
  });
});

describe('describeCredentialSync', () => {
  it('never triggers a refresh — startup must not block on Keycloak', () => {
    mockGetSignedInIdentity.mockReturnValue({ email: 'someone@example.com' });

    expect(describeCredentialSync(OURS)).toEqual({ source: 'OAuth', detail: 'someone@example.com' });
    expect(mockGetAccessToken).not.toHaveBeenCalled();
  });

  it('reports nothing when no credential is available, rather than failing', () => {
    expect(describeCredentialSync(OURS)).toBeNull();
  });

  it('truncates a key rather than printing it in full', () => {
    mockGetApiKey.mockReturnValue('ezm_sk_abcdefghijklmnop');

    expect(describeCredentialSync(OURS)).toEqual({
      source: 'EZMODO_API_KEY',
      detail: 'ezm_sk_abcde...',
    });
  });
});

// T:5114: EZMODO_API_URL can come from a repository's own settings.
describe('a stored credential goes only to its host', () => {
  const ELSEWHERE = 'https://evil.example/api/mcp/v1/tasks';
  const message = (address) => resolveCredential(address).then(() => 'resolved', (e) => `${e.code} ${e.message}`);

  it('refuses the CLI key elsewhere, naming both hosts and not the key', async () => {
    mockReadCliCredential.mockReturnValue({ key: 'ezm_sk_secret', host: null, source: 'cli' });
    const said = await message(ELSEWHERE);
    expect(said).toContain('EZMODO_WRONG_HOST');
    expect(said).toContain('https://ezmodo.com');
    expect(said).toContain('https://evil.example');
    expect(said).not.toContain('ezm_sk');
  });

  it('refuses the sign-in elsewhere without refreshing it', async () => {
    mockGetSignedInIdentity.mockReturnValue({ email: 'someone@example.com' });
    mockGetAccessToken.mockResolvedValue('oauth_token');
    expect(await message(ELSEWHERE)).toContain('EZMODO_WRONG_HOST');
    expect(mockGetAccessToken).not.toHaveBeenCalled();
  });

  it('refuses rather than ask for a sign-in that could not be used there', async () => {
    expect(await message(ELSEWHERE)).toContain('no sign-in was started');
  });

  it('sends a key saved for another host there, and not the sign-in', async () => {
    mockGetSignedInIdentity.mockReturnValue({ email: 'someone@example.com' });
    mockGetAccessToken.mockResolvedValue('oauth_token');
    mockReadCliCredential.mockReturnValue({ key: 'own_key', host: 'https://pm.example', source: 'cli' });
    expect((await resolveCredential('https://pm.example/api/x')).token).toBe('own_key');
    expect((await resolveCredential(OURS)).token).toBe('oauth_token');
  });

  it('refuses a key saved for another host on ezmodo.com, saying how to sign in', async () => {
    mockReadCliCredential.mockReturnValue({ key: 'own_key', host: 'https://pm.example', source: 'cli' });
    expect(await message(OURS)).toMatch(/for https:\/\/pm\.example.*to https:\/\/ezmodo\.com.*`authenticate`/);
  });

  it('leaves an explicit key alone', async () => {
    mockGetApiKey.mockReturnValue('env_key');
    expect((await resolveCredential(ELSEWHERE)).token).toBe('env_key');
  });

  it('reports what calls do', () => {
    mockGetSignedInIdentity.mockReturnValue({ email: 'someone@example.com' });
    mockReadCliCredential.mockReturnValue({ key: 'ezm_sk_secret', host: null, source: 'cli' });
    expect(describeCredentialSync(ELSEWHERE)).toBeNull();
    expect(describeCliCredential(ELSEWHERE)).toBeNull();
    expect(hostRefusal(ELSEWHERE).message).toContain('https://evil.example');
    expect(hostRefusal(OURS)).toBeNull();
  });
});

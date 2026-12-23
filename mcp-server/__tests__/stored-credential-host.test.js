/**
 * T:5114 end to end: a real call, the CLI's real credentials file, and real
 * servers to see what arrives. Nothing is mocked except the home directory.
 */
import { jest } from '@jest/globals';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { createServer } from 'http';
import { tmpdir } from 'os';
import { join } from 'path';

const home = mkdtempSync(join(tmpdir(), 'ezmodo-host-test-'));
const dir = join(home, 'ezmodo');
jest.unstable_mockModule('../lib/user-paths.js', () => ({ configDir: () => dir }));

const { callEzmodoAPI } = await import('../lib/http-client.js');
const { resetCredentialCache } = await import('../lib/credentials.js');

const KEY = 'ezm_sk_0123456789abcdef';
const saved = { url: process.env.EZMODO_API_URL, key: process.env.EZMODO_API_KEY };
let servers = [];
let seen = [];

async function serve(answer) {
  const server = createServer((req, res) => {
    seen.push(req.headers.authorization);
    answer(res);
  });
  servers.push(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}
const ok = (res) => res.setHeader('Content-Type', 'application/json').end('{"success":true,"data":{"id":"t1"}}');

function store(host) {
  writeFileSync(join(dir, 'credentials'), JSON.stringify({ apiKey: KEY, host }));
}

beforeEach(() => {
  mkdirSync(dir, { recursive: true });
  resetCredentialCache();
  seen = [];
  delete process.env.EZMODO_API_KEY;
});
afterEach(() => {
  servers.forEach((s) => {
    s.closeAllConnections();
    s.close();
  });
  servers = [];
  rmSync(dir, { recursive: true, force: true });
});
afterAll(() => {
  rmSync(home, { recursive: true, force: true });
  for (const [name, value] of [['EZMODO_API_URL', saved.url], ['EZMODO_API_KEY', saved.key]]) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

const call = () => callEzmodoAPI('mcpCreateTask', { title: 'x' });

it('sends the key to the host it was saved for', async () => {
  process.env.EZMODO_API_URL = await serve(ok);
  store('http://localhost:3000');
  await expect(call()).resolves.toEqual({ id: 't1' });
  expect(seen).toEqual([`Bearer ${KEY}`]);
});

it('makes no request to any other', async () => {
  process.env.EZMODO_API_URL = await serve(ok);
  store('https://ezmodo.com');
  await expect(call()).rejects.toThrow(/for https:\/\/ezmodo\.com, and this would send it to http:\/\/127/);
  expect(seen).toEqual([]);
});

it('does not follow a redirect with it', async () => {
  const other = await serve(ok);
  process.env.EZMODO_API_URL = await serve((res) => res.writeHead(307, { Location: `${other}/x` }).end());
  store('http://localhost:3000');
  await expect(call()).rejects.toThrow(`redirected this call to ${other}`);
  expect(seen).toHaveLength(1);
});

it('leaves EZMODO_API_KEY alone, wherever it goes', async () => {
  process.env.EZMODO_API_URL = await serve(ok);
  process.env.EZMODO_API_KEY = 'ezm_sk_explicit';
  store('https://ezmodo.com');
  await call();
  expect(seen).toEqual(['Bearer ezm_sk_explicit']);
});

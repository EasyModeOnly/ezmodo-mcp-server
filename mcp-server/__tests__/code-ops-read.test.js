/**
 * find_references and go_to_definition (E-356 T:4163), through the CodeOps
 * service with a fake LSP, and the surface rules for every code-ops tool:
 * never on the remote connector, and locally only inside a tracked checkout.
 */

import { CodeOps } from '../lib/code-ops/service.js';
import { LanguageServerManager } from '../lib/code-ops/server-manager.js';
import { LspConnection } from '../lib/code-ops/lsp-connection.js';
import { createServer } from '../lib/create-server.js';
import { LOCAL_ONLY_TOOLS, isRemoteSafe } from '../lib/remote-tools.js';
import { CODE_OPS_TOOL_NAMES } from '../tools/code-ops.js';
import { TOOLS } from '../tools/index.js';
import { HANDLERS } from '../handlers/index.js';
import { fakeLanguage, makeCheckout, spawnWithEnv } from './code-ops-helpers.js';
import { InMemoryTransport } from '@modelcontextprotocol/server';

function setup(files, langOptions = {}) {
  const co = makeCheckout({ 'package.json': '{}', ...files });
  const lang = fakeLanguage(langOptions);
  const manager = new LanguageServerManager({ spawnConnection: spawnWithEnv(LspConnection, lang.env) });
  const ops = new CodeOps({ manager, languages: [lang], cwd: () => co.root });
  return { co, ops, manager };
}

describe('find_references', () => {
  let env;
  afterEach(async () => {
    await env?.manager.shutdownAll();
    env?.co.cleanup();
  });

  it('returns sorted repo-relative path:line:col lines with snippets', async () => {
    env = setup({
      'src/a.ts': 'export function foo() {}\n',
      'src/b.ts': 'import { foo } from \'./a\';\nfoo();\n',
    });
    const r = await env.ops.findReferences({ file: 'src/a.ts', symbol: 'foo' });
    expect(r.language).toBe('fake');
    expect(r.server).toEqual({ name: 'fake-lsp', version: '1.0' });
    expect(r.ready.complete).toBe(true);
    expect(r.total).toBe(3);
    expect(r.files).toBe(2);
    expect(r.references).toEqual([
      'src/a.ts:1:17: export function foo() {}',
      'src/b.ts:1:10: import { foo } from \'./a\';',
      'src/b.ts:2:1: foo();',
    ]);
    expect(r.at).toBe('src/a.ts:1:17');
  });

  it('paginates', async () => {
    env = setup({ 'a.ts': Array.from({ length: 7 }, () => 'bar;').join('\n') });
    const first = await env.ops.findReferences({ file: 'a.ts', line: 1, column: 1, limit: 3 });
    expect(first).toMatchObject({ total: 7, returned: 3, hasMore: true, nextOffset: 3 });
    const last = await env.ops.findReferences({ file: 'a.ts', line: 1, column: 1, limit: 3, offset: 6 });
    expect(last).toMatchObject({ returned: 1, hasMore: false });
    expect(last.nextOffset).toBeUndefined();
  });

  it('refuses an ambiguous symbol instead of guessing', async () => {
    env = setup({ 'a.ts': 'baz;\nbaz;\n' });
    await expect(env.ops.findReferences({ file: 'a.ts', symbol: 'baz' })).rejects.toThrow(/occurs 2 times/);
    const r = await env.ops.findReferences({ file: 'a.ts', symbol: 'baz', occurrence: 2 });
    expect(r.at).toBe('a.ts:2:1');
  });

  it('takes a symbol named several times to mean its one declaration', async () => {
    env = setup({ 'a.ts': '// foo is great\nconst foo = 1;\nfoo;\n' });
    const r = await env.ops.findReferences({ file: 'a.ts', symbol: 'foo' });
    expect(r.at).toBe('a.ts:2:7');
  });

  it('refuses a path outside the checkout and an unsupported file', async () => {
    env = setup({ 'a.ts': 'x;\n', 'README.md': '' });
    await expect(env.ops.findReferences({ file: '../etc/passwd', line: 1, column: 1 })).rejects.toThrow(/outside the repository root/);
    await expect(env.ops.findReferences({ file: 'README.md', line: 1, column: 1 })).rejects.toThrow(/No language server handles \.md/);
  });

  it('reports a server that never finished loading as partial', async () => {
    env = setup({ 'a.ts': 'q;\n' }, { env: { FAKE_LSP_READY_MS: '100000' } });
    const slow = new CodeOps({ manager: env.manager, languages: env.ops.languages, cwd: env.ops.cwd });
    const handlePrepare = env.manager.acquire.bind(env.manager);
    env.manager.acquire = async (...a) => {
      const h = await handlePrepare(...a);
      const original = h.prepare.bind(h);
      h.prepare = (abs) => original(abs, { maxMs: 50 });
      return h;
    };
    const r = await slow.findReferences({ file: 'a.ts', symbol: 'q' });
    expect(r.ready.complete).toBe(false);
    expect(r.warnings[0]).toMatch(/results may be partial/);
  });
});

describe('go_to_definition', () => {
  let env;
  afterEach(async () => {
    await env?.manager.shutdownAll();
    env?.co.cleanup();
  });

  it('returns the definition location', async () => {
    env = setup({ 'a.ts': 'const zed = 1;\n', 'b.ts': 'zed;\n' });
    const r = await env.ops.goToDefinition({ file: 'b.ts', symbol: 'zed' });
    expect(r.definitions).toEqual(['a.ts:1:7: const zed = 1;']);
  });
});

// ---------------------------------------------------------------- surface --

function dispatcher(server) {
  let connecting;
  let nextId = 0;
  const pending = new Map();
  const [client, serverSide] = InMemoryTransport.createLinkedPair();
  client.onmessage = (message) => {
    const settle = pending.get(message.id);
    if (settle) {
      pending.delete(message.id);
      settle(message);
    }
  };
  return async (method, params) => {
    connecting ??= (async () => {
      await server.connect(serverSide);
      await client.start();
    })();
    await connecting;
    const id = ++nextId;
    const reply = new Promise((resolve) => pending.set(id, resolve));
    await client.send({ jsonrpc: '2.0', id, method, params });
    return reply;
  };
}

const listed = async (server) => (await dispatcher(server)('tools/list', {})).result.tools.map((t) => t.name);

describe('code-ops tool surface (DEC:258: local only)', () => {
  it('classifies every code-ops tool as local-only, with a handler', () => {
    expect(CODE_OPS_TOOL_NAMES.length).toBeGreaterThanOrEqual(2);
    for (const name of CODE_OPS_TOOL_NAMES) {
      expect(LOCAL_ONLY_TOOLS).toContain(name);
      expect(isRemoteSafe(name)).toBe(false);
      expect(HANDLERS[name]).toBeDefined();
      expect(TOOLS.some((t) => t.name === name)).toBe(true);
    }
  });

  it('never lists them on the remote surface, even where a checkout exists', async () => {
    const names = await listed(createServer({ surface: 'remote', codeOps: true }));
    for (const name of CODE_OPS_TOOL_NAMES) expect(names).not.toContain(name);
  });

  it('refuses them by name on the remote surface', async () => {
    const reply = await dispatcher(createServer({ surface: 'remote', codeOps: true }))('tools/call', {
      name: 'find_references', arguments: { file: 'a.ts', line: 1, column: 1 },
    });
    const text = reply.error?.message || reply.result?.content?.[0]?.text || '';
    expect(reply.error || reply.result?.isError).toBeTruthy();
    expect(text).toMatch(/not available over this connection|local/);
  });

  it('lists them locally only inside a tracked checkout', async () => {
    const inCheckout = await listed(createServer({ codeOps: true }));
    for (const name of CODE_OPS_TOOL_NAMES) expect(inCheckout).toContain(name);
    const elsewhere = await listed(createServer({ codeOps: false }));
    for (const name of CODE_OPS_TOOL_NAMES) expect(elsewhere).not.toContain(name);
  });

  it('explains the refusal locally outside a checkout', async () => {
    const reply = await dispatcher(createServer({ codeOps: false }))('tools/call', {
      name: 'find_references', arguments: { file: 'a.ts' },
    });
    const text = reply.error?.message || reply.result?.content?.[0]?.text || '';
    expect(text).toMatch(/local git checkout that EzModo tracks/);
  });
});

describe('handler errors', () => {
  it('words a missing server as not_available with the fix', async () => {
    const { setCodeOpsServiceForTests, findReferences } = await import('../handlers/code-ops.js');
    const err = Object.assign(new Error('gopls is not installed'), { code: 'not_available', fix: 'go install golang.org/x/tools/gopls@latest' });
    setCodeOpsServiceForTests({ findReferences: async () => { throw err; } });
    await expect(findReferences({ file: 'x.go' })).rejects.toThrow(
      'not_available: gopls is not installed. Fix: go install golang.org/x/tools/gopls@latest'
    );
    setCodeOpsServiceForTests(null);
  });
});

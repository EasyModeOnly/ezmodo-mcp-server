import { jest } from '@jest/globals';

/**
 * Tool profiles (E:363 T:4208, DEC:268): the core set in full, every other tool
 * as a stub that describe_tools expands, and listing and dispatch agreeing.
 */

const mockHandler = jest.fn();

// Every tool's handler is the same mock, so a dispatch test can tell whether a
// call reached a handler at all. The tool DEFINITIONS are the real ones: the
// budgets below are about what clients are actually sent.
jest.unstable_mockModule('../handlers/index.js', () => ({
  HANDLERS: new Proxy({}, { get: (_target, name) => (typeof name === 'string' ? mockHandler : undefined) }),
}));
jest.unstable_mockModule('../lib/token-usage-upload.js', () => ({
  scheduleTokenUsageUpload: jest.fn(),
}));

const { TOOLS } = await import('../tools/index.js');
const { createServer } = await import('../lib/create-server.js');
const { isRemoteSafe } = await import('../lib/remote-tools.js');
const {
  CORE_TOOLS,
  DESCRIBE_TOOLS_NAME,
  STUB_POINTER,
  checkArgs,
  resolveToolProfile,
  stubSummary,
  toStub,
} = await import('../lib/tool-profile.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/server');

/**
 * Character budgets for tools/list (JSON.stringify of the tools array) under
 * the core profile, so growth has to be a decision rather than drift.
 * T:4221 trimmed the core tools' prose and the shared link/ref text: measured
 * at 89,924 / 84,214 / 81,572 (from 118,063 / 109,494 / 106,051) and set about
 * 5% above. Before T:4208 every client got the full list: 351,992 / 343,423 /
 * 335,146; in full it was 290,001 / 284,291 / 276,976, and 280,835 / 275,125 /
 * 267,810 after T:4227 trimmed four non-core tools. By T:4944 local core had
 * grown to 88,442, 58 under budget; T:4959 trimmed core prose again to
 * 91,070 / 85,360 / 82,903 and kept the budgets, so the headroom (about 3,000)
 * is for new parameters, not new prose. tool-shapes.test.js holds
 * every tool's parameters to a committed baseline, so a trim that is not prose
 * only fails; scripts/tool-schema-report.mjs reports the sizes.
 */
const CORE_BUDGET = { localCodeOps: 94_500, local: 88_500, remote: 86_000 };

/** A client connection: optionally initialize as `clientName`, then send requests. */
async function connect(server, clientName) {
  let nextId = 0;
  const pending = new Map();
  const [client, serverSide] = InMemoryTransport.createLinkedPair();
  client.onmessage = (message) => {
    const settle = pending.get(message.id);
    if (!settle) return;
    pending.delete(message.id);
    settle(message);
  };
  await server.connect(serverSide);
  await client.start();
  const request = async (method, params = {}) => {
    const id = ++nextId;
    const reply = new Promise((resolve) => pending.set(id, resolve));
    await client.send({ jsonrpc: '2.0', id, method, params });
    const message = await reply;
    if (message.error) throw Object.assign(new Error(message.error.message), message.error);
    return message.result;
  };
  if (clientName) {
    await request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: clientName, version: '1.0.0' },
    });
  }
  return {
    list: async () => (await request('tools/list')).tools,
    call: (name, args = {}) => request('tools/call', { name, arguments: args }),
    close: () => server.close(),
  };
}

const parse = (result) => JSON.parse(result.content[0].text);
const isStub = (tool) => tool.inputSchema?.additionalProperties === true && tool.description.endsWith(STUB_POINTER);

async function listFor(options, clientName) {
  const conn = await connect(createServer(options), clientName);
  try {
    return await conn.list();
  } finally {
    await conn.close();
  }
}

const savedEnv = process.env.EZMODO_TOOLS;
beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.EZMODO_TOOLS;
  mockHandler.mockResolvedValue({ ok: true });
});
afterAll(() => {
  if (savedEnv === undefined) delete process.env.EZMODO_TOOLS;
  else process.env.EZMODO_TOOLS = savedEnv;
});

describe('CORE_TOOLS', () => {
  it('is the agreed size, about 25 everyday tools plus the five code operations', () => {
    expect(CORE_TOOLS).toHaveLength(31);
    expect(new Set(CORE_TOOLS).size).toBe(CORE_TOOLS.length);
  });

  it('names only tools that exist', () => {
    const names = new Set(TOOLS.map((tool) => tool.name));
    expect(CORE_TOOLS.filter((name) => !names.has(name))).toEqual([]);
  });

  it('holds every tool the work-tracking contract tells an agent to call', () => {
    for (const name of [
      'get_current_project_context', 'get_context', 'get_task', 'manage_task', 'search_features',
      'update_manifest_entries', 'report_untracked_work', 'manage_question', 'manage_decision',
      'list_facts', 'manage_fact', 'resolve_links',
    ]) {
      expect(CORE_TOOLS).toContain(name);
    }
  });
});

describe('resolveToolProfile', () => {
  it('lets an explicit choice win, then EZMODO_TOOLS', () => {
    expect(resolveToolProfile({ surface: 'remote', requested: 'core', env: 'all' })).toBe('core');
    expect(resolveToolProfile({ surface: 'local', env: 'ALL', clientName: 'codex' })).toBe('all');
    expect(resolveToolProfile({ surface: 'local', env: 'core', clientName: 'claude-code' })).toBe('core');
  });

  it('ignores values it does not know', () => {
    expect(resolveToolProfile({ surface: 'local', requested: 'everything', env: 'auto', clientName: 'cursor' }))
      .toBe('core');
  });

  it('defaults to all for Claude Code and the connector, core for other local clients', () => {
    expect(resolveToolProfile({ surface: 'local', clientName: 'claude-code' })).toBe('all');
    expect(resolveToolProfile({ surface: 'local', clientName: 'Claude Code' })).toBe('all');
    expect(resolveToolProfile({ surface: 'local', clientName: 'codex-mcp-client' })).toBe('core');
    expect(resolveToolProfile({ surface: 'local' })).toBe('core');
    expect(resolveToolProfile({ surface: 'remote' })).toBe('all');
  });
});

describe('stubs', () => {
  it('keep the first sentence, short, and point at describe_tools', () => {
    expect(stubSummary('Get organization info. Pass an id.')).toBe('Get organization info.');
    expect(stubSummary('Retrieve one (e.g. all decisions) here. More.')).toBe('Retrieve one (e.g. all decisions) here.');
    expect(stubSummary(`${'word '.repeat(60)}end.`).length).toBeLessThanOrEqual(111);

    const stub = toStub({ name: 'x', description: 'Do x', inputSchema: { type: 'object' }, annotations: { a: 1 } });
    expect(stub).toEqual({
      name: 'x',
      description: `Do x. ${STUB_POINTER}`,
      inputSchema: { type: 'object', additionalProperties: true },
      annotations: { a: 1 },
    });
  });
});

describe('checkArgs', () => {
  const schema = {
    type: 'object',
    properties: { action: { type: 'string', enum: ['a', 'b'] }, n: { type: 'number' } },
    required: ['action'],
  };
  it('accepts arguments that fit', () => {
    expect(checkArgs(schema, { action: 'a', n: 2 })).toEqual([]);
  });
  it('names what is missing, unknown, mistyped or out of the enum', () => {
    expect(checkArgs(schema, { n: 'two', bogus: 1 })).toEqual([
      'missing required "action"',
      'unknown parameter "bogus"',
      '"n" must be number',
    ]);
    expect(checkArgs(schema, { action: 'c' })).toEqual(['"action" must be one of "a", "b"']);
  });
});

describe('tools/list', () => {
  const surfaces = [
    ['localCodeOps', { surface: 'local', codeOps: true }],
    ['local', { surface: 'local', codeOps: false }],
    ['remote', { surface: 'remote' }],
  ];

  it.each(surfaces)('core on %s: core tools in full, the rest stubbed, under budget', async (label, options) => {
    const tools = await listFor({ ...options, toolProfile: 'core' });
    const all = await listFor({ ...options, toolProfile: 'all' });

    // Same tools, same order, plus describe_tools.
    expect(tools.map((t) => t.name).filter((n) => n !== DESCRIBE_TOOLS_NAME)).toEqual(all.map((t) => t.name));
    expect(tools.filter((t) => t.name === DESCRIBE_TOOLS_NAME)).toHaveLength(1);

    const core = new Set(CORE_TOOLS);
    for (const tool of tools) {
      if (tool.name === DESCRIBE_TOOLS_NAME) continue;
      if (core.has(tool.name)) {
        expect(tool).toEqual(all.find((t) => t.name === tool.name));
      } else {
        expect(isStub(tool)).toBe(true);
      }
    }

    const chars = JSON.stringify(tools).length;
    expect(chars).toBeLessThan(CORE_BUDGET[label]);
    // And the point of it: a fraction of the full list.
    expect(chars).toBeLessThan(JSON.stringify(all).length * 0.4);
  });

  it('keeps authenticate first on the local surface', async () => {
    const tools = await listFor({ surface: 'local', toolProfile: 'core', codeOps: false });
    expect(tools.slice(0, 2).map((t) => t.name)).toEqual(['authenticate', DESCRIBE_TOOLS_NAME]);
  });

  it('serves every tool in full under all, with no describe_tools', async () => {
    const tools = await listFor({ surface: 'local', toolProfile: 'all', codeOps: false });
    expect(tools.some(isStub)).toBe(false);
    expect(tools.some((t) => t.name === DESCRIBE_TOOLS_NAME)).toBe(false);
  });

  it('is byte-identical from one session to the next', async () => {
    const first = JSON.stringify(await listFor({ surface: 'local', toolProfile: 'core', codeOps: false }));
    const second = JSON.stringify(await listFor({ surface: 'local', toolProfile: 'core', codeOps: false }));
    expect(second).toBe(first);
  });

  it('follows the client named in initialize, and EZMODO_TOOLS over it', async () => {
    expect((await listFor({ surface: 'local', codeOps: false }, 'claude-code')).some(isStub)).toBe(false);
    expect((await listFor({ surface: 'local', codeOps: false }, 'codex-mcp-client')).some(isStub)).toBe(true);
    process.env.EZMODO_TOOLS = 'core';
    expect((await listFor({ surface: 'local', codeOps: false }, 'claude-code')).some(isStub)).toBe(true);
  });

  it('serves the connector in full unless asked for core', async () => {
    expect((await listFor({ surface: 'remote' })).some(isStub)).toBe(false);
    expect((await listFor({ surface: 'remote', toolProfile: 'core' })).some(isStub)).toBe(true);
  });
});

describe('dispatch under core', () => {
  let conn;
  afterEach(() => conn?.close());

  it('calls a stubbed tool whose arguments fit', async () => {
    conn = await connect(createServer({ surface: 'local', toolProfile: 'core', codeOps: false }));
    const result = await conn.call('manage_release', { action: 'list_releases', projectId: 'p1' });
    expect(result.isError).toBeUndefined();
    expect(mockHandler).toHaveBeenCalledWith({ action: 'list_releases', projectId: 'p1' });
  });

  it('answers a stubbed call that does not fit with the full definition, and never calls the handler', async () => {
    conn = await connect(createServer({ surface: 'local', toolProfile: 'core', codeOps: false }));
    const result = await conn.call('manage_release', { verb: 'promote' });
    expect(result.isError).toBe(true);
    const payload = parse(result);
    expect(payload.error).toMatch(/unknown parameter "verb"/);
    expect(payload.tool.inputSchema).toEqual(TOOLS.find((t) => t.name === 'manage_release').inputSchema);
    expect(mockHandler).not.toHaveBeenCalled();
  });

  it('describe_tools returns full definitions, and names what is not served', async () => {
    conn = await connect(createServer({ surface: 'remote', toolProfile: 'core' }));
    const payload = parse(await conn.call(DESCRIBE_TOOLS_NAME, { names: ['manage_release', 'manage_worktree'] }));
    const full = TOOLS.find((t) => t.name === 'manage_release');
    expect(payload.tools).toEqual([{ name: 'manage_release', description: full.description, inputSchema: expect.any(Object) }]);
    expect(payload.unknown).toEqual(['manage_worktree']);
    expect(mockHandler).not.toHaveBeenCalled();
  });

  it('refuses describe_tools without names', async () => {
    conn = await connect(createServer({ surface: 'local', toolProfile: 'core', codeOps: false }));
    const result = await conn.call(DESCRIBE_TOOLS_NAME, {});
    expect(result.isError).toBe(true);
  });

  it.each([
    ['local', { surface: 'local', codeOps: false }],
    ['remote', { surface: 'remote' }],
  ])('agrees with the list on %s: everything listed dispatches, nothing else does', async (_label, options) => {
    for (const toolProfile of ['core', 'all']) {
      const server = createServer({ ...options, toolProfile });
      conn = await connect(server);
      const listed = new Set((await conn.list()).map((t) => t.name));

      for (const name of listed) {
        if (name === DESCRIBE_TOOLS_NAME) continue;
        mockHandler.mockClear();
        // Empty arguments: a stub may answer with its definition (missing
        // required), which is still the tool answering, not a refusal.
        const result = await conn.call(name, {});
        const answered = mockHandler.mock.calls.length === 1 || parse(result).tool?.name === name;
        expect([name, answered]).toEqual([name, true]);
      }

      const unlisted = TOOLS.map((t) => t.name).filter((n) => !listed.has(n));
      for (const name of unlisted) {
        await expect(conn.call(name, {})).rejects.toThrow(/not available|runs only|Unknown tool/);
      }
      if (options.surface === 'remote') expect(unlisted.every((n) => !isRemoteSafe(n))).toBe(true);
      if (toolProfile === 'all') {
        await expect(conn.call(DESCRIBE_TOOLS_NAME, { names: ['get_task'] })).rejects.toThrow(/Unknown tool|not available/);
      }
      await conn.close();
      conn = undefined;
    }
  });
});

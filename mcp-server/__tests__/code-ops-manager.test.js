/**
 * Language-server manager, languages and checkout guards (E-356 T:4162).
 * Uses a fake LSP over stdio; no real language server is needed.
 */

import { EventEmitter } from 'node:events';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync, mkdtempSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';

import { LspConnection } from '../lib/code-ops/lsp-connection.js';
import { LanguageServerManager } from '../lib/code-ops/server-manager.js';
import { DART, GO, TSLS_VERSION, TYPESCRIPT, NotAvailableError, languageForFile, scriptRuntime } from '../lib/code-ops/languages.js';
import { LocalOnlyError, isCodeOpsAvailable, resolveCheckout, resolveInRoot } from '../lib/code-ops/checkout.js';
import { fakeLanguage, makeCheckout, spawnWithEnv } from './code-ops-helpers.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Poll `check` until it is truthy or ~3s pass; timing under a loaded parallel run varies. */
async function eventually(check) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return true;
    await sleep(30);
  }
  return false;
}

function managerFor(lang, extra = {}) {
  return new LanguageServerManager({ spawnConnection: spawnWithEnv(LspConnection, lang.env), ...extra });
}

function readLog(file) {
  try {
    return readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

describe('languages', () => {
  it('picks the language by extension', () => {
    expect(languageForFile('a/b.go')).toBe(GO);
    expect(languageForFile('web/src/x.tsx')).toBe(TYPESCRIPT);
    expect(languageForFile('lib/x.mjs')).toBe(TYPESCRIPT);
    expect(languageForFile('mobile/lib/a.dart')).toBe(DART);
    expect(languageForFile('README.md')).toBeNull();
  });

  describe('project folders and prerequisites', () => {
    let co;
    afterEach(() => co?.cleanup());

    it('finds the nearest go.mod and does not climb past the root', () => {
      co = makeCheckout({ 'api/go.mod': 'module x\n', 'api/internal/a/a.go': 'package a\n' }, { initGit: false });
      expect(GO.projectFolder(path.join(co.root, 'api/internal/a'), co.root).folder).toBe(path.join(co.root, 'api'));
      expect(GO.projectFolder(co.root, co.root)).toBeNull();
    });

    it('marks a TS folder without tsconfig/jsconfig as an inferred project', () => {
      co = makeCheckout({ 'lib/package.json': '{}', 'lib/a.js': '', 'web/tsconfig.json': '{}', 'web/src/a.ts': '' }, { initGit: false });
      expect(TYPESCRIPT.projectFolder(path.join(co.root, 'lib'), co.root)).toEqual({ folder: path.join(co.root, 'lib'), projectKind: 'inferred' });
      expect(TYPESCRIPT.projectFolder(path.join(co.root, 'web/src'), co.root)).toEqual({ folder: path.join(co.root, 'web'), projectKind: 'configured' });
    });

    it('asks for npm ci when the project has no typescript, and refuses typescript 7', () => {
      co = makeCheckout({ 'web/tsconfig.json': '{}' }, { initGit: false });
      const web = path.join(co.root, 'web');
      expect(TYPESCRIPT.prerequisites(web, {}, co.root)[0].fix).toMatch(/npm ci/);

      co.write('node_modules/typescript/package.json', '{"version":"7.0.2"}');
      expect(TYPESCRIPT.prerequisites(web, {}, co.root)[0].problem).toMatch(/no tsserver/);

      co.write('node_modules/typescript/package.json', '{"version":"6.0.3"}');
      co.write('node_modules/typescript/lib/tsserver.js', '');
      expect(TYPESCRIPT.prerequisites(web, {}, co.root)).toEqual([]);
      expect(TYPESCRIPT.initializationOptions(web, co.root).tsserver.path)
        .toBe(path.join(co.root, 'node_modules/typescript/lib/tsserver.js'));
    });

    it('asks for flutter pub get when a Flutter project has no package config', () => {
      co = makeCheckout({ 'mobile/pubspec.yaml': 'dependencies:\n  flutter:\n    sdk: flutter\n' }, { initGit: false });
      const [p] = DART.prerequisites(path.join(co.root, 'mobile'));
      expect(p.fix).toMatch(/flutter pub get/);
      co.write('mobile/.dart_tool/package_config.json', '{}');
      expect(DART.prerequisites(path.join(co.root, 'mobile'))).toEqual([]);
    });
  });

  it('reports a missing gopls as not_available with the install command', () => {
    expect(() => GO.resolveServer({ PATH: '' })).toThrow(NotAvailableError);
    try {
      GO.resolveServer({ PATH: '' });
    } catch (e) {
      expect(e.code).toBe('not_available');
      expect(e.fix).toBe('go install golang.org/x/tools/gopls@latest');
    }
  });

  it('honours an explicit gopls path, then PATH', () => {
    expect(GO.resolveServer({ EZMODO_GOPLS_PATH: '/opt/gopls' }).command).toBe('/opt/gopls');
    const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'bin-')));
    writeFileSync(path.join(dir, 'gopls'), '#!/bin/sh\n', { mode: 0o755 });
    expect(GO.resolveServer({ PATH: dir }).command).toBe(path.join(dir, 'gopls'));
    rmSync(dir, { recursive: true, force: true });
  });

  it('reports a missing dart SDK as not_available', () => {
    expect(() => DART.resolveServer({ PATH: '' })).toThrow(/dart SDK is not on PATH/);
  });

  it('resolves the pinned typescript-language-server shipped with the package', () => {
    const { command, args } = TYPESCRIPT.resolveServer({});
    expect(command).toBe(process.execPath);
    expect(args[0]).toMatch(/typescript-language-server[/\\]lib[/\\]cli\.mjs$/);
  });

  describe('typescript-language-server outside a node install (T:4169)', () => {
    let dir;
    const exe = (name) => writeFileSync(path.join(dir, name), '#!/bin/sh\n', { mode: 0o755 });
    // A bun-compiled CLI: bun is running, execPath is the ezmodo binary.
    const compiled = { versions: { bun: '1.3.0' }, execPath: '/usr/local/bin/ezmodo' };
    const notShipped = { bundled: () => '/build-machine/node_modules/typescript-language-server/lib/cli.mjs' };
    beforeEach(() => { dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'bin-'))); });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('pins the npx fallback to the version package.json ships', () => {
      const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
      expect(pkg.dependencies['typescript-language-server']).toBe(TSLS_VERSION);
    });

    it('runs the shipped script with node from PATH in a compiled binary, never the binary itself', () => {
      exe('node');
      const shipped = path.join(dir, 'cli.mjs');
      writeFileSync(shipped, '');
      const r = TYPESCRIPT.resolveServer({ PATH: dir }, { ...compiled, bundled: () => shipped });
      expect(r).toEqual({ command: path.join(dir, 'node'), args: [shipped, '--stdio'] });
    });

    it('uses bun itself under bun run', () => {
      expect(scriptRuntime({ PATH: '' }, { versions: { bun: '1.3.0' }, execPath: '/home/u/.bun/bin/bun' })).toBe('/home/u/.bun/bin/bun');
      expect(scriptRuntime({ PATH: '' }, { versions: {}, execPath: '/usr/bin/node' })).toBe('/usr/bin/node');
    });

    it('falls back to one on PATH when the shipped copy is not on disk', () => {
      exe('typescript-language-server');
      exe('npx');
      const r = TYPESCRIPT.resolveServer({ PATH: dir }, { ...compiled, ...notShipped });
      expect(r).toEqual({ command: path.join(dir, 'typescript-language-server'), args: ['--stdio'] });
    });

    it('then to npx at the pinned version', () => {
      exe('npx');
      const r = TYPESCRIPT.resolveServer({ PATH: dir }, { ...compiled, ...notShipped });
      expect(r).toEqual({ command: path.join(dir, 'npx'), args: ['-y', `typescript-language-server@${TSLS_VERSION}`, '--stdio'] });
    });

    it('says what to install when there is no node at all', () => {
      let err;
      try { TYPESCRIPT.resolveServer({ PATH: dir }, { ...compiled, ...notShipped }); } catch (e) { err = e; }
      expect(err).toBeInstanceOf(NotAvailableError);
      expect(err.fix).toMatch(/Node\.js/);
      expect(err.fix).toMatch(/@ezmodo\/mcp-server/);
    });

    it('runs an explicit EZMODO_TSLS_PATH script with a real runtime', () => {
      exe('node');
      const r = TYPESCRIPT.resolveServer({ PATH: dir, EZMODO_TSLS_PATH: '/opt/tsls/cli.mjs' }, compiled);
      expect(r.command).toBe(path.join(dir, 'node'));
      expect(TYPESCRIPT.resolveServer({ EZMODO_TSLS_PATH: '/opt/tsls/bin' }).command).toBe('/opt/tsls/bin');
    });
  });
});

describe('checkout guard (local-only)', () => {
  let co;
  afterEach(() => co?.cleanup());

  it('refuses outside a git checkout', () => {
    co = makeCheckout({}, { initGit: false });
    expect(() => resolveCheckout(co.root)).toThrow(LocalOnlyError);
    expect(isCodeOpsAvailable(co.root)).toBe(false);
  });

  it('refuses a git checkout EzModo does not track', () => {
    co = makeCheckout({}, { ezmodo: false });
    expect(() => resolveCheckout(co.root)).toThrow(/\.ezmodo\/config\.json/);
  });

  it('accepts a tracked checkout, from a subdirectory too', () => {
    co = makeCheckout({ 'a/b.ts': '' });
    expect(resolveCheckout(path.join(co.root, 'a')).root).toBe(co.root);
    expect(isCodeOpsAvailable(co.root)).toBe(true);
  });

  it('confines paths to the root, following symlinks', () => {
    co = makeCheckout({ 'a.ts': '' });
    const outside = realpathSync(mkdtempSync(path.join(tmpdir(), 'outside-')));
    writeFileSync(path.join(outside, 'secret.ts'), '');
    symlinkSync(outside, path.join(co.root, 'link'));
    expect(resolveInRoot(co.root, 'a.ts')).toBe(path.join(co.root, 'a.ts'));
    expect(() => resolveInRoot(co.root, '../x.ts', { mustExist: false })).toThrow(/outside the repository root/);
    expect(() => resolveInRoot(co.root, 'link/secret.ts')).toThrow(/outside the repository root/);
    expect(() => resolveInRoot(co.root, '/etc/passwd')).toThrow(/outside the repository root/);
    expect(resolveInRoot(co.root, 'new/dir/file.ts', { mustExist: false })).toBe(path.join(co.root, 'new/dir/file.ts'));
    rmSync(outside, { recursive: true, force: true });
  });
});

describe('LspConnection', () => {
  function fakeChild() {
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {};
    return child;
  }
  const frame = (msg) => {
    const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...msg }));
    return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]);
  };
  function sent(child) {
    const raw = child.stdin.read()?.toString() || '';
    return raw.split(/Content-Length: \d+\r\n\r\n/).filter(Boolean).map((b) => JSON.parse(b));
  }

  it('always refuses workspace/applyEdit', () => {
    const child = fakeChild();
    new LspConnection(child);
    child.stdout.write(frame({ id: 7, method: 'workspace/applyEdit', params: { edit: { changes: {} } } }));
    const [reply] = sent(child);
    expect(reply).toMatchObject({ id: 7, result: { applied: false } });
  });

  it('answers workspace/configuration with one null per item', () => {
    const child = fakeChild();
    new LspConnection(child);
    child.stdout.write(frame({ id: 1, method: 'workspace/configuration', params: { items: [{}, {}] } }));
    expect(sent(child)[0].result).toEqual([null, null]);
  });

  it('reassembles frames split across chunks', async () => {
    const child = fakeChild();
    const conn = new LspConnection(child);
    const p = conn.request('x', {});
    const f = frame({ id: 1, result: { ok: 'é' } });
    child.stdout.write(f.subarray(0, 10));
    child.stdout.write(f.subarray(10, 30));
    child.stdout.write(f.subarray(30));
    await expect(p).resolves.toEqual({ ok: 'é' });
  });

  it('waits for progress to end, and reports a timeout as incomplete', async () => {
    const child = fakeChild();
    const conn = new LspConnection(child);
    child.stdout.write(frame({ method: '$/progress', params: { token: 't', value: { kind: 'begin' } } }));
    await sleep(5);
    const waiting = conn.waitForReady({ graceMs: 10, maxMs: 2000 });
    await sleep(30);
    child.stdout.write(frame({ method: '$/progress', params: { token: 't', value: { kind: 'end' } } }));
    await expect(waiting).resolves.toMatchObject({ complete: true });

    child.stdout.write(frame({ method: '$/progress', params: { token: 'u', value: { kind: 'begin' } } }));
    await sleep(5);
    await expect(conn.waitForReady({ graceMs: 10, maxMs: 40 })).resolves.toMatchObject({ complete: false });
  });

  it('treats a Dart analyzerStatus run as progress', async () => {
    const child = fakeChild();
    const conn = new LspConnection(child);
    child.stdout.write(frame({ method: '$/analyzerStatus', params: { isAnalyzing: true } }));
    await sleep(5);
    let done = false;
    const waiting = conn.waitForReady({ graceMs: 10, maxMs: 2000 }).then((r) => { done = true; return r; });
    await sleep(30);
    expect(done).toBe(false);
    child.stdout.write(frame({ method: '$/analyzerStatus', params: { isAnalyzing: false } }));
    await expect(waiting).resolves.toMatchObject({ complete: true });
  });

  it('rejects pending requests when the server exits', async () => {
    const child = fakeChild();
    const conn = new LspConnection(child);
    const p = conn.request('x', {});
    child.emit('exit', 1, null);
    await expect(p).rejects.toThrow(/exited/);
  });
});

describe('LanguageServerManager with a fake LSP', () => {
  let co;
  let manager;
  afterEach(async () => {
    await manager?.shutdownAll();
    co?.cleanup();
  });

  it('starts lazily, reuses the warm server, and keeps one per folder', async () => {
    co = makeCheckout({ 'a/package.json': '{}', 'a/x.ts': 'const foo = 1;\n', 'b/package.json': '{}', 'b/y.ts': '' });
    const lang = fakeLanguage();
    manager = managerFor(lang);
    expect(await manager.running()).toEqual([]);

    const h1 = await manager.acquire(lang, path.join(co.root, 'a'), co.root);
    const h2 = await manager.acquire(lang, path.join(co.root, 'a'), co.root);
    expect(h2).toBe(h1);
    expect(h1.describe()).toEqual({ name: 'fake-lsp', version: '1.0' });

    const h3 = await manager.acquire(lang, path.join(co.root, 'b'), co.root);
    expect(h3).not.toBe(h1);
    expect((await manager.running()).length).toBe(2);
  });

  it('waits for the project load before answering', async () => {
    co = makeCheckout({ 'package.json': '{}', 'x.ts': 'const foo = 1;\n' });
    const lang = fakeLanguage({ env: { FAKE_LSP_READY_MS: '200' } });
    manager = managerFor(lang);
    const h = await manager.acquire(lang, co.root, co.root);
    const ready = await h.prepare(path.join(co.root, 'x.ts'));
    expect(ready.complete).toBe(true);
    expect(ready.ms).toBeGreaterThanOrEqual(150);
  });

  it('refuses with not_available before spawning when a prerequisite is missing', async () => {
    co = makeCheckout({ 'package.json': '{}' });
    const spawned = [];
    const lang = fakeLanguage({ prerequisites: () => [{ problem: 'no deps', fix: 'npm ci' }] });
    manager = new LanguageServerManager({ spawnConnection: (...a) => { spawned.push(a); throw new Error('no'); } });
    await expect(manager.acquire(lang, co.root, co.root)).rejects.toMatchObject({ code: 'not_available', fix: 'npm ci' });
    expect(spawned).toEqual([]);
  });

  it('stops an idle server', async () => {
    co = makeCheckout({ 'package.json': '{}', 'x.ts': '' });
    const lang = fakeLanguage();
    manager = managerFor(lang, { idleMs: 60 });
    await manager.acquire(lang, co.root, co.root);
    expect((await manager.running()).length).toBe(1);
    expect(await eventually(async () => (await manager.running()).length === 0)).toBe(true);
  });

  it('restarts a server that died', async () => {
    co = makeCheckout({ 'package.json': '{}', 'x.ts': '' });
    const lang = fakeLanguage();
    manager = managerFor(lang);
    const h1 = await manager.acquire(lang, co.root, co.root);
    h1.connection.kill();
    expect(await eventually(() => h1.connection.exited)).toBe(true);
    const h2 = await manager.acquire(lang, co.root, co.root);
    expect(h2).not.toBe(h1);
    expect(h2.connection.exited).toBe(false);
  });

  it('keeps the server in step with edits made behind its back', async () => {
    co = makeCheckout({ 'package.json': '{}', 'x.ts': 'const foo = 1;\n', 'y.ts': 'foo;\n' });
    const log = path.join(co.root, '.ezmodo', 'lsp.log');
    const lang = fakeLanguage({ env: { FAKE_LSP_LOG: log } });
    manager = managerFor(lang);
    const h = await manager.acquire(lang, co.root, co.root);
    await h.prepare(path.join(co.root, 'x.ts'));

    writeFileSync(path.join(co.root, 'x.ts'), 'const foo = 2;\n'); // open document
    writeFileSync(path.join(co.root, 'y.ts'), 'foo; foo;\n'); // not open
    mkdirSync(path.join(co.root, 'z'), { recursive: true });
    await h.prepare(path.join(co.root, 'x.ts'));

    // The fake logs asynchronously; poll rather than guess a delay (a fixed
    // 50ms flaked under the full parallel suite).
    const sawChange = (entries) => entries.some((e) => e.method === 'textDocument/didChange' &&
      e.params.contentChanges[0].text === 'const foo = 2;\n');
    const sawWatched = (entries) => entries.filter((e) => e.method === 'workspace/didChangeWatchedFiles')
      .flatMap((e) => e.params.changes).some((c) => c.uri.endsWith('/y.ts') && c.type === 2);
    let entries = [];
    for (let i = 0; i < 100 && !(sawChange(entries) && sawWatched(entries)); i++) {
      await sleep(30);
      entries = readLog(log);
    }
    expect(sawChange(entries)).toBe(true);
    expect(sawWatched(entries)).toBe(true);
  });
});

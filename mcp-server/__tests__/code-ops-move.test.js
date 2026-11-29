/**
 * move_file and organize_imports (E-356 T:4165), with the fake LSP: import
 * rewrites, git mv, Go package moves, and the refusals. No real servers.
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { CodeOps } from '../lib/code-ops/service.js';
import { CodeWrites } from '../lib/code-ops/writes.js';
import { LanguageServerManager } from '../lib/code-ops/server-manager.js';
import { LspConnection } from '../lib/code-ops/lsp-connection.js';
import { fakeLanguage, git, makeCheckout, spawnWithEnv } from './code-ops-helpers.js';

function setup(files, langOptions = {}) {
  const co = makeCheckout(files);
  const lang = fakeLanguage(langOptions);
  const manager = new LanguageServerManager({ spawnConnection: spawnWithEnv(LspConnection, lang.env) });
  const ops = new CodeOps({ manager, languages: [lang], cwd: () => co.root });
  const updates = [];
  const writes = new CodeWrites({ ops, updateTask: async (a) => { updates.push(a); return {}; } });
  return {
    co, manager, writes, updates,
    read: (rel) => readFileSync(path.join(co.root, rel), 'utf8'),
    exists: (rel) => existsSync(path.join(co.root, rel)),
  };
}

describe('move_file (TS/JS, Dart: willRenameFiles)', () => {
  let env;
  afterEach(async () => {
    await env?.manager.shutdownAll();
    env?.co.cleanup();
  });

  const FILES = {
    'package.json': '{}',
    'src/util.ts': 'export const x = 1;\n',
    'src/b.ts': 'import { x } from \'./util\';\nx;\n',
  };

  it('plans the move and the import rewrite, then applies both with git mv', async () => {
    env = setup(FILES);
    const dry = await env.writes.moveFile({ from: 'src/util.ts', to: 'src/helpers.ts' });
    expect(dry).toMatchObject({ operation: 'move_file', dryRun: true, from: 'src/util.ts', to: 'src/helpers.ts' });
    expect(dry.fileOps).toEqual([{ kind: 'rename', from: 'src/util.ts', to: 'src/helpers.ts' }]);
    expect(dry.files.map((f) => f.path)).toEqual(['src/b.ts']);
    expect(dry.preview).toContain('rename src/util.ts → src/helpers.ts');
    expect(env.exists('src/util.ts')).toBe(true);

    const r = await env.writes.moveFile({ from: 'src/util.ts', to: 'src/helpers.ts', dryRun: false, planId: dry.planId, taskId: 't1' });
    expect(r.applied).toBe(true);
    expect(env.exists('src/util.ts')).toBe(false);
    expect(env.read('src/helpers.ts')).toBe('export const x = 1;\n');
    expect(env.read('src/b.ts')).toBe('import { x } from \'./helpers\';\nx;\n');
    // git mv: the rename is staged, so history follows the file.
    expect(git(env.co.root, 'status', '--porcelain')).toMatch(/^R {2}src\/util\.ts -> src\/helpers\.ts/m);
    expect(env.updates[0].changedFiles).toEqual(['src/b.ts', 'src/helpers.ts', 'src/util.ts']);
  });

  it('refuses an existing destination, a dirty source and a move out of the project', async () => {
    env = setup({ ...FILES, 'src/other.ts': '', 'lib/package.json': '{}' });
    await expect(env.writes.moveFile({ from: 'src/util.ts', to: 'src/other.ts' })).rejects.toThrow(/already exists/);
    await expect(env.writes.moveFile({ from: 'src/util.ts', to: 'lib/util.ts' })).rejects.toThrow(/outside the Fake project/);
    env.co.write('src/util.ts', 'export const x = 2;\n');
    await expect(env.writes.moveFile({ from: 'src/util.ts', to: 'src/helpers.ts' })).rejects.toThrow(/uncommitted changes: src\/util\.ts/);
  });

  it('refuses to change the language or leave the checkout', async () => {
    env = setup(FILES);
    await expect(env.writes.moveFile({ from: 'src/util.ts', to: 'src/util.md' })).rejects.toThrow(/keep the language/);
    await expect(env.writes.moveFile({ from: 'src/util.ts', to: '../util.ts' })).rejects.toThrow(/outside the repository root/);
  });
});

describe('move_file (Go: package directories)', () => {
  let env;
  afterEach(async () => {
    await env?.manager.shutdownAll();
    env?.co.cleanup();
  });

  const GO = {
    'go.mod': 'module example.com/m\n',
    'foo/foo.go': 'package foo\n\nfunc Hello() {}\n',
    'foo/testdata.txt': 'kept\n',
    'cmd/main.go': 'package main\n\nimport "example.com/m/foo"\n\nfunc main() { foo.Hello() }\n',
  };
  const goLang = { id: 'go', ext: '.go', marker: 'go.mod', env: { FAKE_LSP_GO_PACKAGE: '1' } };

  it('renames the package, moves the whole directory and fixes import paths', async () => {
    env = setup(GO, goLang);
    const dry = await env.writes.moveFile({ from: 'foo', to: 'bar' });
    expect(dry.fileOps).toEqual([{ kind: 'rename', from: 'foo', to: 'bar' }]);
    expect(dry.package).toEqual({ from: 'foo', to: 'bar' });
    expect(dry.files.map((f) => f.path)).toEqual(['cmd/main.go', 'foo/foo.go']);

    const r = await env.writes.moveFile({ from: 'foo', to: 'bar', dryRun: false, planId: dry.planId, taskId: 't' });
    expect(r.applied).toBe(true);
    expect(env.exists('foo')).toBe(false);
    expect(env.read('bar/foo.go')).toBe('package bar\n\nfunc Hello() {}\n');
    expect(env.read('bar/testdata.txt')).toBe('kept\n');
    expect(env.read('cmd/main.go')).toBe('package main\n\nimport "example.com/m/bar"\n\nfunc main() { bar.Hello() }\n');
    expect(env.updates[0].changedFiles).toEqual(['bar/foo.go', 'bar/testdata.txt', 'cmd/main.go', 'foo/foo.go', 'foo/testdata.txt']);
  });

  it('refuses a single Go file, a non-sibling destination and a bad package name', async () => {
    env = setup(GO, goLang);
    await expect(env.writes.moveFile({ from: 'foo/foo.go', to: 'foo/bar.go' })).rejects.toThrow(/package-level/);
    await expect(env.writes.moveFile({ from: 'foo', to: 'pkg/bar' })).rejects.toThrow(/sibling/);
    await expect(env.writes.moveFile({ from: 'foo', to: 'my-pkg' })).rejects.toThrow(/not a valid Go package name/);
    await expect(env.writes.moveFile({ from: 'cmd', to: 'cmd' })).rejects.toThrow(/same path/);
  });

  it('refuses a directory without Go files', async () => {
    env = setup({ ...GO, 'docs/readme.txt': 'x\n' }, goLang);
    await expect(env.writes.moveFile({ from: 'docs', to: 'notes' })).rejects.toThrow(/Go packages only/);
  });
});

describe('organize_imports', () => {
  let env;
  afterEach(async () => {
    await env?.manager.shutdownAll();
    env?.co.cleanup();
  });

  it('applies the server\'s organize-imports edit', async () => {
    env = setup({ 'package.json': '{}', 'a.ts': 'import z from \'z\';\nimport a from \'a\';\nz(a);\n' });
    const dry = await env.writes.organizeImports({ file: 'a.ts' });
    expect(dry).toMatchObject({ operation: 'organize_imports', dryRun: true, totals: { files: 1, edits: 1 } });
    await env.writes.organizeImports({ file: 'a.ts', dryRun: false, planId: dry.planId, taskId: 't' });
    expect(env.read('a.ts')).toBe('import a from \'a\';\nimport z from \'z\';\nz(a);\n');
    expect(env.updates[0].addKnowledge[0].content).toBe('organize_imports: a.ts (1 edits)');
  });

  it('says when there is nothing to change', async () => {
    env = setup({ 'package.json': '{}', 'a.ts': 'import a from \'a\';\nimport z from \'z\';\n' });
    const r = await env.writes.organizeImports({ file: 'a.ts', dryRun: false });
    expect(r).toMatchObject({ changed: false, applied: false });
    expect(env.updates).toEqual([]);
  });
});

/**
 * rename_symbol and the shared write path (E-356 T:4164, DEC:258): plan,
 * dryRun, planId, safety refusals, atomic apply with rollback, and
 * recording changedFiles on the active task. Fake LSP; no real servers.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { CodeOps } from '../lib/code-ops/service.js';
import { CodeWrites } from '../lib/code-ops/writes.js';
import { LanguageServerManager } from '../lib/code-ops/server-manager.js';
import { LspConnection } from '../lib/code-ops/lsp-connection.js';
import { applyPlan, defaultIo, StaleError } from '../lib/code-ops/apply-plan.js';
import { applyTextEdits, buildPlan, normalizeWorkspaceEdit } from '../lib/code-ops/workspace-edit.js';
import { activeTaskId, WORKTREE_SESSION_FILENAME } from '../lib/code-ops/task-record.js';
import { WORKTREE_SESSION_FILENAME as WRITTEN_BY_SESSION } from '../lib/active-session.js';
import { fakeLanguage, git, makeCheckout, spawnWithEnv } from './code-ops-helpers.js';

function setup(files, { langEnv = {}, io } = {}) {
  const co = makeCheckout({ 'package.json': '{}', ...files });
  const lang = fakeLanguage({ env: langEnv });
  const manager = new LanguageServerManager({ spawnConnection: spawnWithEnv(LspConnection, lang.env) });
  const ops = new CodeOps({ manager, languages: [lang], cwd: () => co.root });
  const taskUpdates = [];
  const writes = new CodeWrites({
    ops,
    io,
    updateTask: async (args) => {
      taskUpdates.push(args);
      return { taskId: args.taskId };
    },
  });
  const gitDir = execFileSync('git', ['rev-parse', '--absolute-git-dir'], { cwd: co.root, encoding: 'utf8' }).trim();
  const setActiveTask = (taskId) => writeFileSync(path.join(gitDir, 'ezmodo-active-session.json'), JSON.stringify({ taskId }));
  const read = (rel) => readFileSync(path.join(co.root, rel), 'utf8');
  return { co, ops, writes, manager, taskUpdates, setActiveTask, read, gitDir };
}

const FILES = {
  'src/a.ts': 'export function foo() {}\n// foo in a comment is fine to the fake\n',
  'src/b.ts': 'import { foo } from \'./a\';\nfoo();\nfoo();\n',
};

describe('rename_symbol', () => {
  let env;
  afterEach(async () => {
    await env?.manager.shutdownAll();
    env?.co.cleanup();
  });

  it('defaults to a dryRun that writes nothing and returns the plan', async () => {
    env = setup(FILES);
    const r = await env.writes.renameSymbol({ file: 'src/a.ts', line: 1, column: 17, newName: 'bar' });
    expect(r).toMatchObject({ operation: 'rename_symbol', dryRun: true, applied: false, oldName: 'foo', newName: 'bar' });
    expect(r.totals).toEqual({ files: 2, edits: 5 });
    expect(r.files.map(({ path: p, insertions, deletions }) => [p, insertions, deletions]))
      .toEqual([['src/a.ts', 2, 2], ['src/b.ts', 3, 3]]);
    expect(r.planId).toMatch(/^[0-9a-f]{16}$/);
    expect(r.preview).toContain('-foo();');
    expect(r.preview).toContain('+bar();');
    expect(r.diffStat).toEqual({ files: 2, insertions: 5, deletions: 5 });
    expect(r.next).toContain(`planId:"${r.planId}"`);
    expect(env.read('src/b.ts')).toBe(FILES['src/b.ts']);
    expect(env.taskUpdates).toEqual([]);
  });

  it('applies the reviewed plan and records changedFiles on the active task', async () => {
    env = setup(FILES);
    env.setActiveTask('task-123');
    const dry = await env.writes.renameSymbol({ file: 'src/a.ts', symbol: 'foo', occurrence: 1, newName: 'bar' });
    const r = await env.writes.renameSymbol({
      file: 'src/a.ts', symbol: 'foo', occurrence: 1, newName: 'bar', dryRun: false, planId: dry.planId,
    });
    expect(r).toMatchObject({ applied: true, dryRun: false, planId: dry.planId });
    expect(env.read('src/b.ts')).toBe('import { bar } from \'./a\';\nbar();\nbar();\n');
    expect(env.read('src/a.ts')).toMatch(/^export function bar\(\)/);
    expect(r.task).toEqual({ recorded: true, taskId: 'task-123' });
    expect(env.taskUpdates).toEqual([{
      action: 'update',
      taskId: 'task-123',
      changedFiles: ['src/a.ts', 'src/b.ts'],
      addKnowledge: [{ type: 'context', content: expect.stringMatching(/^rename_symbol: foo → bar at src\/a\.ts:1:17: 2 files, 5 edits$/), tags: ['code-ops'] }],
    }]);
    expect(r.followUp).toMatch(/fake-build/);
    // No temp files left behind.
    expect(readdirSync(path.join(env.co.root, 'src')).sort()).toEqual(['a.ts', 'b.ts']);
  });

  it('refuses a real run whose planId no longer matches', async () => {
    env = setup(FILES);
    const dry = await env.writes.renameSymbol({ file: 'src/a.ts', line: 1, column: 17, newName: 'bar' });
    env.co.write('src/b.ts', 'import { foo } from \'./a\';\nfoo();\n');
    env.co.commit();
    await expect(env.writes.renameSymbol({
      file: 'src/a.ts', line: 1, column: 17, newName: 'bar', dryRun: false, planId: dry.planId,
    })).rejects.toThrow(/plan changed since the dryRun/);
    expect(env.read('src/a.ts')).toBe(FILES['src/a.ts']);
  });

  it('says when there is no active task, and points at report_untracked_work', async () => {
    env = setup(FILES);
    const r = await env.writes.renameSymbol({ file: 'src/a.ts', line: 1, column: 17, newName: 'bar', dryRun: false });
    expect(r.applied).toBe(true);
    expect(r.task.recorded).toBe(false);
    expect(r.task.note).toMatch(/report_untracked_work/);
  });

  it('uses an explicit taskId over the active session', async () => {
    env = setup(FILES);
    env.setActiveTask('active');
    const r = await env.writes.renameSymbol({ file: 'src/a.ts', line: 1, column: 17, newName: 'bar', dryRun: false, taskId: 'explicit' });
    expect(r.task.taskId).toBe('explicit');
  });

  it('refuses files with uncommitted changes unless force, on the dryRun too', async () => {
    env = setup(FILES);
    env.co.write('src/b.ts', `${FILES['src/b.ts']}// local edit\n`);
    await expect(env.writes.renameSymbol({ file: 'src/a.ts', line: 1, column: 17, newName: 'bar' }))
      .rejects.toThrow(/uncommitted changes: src\/b\.ts/);
    const r = await env.writes.renameSymbol({ file: 'src/a.ts', line: 1, column: 17, newName: 'bar', dryRun: false, force: true });
    expect(r.applied).toBe(true);
    expect(r.warnings.join(' ')).toMatch(/force: editing files with uncommitted changes/);
    expect(env.read('src/b.ts')).toContain('// local edit');
  });

  it('never edits a file with a merge conflict, even with force', async () => {
    env = setup({ 'src/a.ts': 'export function foo() {}\n', 'src/c.ts': 'foo;\nline\n' });
    const { root } = env.co;
    git(root, 'checkout', '-q', '-b', 'other');
    env.co.write('src/c.ts', 'foo;\nother\n');
    env.co.commit('other');
    git(root, 'checkout', '-q', 'main');
    env.co.write('src/c.ts', 'foo;\nmain\n');
    env.co.commit('main');
    try {
      git(root, 'merge', '-q', 'other');
    } catch {
      // the conflict is the point
    }
    env.co.write('src/c.ts', 'foo;\nresolved by hand but not marked\n');
    await expect(env.writes.renameSymbol({ file: 'src/a.ts', line: 1, column: 17, newName: 'bar', dryRun: false, force: true }))
      .rejects.toThrow(/merge conflicts/);
  });

  it('refuses edits to files git ignores', async () => {
    env = setup({ ...FILES, 'ignored/gen.ts': 'foo;\n' });
    await expect(env.writes.renameSymbol({ file: 'src/a.ts', line: 1, column: 17, newName: 'bar' }))
      .rejects.toThrow(/git ignores: ignored\/gen\.ts/);
  });

  it('refuses the whole edit when the server touches a file outside the root', async () => {
    env = setup(FILES, { langEnv: { FAKE_LSP_RENAME_OUTSIDE: '1' } });
    await expect(env.writes.renameSymbol({ file: 'src/a.ts', line: 1, column: 17, newName: 'bar' }))
      .rejects.toThrow(/outside the repository root; refusing all of it/);
  });

  it('rolls every file back when one write fails', async () => {
    let renames = 0;
    const io = {
      ...defaultIo,
      rename: (from, to) => {
        renames++;
        if (renames === 2) throw new Error('disk full');
        defaultIo.rename(from, to);
      },
    };
    env = setup(FILES, { io });
    await expect(env.writes.renameSymbol({ file: 'src/a.ts', line: 1, column: 17, newName: 'bar', dryRun: false }))
      .rejects.toThrow(/rolled back; nothing changed: disk full/);
    expect(env.read('src/a.ts')).toBe(FILES['src/a.ts']);
    expect(env.read('src/b.ts')).toBe(FILES['src/b.ts']);
    expect(readdirSync(path.join(env.co.root, 'src')).sort()).toEqual(['a.ts', 'b.ts']);
    expect(env.taskUpdates).toEqual([]);
  });

  it('rejects names that cannot be identifiers', async () => {
    env = setup(FILES);
    await expect(env.writes.renameSymbol({ file: 'src/a.ts', line: 1, column: 17, newName: 'two words' }))
      .rejects.toThrow(/newName/);
  });
});

describe('workspace edits and plans', () => {
  it('maps edits addressed to a renamed file back to its original path', () => {
    const root = '/repo';
    const n = normalizeWorkspaceEdit({
      documentChanges: [
        { kind: 'rename', oldUri: 'file:///repo/foo/a.go', newUri: 'file:///repo/bar/a.go' },
        { textDocument: { uri: 'file:///repo/bar/a.go', version: null }, edits: [{ range: { start: { line: 0, character: 8 }, end: { line: 0, character: 11 } }, newText: 'bar' }] },
        { kind: 'delete', uri: 'file:///repo/foo' },
      ],
    }, root);
    expect([...n.textEdits.keys()]).toEqual(['/repo/foo/a.go']);
    expect(n.fileOps).toEqual([
      { kind: 'rename', from: '/repo/foo/a.go', to: '/repo/bar/a.go' },
      { kind: 'delete', path: '/repo/foo' },
    ]);
  });

  it('refuses non-file URIs', () => {
    expect(() => normalizeWorkspaceEdit({ changes: { 'untitled:1': [] } }, '/repo')).toThrow(/non-file URI/);
  });

  it('applies edits against the original text, keeps CRLF, and refuses overlaps', () => {
    const text = 'a foo b\r\nfoo\r\n';
    const r = applyTextEdits(text, [
      { range: { start: { line: 1, character: 0 }, end: { line: 1, character: 3 } }, newText: 'bar' },
      { range: { start: { line: 0, character: 2 }, end: { line: 0, character: 5 } }, newText: 'bar' },
    ]);
    expect(r.text).toBe('a bar b\r\nbar\r\n');
    expect(() => applyTextEdits('abcdef', [
      { range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } }, newText: 'x' },
      { range: { start: { line: 0, character: 2 }, end: { line: 0, character: 4 } }, newText: 'y' },
    ])).toThrow(/overlapping/);
  });

  it('collects edits that do not replace what they should as suspect', () => {
    const normalized = normalizeWorkspaceEdit({ changes: { 'file:///repo/a.ts': [
      { range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } }, newText: 'bar' },
    ] } }, '/repo');
    const plan = buildPlan({ root: '/repo', normalized, readText: () => 'xyz\n', acceptEdit: (r) => r.oldText.includes('foo') });
    expect(plan.suspect).toEqual([{ path: 'a.ts', line: 1, oldText: 'xyz' }]);
  });
});

describe('applyPlan', () => {
  let co;
  afterEach(() => co?.cleanup());

  it('refuses when a file changed after the plan was computed', () => {
    co = makeCheckout({ 'a.ts': 'foo\n' });
    const abs = path.join(co.root, 'a.ts');
    const normalized = normalizeWorkspaceEdit({ changes: { [`file://${abs}`]: [
      { range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } }, newText: 'bar' },
    ] } }, co.root);
    const plan = buildPlan({ root: co.root, normalized, readText: (p) => readFileSync(p, 'utf8') });
    writeFileSync(abs, 'foo changed\n');
    expect(() => applyPlan(plan, { root: co.root })).toThrow(StaleError);
    expect(readFileSync(abs, 'utf8')).toBe('foo changed\n');
  });

  it('undoes moves and text edits when a move fails', () => {
    co = makeCheckout({ 'a.ts': 'foo\n', 'b.ts': 'x\n', 'c.ts': 'y\n' });
    const abs = path.join(co.root, 'a.ts');
    const normalized = normalizeWorkspaceEdit({ changes: { [`file://${abs}`]: [
      { range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } }, newText: 'bar' },
    ] } }, co.root);
    const plan = buildPlan({ root: co.root, normalized, readText: (p) => readFileSync(p, 'utf8') });
    let moves = 0;
    const io = { ...defaultIo, gitMove: (root, from, to) => { if (++moves === 2) throw new Error('boom'); defaultIo.gitMove(root, from, to); } };
    expect(() => applyPlan(plan, { root: co.root, io, moves: [{ from: 'b.ts', to: 'd/b.ts' }, { from: 'c.ts', to: 'd/c.ts' }] }))
      .toThrow(/rolled back/);
    expect(readFileSync(abs, 'utf8')).toBe('foo\n');
    expect(existsSync(path.join(co.root, 'b.ts'))).toBe(true);
    expect(existsSync(path.join(co.root, 'd/b.ts'))).toBe(false);
  });
});

describe('active task', () => {
  it('reads the same file lib/active-session.js writes', () => {
    expect(WORKTREE_SESSION_FILENAME).toBe(WRITTEN_BY_SESSION);
  });

  it('reads the per-worktree session file', () => {
    const co = makeCheckout({});
    const gitDir = path.join(co.root, '.git');
    expect(activeTaskId(gitDir)).toBeNull();
    writeFileSync(path.join(gitDir, 'ezmodo-active-session.json'), '{"taskId":"t1"}');
    expect(activeTaskId(gitDir)).toBe('t1');
    co.cleanup();
  });
});

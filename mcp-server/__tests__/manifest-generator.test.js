import { jest, describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import { execFileSync } from 'child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

// T:5012: the context-manifest generator bundled with the MCP server, and the
// rebuild_manifest start/full flow on top of it (words from D:239).
const {
  generateManifest,
  listManifestFiles,
  updateManifest,
  parseNameStatus,
  TooManyFilesError,
  STATIC_ENRICHMENT,
} = await import('../lib/manifest-generator/index.js');
const {
  scanAndUpload,
  manifestExistsMessage,
  tooManyFilesMessage,
  NOT_A_CHECKOUT_MESSAGE,
  GENERATOR_ID,
} = await import('../lib/manifest-rebuild.js');

function write(root, rel, content) {
  mkdirSync(join(root, rel, '..'), { recursive: true });
  writeFileSync(join(root, rel), content);
}

function git(root, ...args) {
  execFileSync('git', args, { cwd: root, stdio: 'ignore' });
}

let root;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'manifest-gen-'));
  git(root, 'init', '-q');
  write(root, 'src/a.ts', '/**\n * Parses incoming webhook payloads for the billing service.\n */\nimport { b } from "./b"\n' +
    'export const a = b\n');
  write(root, 'src/b.ts', 'export function b() { return 1 }\n');
  write(root, 'src/plain.ts', 'const x = 1\n');
  write(root, 'README.md', '# Demo project\n');
  write(root, 'logo.png', 'not really a png');
  write(root, 'node_modules/dep/index.js', 'module.exports = 1\n');
  write(root, '.ezmodo/config.json', JSON.stringify({ projectId: 'proj-1', projectName: 'Demo' }));
  write(root, '.claude/settings.json', '{}');
  git(root, 'add', '-f', 'src', 'README.md', 'logo.png', 'node_modules', '.ezmodo', '.claude');
  write(root, 'src/untracked.ts', '// Not added to git, so not in a team manifest.\nexport const u = 1\n');
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('listManifestFiles', () => {
  it('lists tracked files in the default scope, skipping binaries, vendored and dot-dirs', () => {
    const { files, scope } = listManifestFiles(root);
    expect(scope).toBe('default');
    expect(files.map(f => f.relativePath)).toEqual([
      '.ezmodo/config.json', 'README.md', 'src/a.ts', 'src/b.ts', 'src/plain.ts',
    ]);
  });

  it('adds untracked files only when asked', () => {
    const { files } = listManifestFiles(root, { includeUntracked: true });
    expect(files.map(f => f.relativePath)).toContain('src/untracked.ts');
  });

  it('follows include/exclude in .ezmodo/manifest/config.json', () => {
    write(root, '.ezmodo/manifest/config.json', JSON.stringify({ include: ['src/**/*.ts'], exclude: ['src/plain.ts'] }));
    try {
      const { files, scope } = listManifestFiles(root);
      expect(scope).toBe('config');
      expect(files.map(f => f.relativePath)).toEqual(['src/a.ts', 'src/b.ts']);
    } finally {
      rmSync(join(root, '.ezmodo/manifest'), { recursive: true, force: true });
    }
  });
});

describe('generateManifest', () => {
  it('builds entries with dependencies, static first-pass summaries and no fallback text', () => {
    const { manifest, stats } = generateManifest(root, { now: '2026-12-21T00:00:00.000Z', projectName: 'Demo' });
    const byPath = Object.fromEntries(manifest.entries.map(e => [e.path, e]));

    expect(byPath['src/a.ts'].summary).toBe('Parses incoming webhook payloads for the billing service.');
    expect(byPath['src/a.ts'].enrichment_method).toBe(STATIC_ENRICHMENT);
    expect(byPath['src/a.ts'].dependencies).toEqual(['src/b.ts']);
    expect(byPath['src/a.ts'].language).toBe('typescript');

    // Nothing in plain.ts (or the JSON config) says what it does: no summary,
    // so needsSummary lists it.
    expect(byPath['src/plain.ts'].summary).toBe('');
    expect(byPath['src/plain.ts'].enrichment_method).toBeUndefined();

    expect(manifest.metadata).toMatchObject({ projectName: 'Demo', entryCount: 5, generatedAt: '2026-12-21T00:00:00.000Z' });
    expect(stats).toEqual({ entries: 5, withFirstPassSummary: 3, withoutSummary: 2, dependencies: 1 });
  });

  it('refuses more files than a manifest holds', () => {
    expect(() => generateManifest(root, { maxEntries: 2 })).toThrow(TooManyFilesError);
  });
});

describe('updateManifest', () => {
  it('re-analyses target paths and keeps a summary someone wrote', () => {
    const { manifest } = generateManifest(root, { now: '2026-12-21T00:00:00.000Z' });
    const plain = manifest.entries.find(e => e.path === 'src/plain.ts');
    plain.summary = 'Holds the one constant.';
    plain.enrichment_method = 'llm';
    const a = manifest.entries.find(e => e.path === 'src/a.ts');
    a.summary = 'stale first pass';

    const { manifest: next, counts } = updateManifest(root, manifest, { paths: ['src'], now: '2026-12-22T00:00:00.000Z' });
    const byPath = Object.fromEntries(next.entries.map(e => [e.path, e]));
    expect(byPath['src/plain.ts'].summary).toBe('Holds the one constant.');
    expect(byPath['src/a.ts'].summary).toBe('Parses incoming webhook payloads for the billing service.');
    expect(byPath['src/untracked.ts']).toBeDefined(); // incremental covers the working tree
    expect(counts.updated).toBe(4);
    expect(next.metadata.generatedAt).toBe('2026-12-22T00:00:00.000Z');
  });

  it('parses git name-status, renames and copies included', () => {
    expect(parseNameStatus('M\ta.ts\nD\tb.ts\nR100\tc.ts\td.ts\nC75\te.ts\tf.ts\nA\tg.ts\n')).toEqual({
      changed: ['a.ts', 'f.ts', 'g.ts'],
      deleted: ['b.ts'],
      renamed: [{ from: 'c.ts', to: 'd.ts' }],
    });
  });
});

describe('scanAndUpload (rebuild_manifest start and full)', () => {
  const config = { projectId: 'proj-1', projectName: 'Demo' };

  it('starts a manifest: checks there is none, scans with the bundled generator and uploads it', async () => {
    const callApi = jest.fn(async (endpoint) => (
      endpoint === 'mcpGetManifestStatus' ? { exists: false } : { entriesWritten: 5, entriesDeleted: 0 }
    ));
    const result = await scanAndUpload({ mode: 'start', root, config, isGitRoot: true, branch: 'main' }, { callApi });

    expect(result).toEqual({
      success: true,
      mode: 'start',
      entriesUploaded: 5,
      withFirstPassSummary: 3,
      withoutSummary: 2,
      dependencies: 1,
      scope: 'default (no .ezmodo/manifest/config.json)',
      generator: GENERATOR_ID,
      note: 'Started the manifest from the 5 files git tracks here. Summaries marked first-pass were read from ' +
        'the code\'s own comments; write a better one with update_manifest_entries when you change a file, and ' +
        'link_commit will list those files in needsSummary.',
      _source: 'remote',
    });
    const [, upload] = callApi.mock.calls.find(([endpoint]) => endpoint === 'mcpUploadManifest');
    expect(upload).toMatchObject({ projectId: 'proj-1', mode: 'start', branch: 'main' });
    expect(upload.entries).toHaveLength(5);
    expect(upload.metadata).toMatchObject({ generator: GENERATOR_ID, projectName: 'Demo', entryCount: 5 });
  });

  it('refuses when the project already has a manifest (C1), without scanning or uploading', async () => {
    const run = jest.fn();
    const callApi = jest.fn(async () => ({
      exists: true, entryCount: 1198, generator: 'ezmodo-desktop-manifest@1.0.0', uploadedAt: '2026-12-01T10:00:00Z',
    }));
    const result = await scanAndUpload({ mode: 'start', root, config, isGitRoot: true }, { callApi, run });
    expect(result.success).toBe(false);
    expect(result.error).toBe('This project already has a manifest (1,198 files, uploaded 2026-12-01 by ' +
      'ezmodo-desktop-manifest@1.0.0). start only creates a first one; link_commit keeps it current. To replace ' +
      'it with a fresh scan use mode:"full", which needs a workspace admin.');
    expect(run).not.toHaveBeenCalled();
    expect(callApi).toHaveBeenCalledTimes(1);
  });

  it('refuses outside a git checkout linked to a project (C2)', async () => {
    const callApi = jest.fn();
    for (const params of [
      { root: null, config, isGitRoot: false },
      { root, config: null, isGitRoot: true },
      { root, config, isGitRoot: false },
    ]) {
      const result = await scanAndUpload({ mode: 'start', ...params }, { callApi });
      expect(result).toMatchObject({ success: false, error: NOT_A_CHECKOUT_MESSAGE });
    }
    expect(callApi).not.toHaveBeenCalled();
    expect(NOT_A_CHECKOUT_MESSAGE).toBe('rebuild_manifest start scans the files git tracks, and this directory is ' +
      'not a git checkout linked to an ezmodo project (.ezmodo/config.json). Run it from the repository\'s root.');
  });

  it('refuses too many files (C3) with the generator\'s count', async () => {
    const run = jest.fn(async () => {
      const err = new Error('exit 1');
      err.stdout = JSON.stringify({ ok: false, code: 'too_many_files', count: 31402, max: 20000, error: 'x' });
      throw err;
    });
    const callApi = jest.fn(async () => ({ exists: false }));
    const result = await scanAndUpload({ mode: 'start', root, config, isGitRoot: true }, { callApi, run });
    expect(result.error).toBe('This checkout has 31,402 files in scope, over the 20,000 a manifest holds. Narrow ' +
      'it with include/exclude in .ezmodo/manifest/config.json and run start again.');
    expect(tooManyFilesMessage(31402)).toBe(result.error);
    expect(callApi.mock.calls.map(([e]) => e)).not.toContain('mcpUploadManifest');
  });

  it('passes the API\'s refusal through, as for full without admin (C4)', async () => {
    const c4 = 'Replacing a project\'s manifest needs a workspace admin or owner. link_commit and ' +
      'update_manifest_entries keep the existing one current without it.';
    const callApi = jest.fn(async () => { throw new Error(c4); });
    const result = await scanAndUpload({ mode: 'full', root, config, isGitRoot: true }, { callApi });
    expect(result).toMatchObject({ success: false, mode: 'full', error: c4 });
    // full never asks for the status first: replacing is the point.
    expect(callApi.mock.calls.map(([e]) => e)).toEqual(['mcpUploadManifest']);
  });

  it('full also rewrites a local manifest file when the checkout has one', async () => {
    const local = join(root, 'local-manifest.json');
    writeFileSync(local, '{}');
    const callApi = jest.fn(async () => ({ entriesWritten: 5, entriesDeleted: 2 }));
    const result = await scanAndUpload(
      { mode: 'full', root, config, isGitRoot: true, localManifestPath: local }, { callApi });
    expect(result).toMatchObject({ success: true, mode: 'full', entriesUploaded: 5, entriesRemoved: 2 });
    expect(JSON.parse(readFileSync(local, 'utf-8')).entries).toHaveLength(5);
    rmSync(local);
  });

  it('formats C1 without the details it does not have', () => {
    expect(manifestExistsMessage({ exists: true })).toMatch(/^This project already has a manifest\. start only/);
  });
});

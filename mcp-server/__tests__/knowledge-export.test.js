import { jest } from '@jest/globals';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

// E:363 T:4207: export_knowledge writes the OKF bundle into the checkout and
// never overwrites a file the person edited; over the remote connector (no
// .ezmodo) it asks for counts only and hands back the zip's link.
let tmp;
let hasCheckout = true;
const mockFindConfigPath = jest.fn(async () => (hasCheckout ? path.join(tmp, '.ezmodo', 'config.json') : null));
const mockReadConfig = jest.fn(async () => (hasCheckout ? { projectId: 'p-local' } : null));
jest.unstable_mockModule('../lib/local-cache.js', () => ({
  findConfigPath: mockFindConfigPath,
  readConfig: mockReadConfig,
}));
const mockCallEzmodoAPI = jest.fn();
jest.unstable_mockModule('../lib/http-client.js', () => ({ callEzmodoAPI: mockCallEzmodoAPI }));
jest.unstable_mockModule('../lib/logger.js', () => ({
  getLogger: () => ({ info() {}, warn() {}, debug() {}, error() {} }),
}));

const { exportKnowledge } = await import('../handlers/knowledge.js');
const { isSafeBundlePath, MANIFEST_FILE } = await import('../lib/knowledge-files.js');
const { KNOWLEDGE_TOOLS } = await import('../tools/knowledge.js');
const { ENDPOINT_MAP } = await import('../config/endpoint-map.js');
const { REMOTE_SAFE_TOOLS } = await import('../lib/remote-tools.js');
const { READ_ONLY_TOOLS } = await import('../lib/tool-annotations.js');

const bundle = (files) => ({
  projectId: 'p-local', projectSlug: 'ezmodo', okfVersion: '0.2', downloadPath: '/api/v1/projects/p-local/export/okf',
  counts: { features: 1, files: files.length }, truncated: [], files,
});

const v1 = [
  { path: 'index.md', content: '# Index\n' },
  { path: 'features/push.md', content: '---\ntype: "Feature"\n---\nv1\n' },
  { path: 'facts/port.md', content: '---\ntype: "Fact"\n---\n8787\n' },
];

const dir = () => path.join(tmp, '.ezmodo', 'knowledge', 'ezmodo');
const read = (rel) => fs.readFile(path.join(dir(), rel), 'utf-8');
const exists = (rel) => fs.access(path.join(dir(), rel)).then(() => true, () => false);

beforeEach(async () => {
  hasCheckout = true;
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'knowledge-export-'));
  await fs.mkdir(path.join(tmp, '.ezmodo'), { recursive: true });
});
afterEach(async () => {
  jest.clearAllMocks();
  await fs.rm(tmp, { recursive: true, force: true });
});

describe('export_knowledge in a checkout', () => {
  it('writes the bundle under .ezmodo/knowledge/<slug>/, gitignored, and returns paths not contents', async () => {
    mockCallEzmodoAPI.mockResolvedValue(bundle(v1));
    const res = await exportKnowledge({});
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpExportKnowledge', { projectId: 'p-local' });
    expect(res.dir).toBe(dir());
    expect(res.written).toBe(3);
    expect(res.files).toBeUndefined();
    expect(await read('features/push.md')).toContain('v1');
    expect(await read('.gitignore')).toContain('*');
    const manifest = JSON.parse(await read(MANIFEST_FILE));
    expect(Object.keys(manifest.hashes)).toEqual(['facts/port.md', 'features/push.md', 'index.md']);
  });

  it('re-exports only what changed, keeps local edits, and removes what EzModo no longer has', async () => {
    mockCallEzmodoAPI.mockResolvedValue(bundle(v1));
    await exportKnowledge({});
    await fs.writeFile(path.join(dir(), 'index.md'), '# My notes\n');

    const v2 = [
      { path: 'index.md', content: '# Index v2\n' },
      { path: 'features/push.md', content: '---\ntype: "Feature"\n---\nv2\n' },
    ];
    mockCallEzmodoAPI.mockResolvedValue(bundle(v2));
    const res = await exportKnowledge({});
    expect(res.localChanges).toEqual(['index.md']);
    expect(res.removed).toEqual(['facts/port.md']);
    expect(await read('index.md')).toBe('# My notes\n');
    expect(await read('features/push.md')).toContain('v2');
    expect(await exists('facts/port.md')).toBe(false);
    expect(res.message).toMatch(/overwrite:true/);

    // Still edited on the next export; overwrite replaces it.
    const again = await exportKnowledge({});
    expect(again.localChanges).toEqual(['index.md']);
    expect(again.unchanged).toBe(1);
    const forced = await exportKnowledge({ overwrite: true });
    expect(forced.localChanges).toEqual([]);
    expect(await read('index.md')).toBe('# Index v2\n');
  });

  it('never overwrites a file it did not write', async () => {
    await fs.mkdir(path.join(dir(), 'facts'), { recursive: true });
    await fs.writeFile(path.join(dir(), 'facts/port.md'), 'mine');
    mockCallEzmodoAPI.mockResolvedValue(bundle(v1));
    const res = await exportKnowledge({});
    expect(res.localChanges).toEqual(['facts/port.md']);
    expect(await read('facts/port.md')).toBe('mine');
  });

  it('refuses a path that would escape the bundle', async () => {
    mockCallEzmodoAPI.mockResolvedValue(bundle([{ path: '../../.bashrc.md', content: 'x' }]));
    await expect(exportKnowledge({})).rejects.toThrow(/Refusing/);
    for (const bad of ['/etc/x.md', 'a/../b.md', 'a\\b.md', '.hidden/x.md', 'x.txt', '']) {
      expect(isSafeBundlePath(bad)).toBe(false);
    }
    expect(isSafeBundlePath('how-it-works/push.md')).toBe(true);
  });
});

describe('export_knowledge over the remote connector', () => {
  it('asks for counts only and returns the download link', async () => {
    hasCheckout = false;
    mockCallEzmodoAPI.mockResolvedValue({
      projectId: 'p9', okfVersion: '0.2', counts: { features: 4 }, truncated: [],
      downloadPath: '/api/v1/projects/p9/export/okf',
    });
    const res = await exportKnowledge({ projectId: 'p9' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpExportKnowledge', { projectId: 'p9', summary: 'true' });
    expect(res.counts).toEqual({ features: 4 });
    expect(res.downloadUrl).toMatch(/\/api\/v1\/projects\/p9\/export\/okf$/);
    expect(res.files).toBeUndefined();
  });

  it('needs a projectId when there is no checkout to default it from', async () => {
    hasCheckout = false;
    await expect(exportKnowledge({})).rejects.toThrow(/projectId/);
    expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
  });
});

describe('export_knowledge surface', () => {
  it('is defined, mapped to the API route, served remotely and read-only', () => {
    const tool = KNOWLEDGE_TOOLS.find((t) => t.name === 'export_knowledge');
    expect(tool).toBeDefined();
    expect(Object.keys(tool.inputSchema.properties).sort()).toEqual(['overwrite', 'projectId']);
    expect(ENDPOINT_MAP.mcpExportKnowledge).toEqual({ route: 'mcp/v1/export/okf', method: 'GET' });
    expect(REMOTE_SAFE_TOOLS).toContain('export_knowledge');
    expect(READ_ONLY_TOOLS.has('export_knowledge')).toBe(true);
  });
});

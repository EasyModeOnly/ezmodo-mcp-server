import { jest, describe, it, expect } from '@jest/globals';

// E-297: target_paths was joined into a shell string, so
// ["x; touch /tmp/marker; #"] ran under the user's shell. Since T:5012 the
// generator is bundled and runs as `node cli.js`, still as an argv array.
const { generatorCommand, validateTargetPaths, GENERATOR_CLI } = await import('../lib/manifest-rebuild.js');

describe('rebuild_manifest command (E-297, T:5012)', () => {
  it('is node and an argv array running the bundled generator, never a shell string', () => {
    expect(generatorCommand('update', { root: '/repo', manifest: '/repo/m.json', paths: ['web/src', 'api'] })).toEqual({
      file: process.execPath,
      args: [GENERATOR_CLI, 'update', '--root', '/repo', '--manifest', '/repo/m.json', '--paths', 'web/src,api'],
    });
    const generate = generatorCommand('generate', { root: '/repo', out: '/tmp/x.json', projectName: 'Demo' });
    expect(generate.file).toBe(process.execPath);
    expect(generate.args.slice(0, 6)).toEqual([GENERATOR_CLI, 'generate', '--root', '/repo', '--out', '/tmp/x.json']);
    expect(generate.args).toEqual(expect.arrayContaining(['--max-entries', '20000', '--project-name', 'Demo']));
    expect(GENERATOR_CLI).toMatch(/manifest-generator[\\/]cli\.js$/);
  });

  it('passes shell metacharacters as one literal argument', () => {
    const { args } = generatorCommand('update', { root: '/r', manifest: '/r/m', paths: ['x; touch /tmp/marker; #'] });
    expect(args.at(-1)).toBe('x; touch /tmp/marker; #');
  });

  it.each(['-rf', '--paths=/', '../etc', 'a/../../b', '/abs/path', 'a,b', '', 'a\0b'])(
    'refuses %j', (p) => {
      expect(() => validateTargetPaths([p])).toThrow('not a repo-relative path');
    },
  );

  it('rebuildManifest never spawns for a refused path', async () => {
    const { rebuildManifest } = await import('../handlers/context-manifest.js');
    const run = jest.fn();
    const result = await rebuildManifest({ target_paths: ['-rf'] }, run);
    expect(run).not.toHaveBeenCalled();
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/not a repo-relative path/);
  });

  it('refuses an unknown mode, including the retired "enriched"', async () => {
    const { rebuildManifest } = await import('../handlers/context-manifest.js');
    const run = jest.fn();
    const result = await rebuildManifest({ mode: 'enriched' }, run);
    expect(run).not.toHaveBeenCalled();
    expect(result).toMatchObject({ success: false, error: expect.stringContaining('"start"') });
  });

  it('refuses target_paths with start and full: they scan the whole checkout', async () => {
    const { rebuildManifest } = await import('../handlers/context-manifest.js');
    const run = jest.fn();
    const result = await rebuildManifest({ mode: 'start', target_paths: ['web'] }, run);
    expect(run).not.toHaveBeenCalled();
    expect(result.error).toMatch(/incremental" only/);
  });
});

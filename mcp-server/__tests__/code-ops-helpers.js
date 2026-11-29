/**
 * Shared setup for the code-ops tests: a throwaway git checkout and a fake
 * language that runs __tests__/fixtures/fake-lsp.mjs instead of a real server.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findUp } from '../lib/code-ops/languages.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FAKE_LSP = path.join(HERE, 'fixtures', 'fake-lsp.mjs');

export function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/**
 * A git repo with `.ezmodo/config.json` and the given files, all committed.
 * Returns { root, cleanup, write, commit }.
 */
export function makeCheckout(files = {}, { ezmodo = true, initGit = true } = {}) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'codeops-')));
  const write = (rel, content) => {
    const abs = path.join(root, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content);
    return abs;
  };
  if (ezmodo) write('.ezmodo/config.json', '{"projectId":"p1"}\n');
  for (const [rel, content] of Object.entries(files)) write(rel, content);
  if (initGit) {
    git(root, 'init', '-q', '-b', 'main');
    git(root, 'config', 'user.email', 'test@example.com');
    git(root, 'config', 'user.name', 'Test');
    git(root, 'config', 'commit.gpgsign', 'false');
    writeFileSync(path.join(root, '.gitignore'), '.ezmodo/\nignored/\nnode_modules/\n');
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'init');
  }
  return {
    root,
    write,
    commit: (msg = 'change') => {
      git(root, 'add', '-A');
      if (git(root, 'status', '--porcelain').trim() === '') return;
      git(root, 'commit', '-q', '-m', msg);
    },
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

/** A language object backed by the fake LSP, shaped like those in lib/code-ops/languages.js. */
export function fakeLanguage({ ext = '.ts', env = {}, prerequisites = () => [], marker = 'package.json', id = 'fake' } = {}) {
  return {
    id,
    name: 'Fake',
    extensions: [ext],
    languageIdFor: () => 'fake',
    projectFolder(dir, root) {
      const folder = findUp(dir, root, (d) => existsSync(path.join(d, marker)));
      return folder ? { folder, projectKind: 'configured' } : null;
    },
    missingProjectMessage: `no ${marker}`,
    resolveServer: () => ({ command: process.execPath, args: [FAKE_LSP] }),
    prerequisites,
    initializationOptions: () => ({}),
    followUp: (rel) => `cd ${rel || '.'} && fake-build`,
    env: { FAKE_LSP_EXT: ext, ...env },
  };
}

/** Spawn a fake LSP connection with the language's env merged in. */
export function spawnWithEnv(LspConnection, extraEnv) {
  return (cmd, args, opts) => LspConnection.spawn(cmd, args, { ...opts, env: { ...opts?.env, ...extraEnv } });
}

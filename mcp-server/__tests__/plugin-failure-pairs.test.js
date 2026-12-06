/**
 * Fact proposals from repeated failures (E:363 T:4205): a failed command, a
 * working variant later in the same session, the pair persisted per repo,
 * and one proposal once three distinct sessions agree. Command lines only;
 * nothing that looks like a secret.
 */

import { execFileSync, spawnSync } from 'child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import {
  PROPOSE_AFTER,
  isVariant,
  noteFailure,
  noteSuccess,
  proposedFact,
  recordableCommand,
} from '../../plugins/ezmodo/hooks/failure-pairs-core.js';

const HOOK = resolve(dirname(fileURLToPath(import.meta.url)), '../../plugins/ezmodo/hooks/failure-pairs.js');

describe('recordableCommand', () => {
  it('keeps ordinary commands, whitespace collapsed', () => {
    expect(recordableCommand('  tsc   --noEmit ')).toBe('tsc --noEmit');
    expect(recordableCommand('cd /home/dev/worktrees/ezmodo-plugin-knowledge-long-name && npm test'))
      .toBe('cd /home/dev/worktrees/ezmodo-plugin-knowledge-long-name && npm test');
  });

  it.each([
    'API_KEY=abc npm run deploy',
    'GITHUB_TOKEN=x gh pr list',
    'DB_PASSWORD=hunter2 psql',
    '$env:EZMODO_API_KEY=x; node a.js',
    'mysql -u root -phunter2',
    'psql --password secret',
    'ezmodo login --token=abc',
    'curl -H "Authorization: Bearer abc" https://x',
    'git clone https://me:hunter2@github.com/x/y',
    // Split so no Stripe-key literal is in the tree: GitHub push protection
    // rejects the public mirror push otherwise (T:4393).
    'echo sk_' + 'live_51Hx0aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789',
    'cat <<EOF\nsecret\nEOF',
    'x'.repeat(301),
    '',
  ])('refuses %s', (command) => {
    expect(recordableCommand(command)).toBeNull();
  });
});

describe('isVariant', () => {
  it('pairs a command with a wrapper or extra flag that still runs it', () => {
    expect(isVariant('tsc --noEmit', 'npx tsc --noEmit')).toBe(true);
    expect(isVariant('tsc', 'npx tsc')).toBe(true);
    expect(isVariant('pytest', 'python -m pytest')).toBe(false); // half the words: 1/3
    expect(isVariant('pytest -q', 'python -m pytest -q')).toBe(true);
  });

  it('does not pair unrelated or identical commands', () => {
    expect(isVariant('npm test', 'npm test')).toBe(false);
    expect(isVariant('npm test', 'git status')).toBe(false);
    expect(isVariant('tsc', 'npx eslint . --fix --max-warnings 0')).toBe(false);
  });
});

describe('noteSuccess', () => {
  const session = (store, id) => {
    const pending = noteFailure([], 'tsc --noEmit');
    return noteSuccess({ pending, store, command: 'npx tsc --noEmit', sessionId: id });
  };

  it('proposes once, at the third distinct session, never on repeats in one session', () => {
    let store = null;
    const said = [];
    for (const id of ['s1', 's1', 's2', 's3', 's4']) {
      const r = session(store, id);
      store = r.store;
      said.push(r.messages.length);
    }
    expect(PROPOSE_AFTER).toBe(3);
    expect(said).toEqual([0, 0, 0, 1, 0]);
    const [pair] = Object.values(store.pairs);
    expect(pair).toMatchObject({ failed: 'tsc --noEmit', worked: 'npx tsc --noEmit', proposed: true });
    expect(pair.sessions).toEqual(['s1', 's2', 's3', 's4']);
  });

  it('counts a session where the failing command just worked against the pair', () => {
    let store = session(null, 's1').store;
    store = session(store, 's2').store;
    store = noteSuccess({ pending: [], store, command: 'tsc --noEmit', sessionId: 's9' }).store;
    const r = session(store, 's3');
    expect(r.messages).toEqual([]); // 3 seen - 1 against
    expect(session(r.store, 's4').messages).toHaveLength(1);
  });

  it('asks once to contradict a fact it proposed when the failing command later works', () => {
    let store = null;
    for (const id of ['s1', 's2', 's3']) store = session(store, id).store;
    const r = noteSuccess({ pending: [], store, command: 'tsc --noEmit', sessionId: 's8' });
    expect(r.messages.join('\n')).toContain('manage_fact action:"contradict"');
    expect(noteSuccess({ pending: [], store: r.store, command: 'tsc --noEmit', sessionId: 's9' }).messages)
      .toEqual([]);
  });

  it('proposes an unverified fact naming both commands', () => {
    const fact = proposedFact({ failed: 'tsc', worked: 'npx tsc', sessions: ['a', 'b', 'c'] });
    expect(fact.title).toBe('Use npx tsc rather than tsc');
    expect(fact.content).toMatch(/unverified/);
  });
});

describe('failure-pairs, end to end', () => {
  let root;
  let repo;
  let runtime;
  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'ezmodo-pairs-')));
    runtime = join(root, 'runtime');
    mkdirSync(runtime, { mode: 0o700 });
    repo = join(root, 'repo');
    mkdirSync(join(repo, '.ezmodo'), { recursive: true });
    writeFileSync(join(repo, '.ezmodo', 'config.json'), '{}');
    execFileSync('git', ['init', '-q'], { cwd: repo, stdio: 'ignore' });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const run = (payload) => {
    const r = spawnSync('node', [HOOK], {
      input: JSON.stringify(payload),
      encoding: 'utf-8',
      env: { ...process.env, XDG_RUNTIME_DIR: runtime },
      timeout: 20_000,
    });
    expect(r.status).toBe(0);
    return r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput : null;
  };
  const failed = (session, command = 'tsc --noEmit') => run({
    cwd: repo, session_id: session, hook_event_name: 'PostToolUseFailure', tool_name: 'Bash',
    tool_input: { command }, error: 'Exit code 127\ntsc: command not found',
  });
  const worked = (session, command = 'npx tsc --noEmit') => run({
    cwd: repo, session_id: session, hook_event_name: 'PostToolUse', tool_name: 'Bash',
    tool_input: { command }, tool_response: { stdout: 'secret output', stderr: '', interrupted: false },
  });

  it('proposes after three sessions and stores only command lines, in the git dir', () => {
    for (const s of ['a', 'b']) {
      expect(failed(s)).toBeNull();
      expect(worked(s)).toBeNull();
    }
    failed('c');
    const out = worked('c');
    expect(out.hookEventName).toBe('PostToolUse');
    expect(out.additionalContext).toContain('manage_fact action:"create"');
    expect(out.additionalContext).toContain('npx tsc --noEmit');

    const file = join(repo, '.git', 'ezmodo', 'failure-pairs.json');
    const stored = readFileSync(file, 'utf-8');
    expect(stored).not.toContain('secret output');
    expect(stored).not.toContain('command not found');
    expect(existsSync(join(repo, '.ezmodo', 'failure-pairs.json'))).toBe(false);
  });

  it('never records a secret-bearing command, and is silent outside a tracked repo', () => {
    for (const s of ['a', 'b', 'c']) {
      failed(s, 'TOKEN=x tsc');
      expect(worked(s, 'TOKEN=x npx tsc')).toBeNull();
    }
    expect(existsSync(join(repo, '.git', 'ezmodo', 'failure-pairs.json'))).toBe(false);
    expect(run({ cwd: root, session_id: 'z', hook_event_name: 'PostToolUse', tool_name: 'Bash',
      tool_input: { command: 'ls' } })).toBeNull();
  });
});

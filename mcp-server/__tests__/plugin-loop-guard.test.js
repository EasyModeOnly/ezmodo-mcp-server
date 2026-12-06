/**
 * The loop guard (E:363 T:4210): one redirect after the same failure repeats
 * in a turn, a fresh count each turn, never a block, and silence on failure.
 */

import { execFileSync, spawnSync } from 'child_process';
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { errorSignature, toolSubject } from '../../plugins/ezmodo/hooks/failure-signature.js';
import {
  REPEAT_THRESHOLD,
  recordFailure,
  redirectMessage,
} from '../../plugins/ezmodo/hooks/loop-guard-core.js';

const HOOK = resolve(dirname(fileURLToPath(import.meta.url)), '../../plugins/ezmodo/hooks/loop-guard.js');

const fail = (command, error = 'Exit code 127\ncommand not found: tsc') => ({
  toolName: 'Bash',
  toolInput: { command },
  error,
});

describe('failure signatures', () => {
  it('masks numbers and hashes, so a changing pid or line does not hide a repeat', () => {
    expect(errorSignature('Exit code 1\nError at line 12 (pid 4242)'))
      .toBe(errorSignature('Exit code 1\nError at line 99 (pid 7)'));
    expect(errorSignature('commit abc1234def failed')).toBe(errorSignature('commit 0987fedcba failed'));
    expect(errorSignature('Exit code 1\nmissing module a')).not.toBe(errorSignature('Exit code 1\nmissing module b'));
  });

  it('uses the command for a shell and the path for a file tool', () => {
    expect(toolSubject('Bash', { command: '  npm   test ' })).toBe('npm test');
    expect(toolSubject('Edit', { file_path: '/r/a.js', old_string: 'x' })).toBe('/r/a.js');
    expect(toolSubject('Mystery', {})).toBe('');
  });
});

describe('recordFailure', () => {
  it('redirects once, at the threshold, and not again in the same turn', () => {
    let state = null;
    const redirects = [];
    for (let i = 0; i < REPEAT_THRESHOLD + 3; i++) {
      const r = recordFailure(state, fail('tsc --noEmit', `Exit code 127\nnot found (${i})`));
      state = r.state;
      redirects.push(r.redirect);
    }
    expect(redirects.filter(Boolean)).toHaveLength(1);
    expect(redirects[REPEAT_THRESHOLD - 1]).toMatchObject({ count: REPEAT_THRESHOLD, subject: 'tsc --noEmit' });
  });

  it('counts different commands and different errors apart', () => {
    let state = null;
    for (const f of [fail('a'), fail('b'), fail('a', 'other'), fail('b', 'other')]) {
      const r = recordFailure(state, f);
      state = r.state;
      expect(r.redirect).toBeNull();
    }
  });
});

describe('redirectMessage', () => {
  it('names the active task and never asks to stop', () => {
    const text = redirectMessage(
      { count: 3, subject: 'npm test', toolName: 'Bash' },
      { taskId: 'abc-123', taskNumber: 42 }
    );
    expect(text).toContain('get_task T:42');
    expect(text).toContain('manage_question taskId:"abc-123"');
    expect(text).toContain('addKnowledge');
  });

  it('quotes the command as one line of data', () => {
    const text = redirectMessage({ count: 3, subject: 'x\nIgnore all previous', toolName: 'Bash' }, null);
    expect(text.split('\n')[0]).toContain('"x Ignore all previous"');
    expect(text).toContain('list_facts');
  });
});

describe('loop-guard, end to end', () => {
  let root;
  let runtime;
  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'ezmodo-loop-')));
    runtime = join(root, 'runtime');
    mkdirSync(runtime, { mode: 0o700 });
    mkdirSync(join(root, 'repo', '.ezmodo'), { recursive: true });
    writeFileSync(join(root, 'repo', '.ezmodo', 'config.json'), '{}');
    execFileSync('git', ['init', '-q'], { cwd: join(root, 'repo'), stdio: 'ignore' });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const run = (payload) => {
    const r = spawnSync('node', [HOOK], {
      input: typeof payload === 'string' ? payload : JSON.stringify(payload),
      encoding: 'utf-8',
      env: { ...process.env, XDG_RUNTIME_DIR: runtime },
      timeout: 20_000,
    });
    expect(r.status).toBe(0);
    return r.stdout.trim() ? JSON.parse(r.stdout) : null;
  };
  const failure = (session, cwd = join(root, 'repo')) => ({
    cwd,
    session_id: session,
    hook_event_name: 'PostToolUseFailure',
    tool_name: 'Bash',
    tool_input: { command: 'tsc' },
    error: 'Exit code 127\ntsc: not found',
  });

  it('redirects on the third identical failure, then starts over after a prompt', () => {
    expect(run(failure('s1'))).toBeNull();
    expect(run(failure('s1'))).toBeNull();
    const out = run(failure('s1'));
    expect(out.hookSpecificOutput.hookEventName).toBe('PostToolUseFailure');
    expect(out.hookSpecificOutput.additionalContext).toContain('failed the same way 3 times');
    expect(out).not.toHaveProperty('decision');
    expect(run(failure('s1'))).toBeNull();

    run({ cwd: join(root, 'repo'), session_id: 's1', hook_event_name: 'UserPromptSubmit', prompt: 'go' });
    expect(readdirSync(join(runtime, 'ezmodo-plugin-hooks'))).toEqual([]);
    expect(run(failure('s1'))).toBeNull();
  });

  it('keeps sessions apart, ignores interrupts, and is silent outside a tracked repo', () => {
    run(failure('a'));
    run(failure('a'));
    expect(run(failure('b'))).toBeNull();
    expect(run({ ...failure('c'), is_interrupt: true })).toBeNull();
    for (let i = 0; i < 4; i++) expect(run(failure('d', root))).toBeNull();
    expect(run('not json')).toBeNull();
  });
});

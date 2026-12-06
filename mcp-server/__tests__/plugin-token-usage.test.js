/**
 * The token-usage hook (E:363 T:4209): counts from the session transcript,
 * collapsed by message id, attributed to the worktree's active task and
 * spooled for the MCP server. Never any transcript content, never output.
 */

import { execFileSync, spawnSync } from 'child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import {
  RECORDS_PER_SPOOL,
  parseUsage,
  readNewLines,
  spoolChunks,
  transcriptFiles,
  usageCounts,
} from '../../plugins/ezmodo/hooks/token-usage-core.js';

const HOOK = resolve(dirname(fileURLToPath(import.meta.url)), '../../plugins/ezmodo/hooks/token-usage.js');

const usage = (o = {}) => ({
  input_tokens: 2,
  output_tokens: 10,
  cache_read_input_tokens: 1000,
  cache_creation_input_tokens: 50,
  cache_creation: { ephemeral_1h_input_tokens: 50, ephemeral_5m_input_tokens: 0 },
  ...o,
});
const line = (id, u = usage(), extra = {}) =>
  JSON.stringify({
    type: 'assistant',
    timestamp: '2026-12-03T10:00:00.000Z',
    cwd: '/r',
    message: { id, model: 'claude-opus-5-5', usage: u, content: [{ type: 'text', text: 'SECRET PROMPT TEXT' }] },
    ...extra,
  });

describe('parseUsage', () => {
  it('counts a response once although Claude Code writes a line per content block', () => {
    const text = [line('msg_1'), line('msg_1'), line('msg_1'), line('msg_2')].join('\n');
    const m = parseUsage(text);
    expect(m.size).toBe(2);
    const total = [...m.values()].reduce((s, r) => s + r.cacheReadTokens, 0);
    expect(total).toBe(2000);
  });

  it('keeps the largest of each counter for one message', () => {
    const m = parseUsage([line('msg_1', usage({ output_tokens: 3 })), line('msg_1', usage({ output_tokens: 250 }))].join('\n'));
    expect(m.get('msg_1').outputTokens).toBe(250);
  });

  it('keeps input, output, cache read and cache creation apart, and the 1h part of creation', () => {
    expect(usageCounts(usage())).toEqual({
      inputTokens: 2,
      outputTokens: 10,
      cacheReadTokens: 1000,
      cacheCreationTokens: 50,
      cacheCreation1hTokens: 50,
    });
    expect(usageCounts({ cache_creation_input_tokens: 5, cache_creation: { ephemeral_1h_input_tokens: 99 } }).cacheCreation1hTokens).toBe(5);
    expect(usageCounts({ input_tokens: -4, output_tokens: 'x' })).toMatchObject({ inputTokens: 0, outputTokens: 0 });
  });

  it('skips user lines, synthetic messages, bad ids and malformed JSON, and keeps no content', () => {
    const text = [
      JSON.stringify({ type: 'user', message: { id: 'u', model: 'claude-opus-5-5', usage: usage() } }),
      line('msg_s', usage(), { message: { id: 'msg_s', model: '<synthetic>', usage: usage() } }),
      line('bad id with spaces'),
      '{"type":"assistant","usage" not json',
      line('msg_ok'),
    ].join('\n');
    const m = parseUsage(text);
    expect([...m.keys()]).toEqual(['msg_ok']);
    expect(JSON.stringify([...m.values()])).not.toContain('SECRET');
  });
});

describe('readNewLines', () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ezmodo-usage-read-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('reads only complete lines after the offset, and restarts on a shorter file', () => {
    const f = join(dir, 't.jsonl');
    writeFileSync(f, 'a\nb\npart');
    const first = readNewLines(f, 0);
    expect(first.text).toBe('a\nb\n');
    appendFileSync(f, 'ial\n');
    const second = readNewLines(f, first.next);
    expect(second.text).toBe('partial\n');
    writeFileSync(f, 'z\n');
    expect(readNewLines(f, second.next).text).toBe('z\n');
    expect(readNewLines(join(dir, 'missing.jsonl'), 0)).toBeNull();
  });

  it('finds subagent transcripts beside the session', () => {
    const main = join(dir, 'sess.jsonl');
    writeFileSync(main, '');
    mkdirSync(join(dir, 'sess', 'subagents'), { recursive: true });
    writeFileSync(join(dir, 'sess', 'subagents', 'agent-1.jsonl'), '');
    writeFileSync(join(dir, 'sess', 'subagents', 'notes.txt'), '');
    expect(transcriptFiles(main, 'sess')).toEqual([main, join(dir, 'sess', 'subagents', 'agent-1.jsonl')]);
    expect(transcriptFiles('/x/not-a-transcript', 's')).toEqual([]);
  });
});

describe('spoolChunks', () => {
  it('drops records with no task, strips cwd, and chunks', () => {
    const records = Array.from({ length: RECORDS_PER_SPOOL + 1 }, (_, i) => ({ messageId: `m${i}`, cwd: '/r', taskId: 't' }));
    records.push({ messageId: 'orphan', cwd: '/r', taskId: null });
    const chunks = spoolChunks('s1', records);
    expect(chunks.map((c) => c.records.length)).toEqual([RECORDS_PER_SPOOL, 1]);
    expect(chunks[0]).toMatchObject({ version: 1, sessionId: 's1' });
    expect(chunks[0].records[0]).not.toHaveProperty('cwd');
    expect(chunks.flatMap((c) => c.records).some((r) => r.messageId === 'orphan')).toBe(false);
  });
});

describe('token-usage hook, end to end', () => {
  let root;
  let runtime;
  let repo;
  let gitDir;
  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'ezmodo-usage-')));
    runtime = join(root, 'runtime');
    mkdirSync(runtime, { mode: 0o700 });
    repo = join(root, 'repo');
    mkdirSync(join(repo, '.ezmodo'), { recursive: true });
    writeFileSync(join(repo, '.ezmodo', 'config.json'), '{}');
    execFileSync('git', ['init', '-q'], { cwd: repo, stdio: 'ignore' });
    gitDir = join(repo, '.git');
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
    expect(r.stdout).toBe('');
  };
  const spools = () => {
    try {
      const dir = join(gitDir, 'ezmodo', 'token-usage');
      return readdirSync(dir).sort().map((n) => JSON.parse(readFileSync(join(dir, n), 'utf-8')));
    } catch {
      return [];
    }
  };
  const activate = (taskId) => writeFileSync(join(gitDir, 'ezmodo-active-session.json'), JSON.stringify({ taskId }));
  const at = (id) => line(id, usage(), { cwd: repo });

  it('spools new usage once, for the active task, and only what was added since', () => {
    const transcript = join(root, 's1.jsonl');
    writeFileSync(transcript, `${at('msg_1')}\n${at('msg_1')}\n`);
    activate('task-a');
    run({ cwd: repo, session_id: 's1', hook_event_name: 'Stop', transcript_path: transcript });
    expect(spools()).toHaveLength(1);
    expect(spools()[0].records).toEqual([
      expect.objectContaining({ taskId: 'task-a', messageId: 'msg_1', cacheReadTokens: 1000, model: 'claude-opus-5-5' }),
    ]);

    run({ cwd: repo, session_id: 's1', hook_event_name: 'Stop', transcript_path: transcript });
    expect(spools()).toHaveLength(1); // nothing new, nothing written

    appendFileSync(transcript, `${at('msg_2')}\n`);
    activate('task-b');
    run({ cwd: repo, session_id: 's1', hook_event_name: 'PreToolUse', transcript_path: transcript });
    const all = spools().flatMap((s) => s.records);
    expect(all.map((r) => [r.messageId, r.taskId])).toEqual([['msg_1', 'task-a'], ['msg_2', 'task-b']]);
    expect(JSON.stringify(spools())).not.toContain('SECRET');
  });

  it('spools nothing without an active task, and stays silent outside a tracked repo', () => {
    const transcript = join(root, 's2.jsonl');
    writeFileSync(transcript, `${at('msg_1')}\n`);
    run({ cwd: repo, session_id: 's2', hook_event_name: 'Stop', transcript_path: transcript });
    expect(spools()).toEqual([]);
    run({ cwd: root, session_id: 's3', hook_event_name: 'Stop', transcript_path: transcript });
    run({ cwd: repo, session_id: 's4', hook_event_name: 'Stop', transcript_path: join(root, 'missing.jsonl') });
  });
});

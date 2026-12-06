/**
 * Uploading the token-usage spool (E:363 T:4209): grouped by task, deleted
 * once settled, kept for a retry when the API is not answering.
 */

import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  RECORDS_PER_REQUEST,
  parseSpool,
  resetTokenUsageUploadForTests,
  uploadSpool,
  uploadTokenUsage,
} from '../lib/token-usage-upload.js';

const rec = (taskId, messageId, o = {}) => ({ taskId, messageId, model: 'claude-opus-5-5', outputTokens: 5, cacheReadTokens: 10, ...o });
const spool = (records, sessionId = 's1') => JSON.stringify({ version: 1, sessionId, records });
const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { status });

describe('parseSpool', () => {
  it('keeps only usable records and the counts the API takes', () => {
    const parsed = parseSpool(spool([rec('t1', 'm1', { cwd: '/x', inputTokens: -3, extra: 'y' }), { taskId: 'bad id', messageId: 'm', model: 'x' }]));
    expect(parsed.sessionId).toBe('s1');
    expect(parsed.records).toEqual([
      { taskId: 't1', messageId: 'm1', model: 'claude-opus-5-5', inputTokens: 0, outputTokens: 5, cacheReadTokens: 10, cacheCreationTokens: 0, cacheCreation1hTokens: 0 },
    ]);
    expect(parseSpool('nope')).toBeNull();
    expect(parseSpool(JSON.stringify({ version: 2, sessionId: 's', records: [] }))).toBeNull();
  });
});

describe('uploadSpool', () => {
  it('sends one request per task, without taskId in the records, in chunks', async () => {
    const calls = [];
    const api = async (endpoint, body) => calls.push([endpoint, body]);
    const records = [
      ...Array.from({ length: RECORDS_PER_REQUEST + 1 }, (_, i) => rec('t1', `m${i}`)),
      rec('t2', 'x'),
    ];
    const left = await uploadSpool(parseSpool(spool(records)), api);
    expect(left).toEqual([]);
    expect(calls.map(([e, b]) => [e, b.taskId, b.sessionId, b.records.length])).toEqual([
      ['mcpRecordTokenUsage', 't1', 's1', RECORDS_PER_REQUEST],
      ['mcpRecordTokenUsage', 't1', 's1', 1],
      ['mcpRecordTokenUsage', 't2', 's1', 1],
    ]);
    expect(calls[0][1].records[0]).not.toHaveProperty('taskId');
  });

  it('drops what the API refuses for good and keeps what failed for now', async () => {
    const api = async (_e, body) => {
      if (body.taskId === 'gone') throw httpError(404);
      if (body.taskId === 'later') throw httpError(503);
    };
    const left = await uploadSpool(parseSpool(spool([rec('gone', 'a'), rec('later', 'b'), rec('ok', 'c')])), api);
    expect(left.map((r) => r.messageId)).toEqual(['b']);
  });
});

describe('uploadTokenUsage', () => {
  let common;
  let dir;
  beforeEach(() => {
    resetTokenUsageUploadForTests();
    common = mkdtempSync(join(tmpdir(), 'ezmodo-upload-'));
    dir = join(common, 'ezmodo', 'token-usage');
    mkdirSync(dir, { recursive: true });
  });
  afterEach(() => rmSync(common, { recursive: true, force: true }));

  const deps = (api) => ({ isLocal: true, gitCommonDir: () => common, callEzmodoAPI: api });

  it('deletes settled files, rewrites partly sent ones, and removes junk', async () => {
    writeFileSync(join(dir, 'a.json'), spool([rec('t1', 'm1')]));
    writeFileSync(join(dir, 'b.json'), spool([rec('t1', 'm2'), rec('down', 'm3')]));
    writeFileSync(join(dir, 'c.json'), 'not json');
    const api = async (_e, body) => {
      if (body.taskId === 'down') throw httpError(500);
    };
    const done = await uploadTokenUsage({ force: true, deps: deps(api) });
    expect(done).toBe(1);
    expect(readdirSync(dir)).toEqual(['b.json']);
    expect(JSON.parse(readFileSync(join(dir, 'b.json'), 'utf-8')).records.map((r) => r.messageId)).toEqual(['m3']);
  });

  it('stops and keeps everything when nothing goes through', async () => {
    writeFileSync(join(dir, 'a.json'), spool([rec('t1', 'm1')]));
    writeFileSync(join(dir, 'b.json'), spool([rec('t1', 'm2')]));
    let calls = 0;
    const api = async () => {
      calls++;
      throw httpError(503);
    };
    await uploadTokenUsage({ force: true, deps: deps(api) });
    expect(calls).toBe(1);
    expect(readdirSync(dir).sort()).toEqual(['a.json', 'b.json']);
  });

  it('is throttled unless forced, and never runs on the HTTP server', async () => {
    const api = async () => {};
    expect(await uploadTokenUsage({ now: 1_000_000, deps: deps(api) })).toBe(0);
    expect(await uploadTokenUsage({ now: 1_000_001, deps: deps(api) })).toBeNull();
    expect(await uploadTokenUsage({ now: 1_000_002, force: true, deps: deps(api) })).toBe(0);
    resetTokenUsageUploadForTests();
    expect(await uploadTokenUsage({ force: true, deps: { ...deps(api), isLocal: false } })).toBeNull();
  });
});

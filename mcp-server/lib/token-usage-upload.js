/**
 * Uploads the token usage the plugin's hook spooled (E:363 T:4209).
 *
 * The hook (plugins/ezmodo/hooks/token-usage.js) reads the agent's session
 * transcript and writes one file per run to `<git common dir>/ezmodo/token-usage/`,
 * each record tagged with the task that was active. A hook cannot authenticate
 * cheaply, so this server, which holds the credential, sends them: after each
 * tool call at most every UPLOAD_INTERVAL_MS, and straight after manage_task,
 * which is when a task changes hands.
 *
 * A file is deleted once every record in it is settled: accepted, or refused
 * for good (404: a task the caller cannot open or that was deleted; 400: a
 * record the API will never accept). Anything else (offline, 5xx, auth) keeps
 * the rest in the file for the next try. Uploading twice is harmless, because
 * the API keys usage on (session, message id).
 *
 * Only the stdio server uploads: the HTTP entry point has no checkout. Every
 * failure is swallowed; nothing here may fail or slow a tool call.
 */

import fs from 'fs/promises';
import path from 'path';
import { getAgentSessionId } from './agent-session.js';
import { gitCommonDir as defaultGitCommonDir } from './knowledge-index.js';
import { getLogger } from './logger.js';

export const UPLOAD_INTERVAL_MS = 60 * 1000;
/** Records per request; the API accepts up to 1000. */
export const RECORDS_PER_REQUEST = 500;
/** Files handled per run, so one run stays short. */
export const FILES_PER_RUN = 50;
const MAX_SPOOL_BYTES = 4 * 1024 * 1024;
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const PERMANENT = new Set([400, 404, 422]);

const COUNT_KEYS = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheCreationTokens', 'cacheCreation1hTokens'];

/** The spool directory under a git common dir. */
export function spoolDir(commonDir) {
  return commonDir ? path.join(commonDir, 'ezmodo', 'token-usage') : null;
}

/** A spool file's records, cleaned to what the API takes; null if not a spool. */
export function parseSpool(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!data || data.version !== 1 || typeof data.sessionId !== 'string' || !Array.isArray(data.records)) return null;
  const records = data.records
    .filter((r) => r && typeof r.taskId === 'string' && ID.test(r.taskId))
    .filter((r) => typeof r.messageId === 'string' && typeof r.model === 'string')
    .map((r) => {
      const out = { taskId: r.taskId, messageId: r.messageId, model: r.model };
      if (typeof r.at === 'string') out.at = r.at;
      for (const k of COUNT_KEYS) out[k] = Number.isFinite(r[k]) && r[k] > 0 ? Math.floor(r[k]) : 0;
      return out;
    });
  return { sessionId: data.sessionId, records };
}

/**
 * Send one spool's records, grouped by task. Resolves to the records still
 * to send (empty when the file is done).
 */
export async function uploadSpool(spool, api) {
  const byTask = new Map();
  for (const r of spool.records) {
    if (!byTask.has(r.taskId)) byTask.set(r.taskId, []);
    byTask.get(r.taskId).push(r);
  }
  const left = [];
  for (const [taskId, records] of byTask) {
    for (let i = 0; i < records.length; i += RECORDS_PER_REQUEST) {
      const chunk = records.slice(i, i + RECORDS_PER_REQUEST);
      try {
        await api('mcpRecordTokenUsage', {
          taskId,
          sessionId: spool.sessionId,
          records: chunk.map(({ taskId: _t, ...rest }) => rest),
        });
      } catch (err) {
        if (!PERMANENT.has(err?.status)) left.push(...chunk);
      }
    }
  }
  return left;
}

let running = null;
let lastRun = 0;

/**
 * Upload every pending spool file of the repository at `cwd`. Resolves to the
 * number of files finished, or null when it did not run.
 */
export async function uploadTokenUsage({ cwd = process.cwd(), force = false, now = Date.now(), deps = {} } = {}) {
  if (!(deps.isLocal ?? getAgentSessionId() !== null)) return null;
  if (!force && now - lastRun < UPLOAD_INTERVAL_MS) return null;
  if (running) return running;
  lastRun = now;
  running = (async () => {
    try {
      const dir = spoolDir((deps.gitCommonDir ?? defaultGitCommonDir)(cwd));
      if (!dir) return null;
      let names;
      try {
        names = (await fs.readdir(dir)).filter((n) => n.endsWith('.json')).sort().slice(0, FILES_PER_RUN);
      } catch {
        return 0;
      }
      if (names.length === 0) return 0;
      // Loaded only when there is something to send, as in knowledge-index.js.
      const api = deps.callEzmodoAPI ?? (await import('./http-client.js')).callEzmodoAPI;
      let done = 0;
      for (const name of names) {
        const file = path.join(dir, name);
        const st = await fs.lstat(file).catch(() => null);
        if (!st || !st.isFile()) continue;
        const spool = st.size <= MAX_SPOOL_BYTES ? parseSpool(await fs.readFile(file, 'utf-8').catch(() => '')) : null;
        if (!spool) {
          await fs.unlink(file).catch(() => {}); // not a spool we can ever send
          continue;
        }
        const left = await uploadSpool(spool, api);
        if (left.length === 0) {
          await fs.unlink(file).catch(() => {});
          done++;
        } else if (left.length < spool.records.length) {
          const tmp = `${file}.${process.pid}.tmp`;
          const rest = { version: 1, sessionId: spool.sessionId, records: left };
          await fs.writeFile(tmp, JSON.stringify(rest), { mode: 0o600 });
          await fs.rename(tmp, file);
        } else {
          break; // Nothing went through: the API is not answering; try later.
        }
      }
      return done;
    } catch (err) {
      getLogger().debug('token usage not uploaded', { error: err?.message });
      return null;
    } finally {
      running = null;
    }
  })();
  return running;
}

/** `uploadTokenUsage`, not awaited: a tool call never waits on it. */
export function scheduleTokenUsageUpload(options) {
  uploadTokenUsage(options).catch(() => {});
}

/** Test seam. */
export function resetTokenUsageUploadForTests() {
  running = null;
  lastRun = 0;
}

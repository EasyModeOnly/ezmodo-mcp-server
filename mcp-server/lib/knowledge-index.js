/**
 * The knowledge index snapshot the plugin's SessionStart hook reads (E:363 T:4204).
 *
 * A hook cannot authenticate cheaply: the credential is this server's own
 * OAuth token (refreshed here), an env key, or the CLI's Keychain entry
 * (lib/credentials.js). So the server, which already holds it, writes what
 * the hook needs to a file and the hook only reads it.
 *
 * Where: `<git common dir>/ezmodo/knowledge-<projectId>.json`. Not
 * `.ezmodo/config.json`: that is in the working tree and some repos commit
 * it, so a clone could plant "facts" into every session's context. A file in
 * the git dir cannot arrive with a clone or a pull, and the common dir is
 * shared by every worktree of the repository.
 *
 * What: data, not text. Filtering by trust and rendering belong to the hook
 * (plugins/ezmodo/hooks/knowledge-index.js), so a plugin release can change
 * the index without a server release, and the server stays ignorant of it.
 * No timestamps are stored that the hook would print.
 *
 * Key docs (T:4213) are the project's pinned documents, from a summaries-only
 * endpoint (GET mcp/v1/documents/pinned): title, slug and a one-line summary,
 * never a body. Pinning is the existing "this one matters" signal, so no new
 * notion of importance was added. An API without the endpoint answers 404,
 * and the index is then facts and decisions as before.
 *
 * When: on get_current_project_context, at most every REFRESH_INTERVAL_MS,
 * and after every fact write. Only the stdio server writes it: the HTTP
 * entry point serves many people and has no checkout (getAgentSessionId() is
 * null there). Every failure is swallowed; this is a cache.
 */

import { execSync } from 'child_process';
import fs from 'fs/promises';
import path from 'path';
import { getAgentSessionId } from './agent-session.js';
import { findRepoConfigPath } from './repo-config-dir.js';
import { getLogger } from './logger.js';

export const INDEX_VERSION = 1;
export const REFRESH_INTERVAL_MS = 10 * 60 * 1000;
const MAX_FACTS = 200;
const MAX_DECISIONS = 20;
const MAX_DOCUMENTS = 20;
const MAX_SUMMARY = 200;
const MAX_TEXT = 400;
const ID = /^[A-Za-z0-9_-]{1,128}$/;

const clip = (value) => String(value ?? '').slice(0, MAX_TEXT);

/** The file the index for `projectId` lives in, under `commonDir`. Null for a bad id. */
export function indexPath(commonDir, projectId) {
  if (!commonDir || !ID.test(String(projectId ?? ''))) return null;
  return path.join(commonDir, 'ezmodo', `knowledge-${projectId}.json`);
}

/**
 * The snapshot for a project, from the API's facts and decisions. Kept to the
 * fields the hook reads, ordered by id so an unchanged project writes the
 * same bytes.
 */
export function buildSnapshot({ projectId, facts = [], decisions = [], documents = [] }) {
  const factRows = (Array.isArray(facts) ? facts : [])
    .filter((f) => f && typeof f.id === 'string' && !f.isDeleted)
    .map((f) => ({
      id: f.id,
      title: clip(f.title),
      content: clip(f.content),
      pinned: f.pinned === true,
      trust: typeof f.trust === 'string' ? f.trust : 'unverified',
      stale: f.stale === true,
      staleAfter: typeof f.staleAfter === 'string' ? f.staleAfter : null,
    }))
    .sort((a, b) => a.id.localeCompare(b.id))
    .slice(0, MAX_FACTS);

  const decisionRows = (Array.isArray(decisions) ? decisions : [])
    .filter((d) => d && typeof d.id === 'string' && d.status === 'accepted')
    .slice(0, MAX_DECISIONS)
    .map((d) => ({
      id: d.id,
      ref: typeof d.ref === 'string' ? d.ref : null,
      number: Number.isInteger(d.decisionNumber) ? d.decisionNumber : null,
      title: clip(d.title),
    }))
    .sort((a, b) => (a.number ?? 0) - (b.number ?? 0) || a.id.localeCompare(b.id));

  // Ordered by ref (slug when there is none). updatedAt is deliberately not
  // kept: the hook never prints it, and an edit to a pinned doc's body should
  // not change the cached bytes.
  const docKey = (d) => d.ref ?? d.slug;
  const documentRows = (Array.isArray(documents) ? documents : [])
    .filter((d) => d && typeof d.id === 'string' && typeof d.slug === 'string' && d.slug)
    .slice(0, MAX_DOCUMENTS)
    .map((d) => ({
      id: d.id,
      ref: typeof d.ref === 'string' && d.ref ? d.ref : null,
      slug: d.slug,
      title: clip(d.title),
      summary: String(d.summary ?? '').slice(0, MAX_SUMMARY),
    }))
    .sort((a, b) => docKey(a).localeCompare(docKey(b)) || a.id.localeCompare(b.id));

  return {
    version: INDEX_VERSION,
    projectId,
    facts: factRows,
    decisions: decisionRows,
    documents: documentRows,
  };
}

/** The repository's git common dir, absolute, or null. */
export function gitCommonDir(cwd) {
  try {
    // execSync, not execFileSync: no input reaches the command line, and
    // several suites mock child_process with execSync alone.
    const out = execSync('git rev-parse --path-format=absolute --git-common-dir', {
      cwd,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    }).trim();
    return out || null;
  } catch {
    return null;
  }
}

async function isFresh(file, now) {
  try {
    const st = await fs.stat(file);
    return now - st.mtimeMs < REFRESH_INTERVAL_MS;
  } catch {
    return false;
  }
}

/** Write `data` to `file` via a temp file and rename, so a reader never sees half. */
async function writeAtomic(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, data, { encoding: 'utf-8', mode: 0o600 });
  await fs.rename(tmp, file);
}

/**
 * Fetch and write the index for `projectId`. Resolves to the file written, or
 * null when nothing was (HTTP transport, no checkout, fresh enough, API error).
 *
 * `organizationId` is read from the repo config when not given: the decisions
 * list is org-scoped and needs it.
 */
export async function refreshKnowledgeIndex({
  projectId,
  organizationId,
  cwd = process.cwd(),
  force = false,
  now = Date.now(),
  deps = {},
} = {}) {
  const commonDirOf = deps.gitCommonDir ?? gitCommonDir;
  try {
    if (!(deps.isLocal ?? getAgentSessionId() !== null)) return null;
    // Loaded only when there is something to fetch: handlers import this
    // module, and their tests should not drag the credential chain in with it.
    const api = deps.callEzmodoAPI ?? (await import('./http-client.js')).callEzmodoAPI;
    let orgId = organizationId;
    if (!projectId || !orgId) {
      const configPath = await findRepoConfigPath(cwd);
      if (!configPath) return null;
      const config = JSON.parse(await fs.readFile(configPath, 'utf-8'));
      projectId = projectId || config.projectId;
      orgId = orgId || config.organizationId;
    }
    const file = indexPath(commonDirOf(cwd), projectId);
    if (!file) return null;
    if (!force && (await isFresh(file, now))) return null;

    const factsResult = await api('mcpListFacts', { projectId, excludeStale: true });
    const facts = factsResult?.facts ?? (Array.isArray(factsResult) ? factsResult : []);
    let decisions = [];
    if (orgId) {
      try {
        const result = await api('mcpListDecisions', {
          organizationId: orgId,
          projectId,
          status: 'accepted',
          limit: MAX_DECISIONS,
        });
        decisions = result?.decisions ?? [];
      } catch {
        // Facts alone are still an index.
      }
    }
    let documents = [];
    try {
      const result = await api('mcpListPinnedDocuments', { projectId });
      documents = result?.documents ?? [];
    } catch {
      // An API without the endpoint, or no pinned docs: the index goes on without them.
    }
    const snapshot = buildSnapshot({ projectId, facts, decisions, documents });
    await writeAtomic(file, `${JSON.stringify(snapshot, null, 2)}\n`);
    return file;
  } catch (err) {
    getLogger().debug('knowledge index not refreshed', { error: err?.message });
    return null;
  }
}

/** `refreshKnowledgeIndex`, not awaited: a tool call never waits on the cache. */
export function scheduleKnowledgeIndexRefresh(options) {
  refreshKnowledgeIndex(options).catch(() => {});
}

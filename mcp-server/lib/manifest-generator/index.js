/**
 * The context-manifest generator, bundled with the MCP server (T:5012, DEC:386).
 *
 * It used to live only in this monorepo (scripts/context-manifest/*.ts, run
 * with `npx tsx`), so rebuild_manifest failed in every other repository and a
 * project that used only the plugin could never get a manifest. It is plain JS
 * now, rooted at whatever checkout it is given; the monorepo's
 * scripts/context-manifest/generate.ts and update.ts are thin wrappers over it.
 *
 * Pipeline: list files (walker) → analyse each (analyzer) → resolve imports
 * (dependencies) → score criticality (criticality) → assemble entries.
 */

import { execFileSync } from 'child_process';
import { analyzeFile } from './analyzer.js';
import { extractConceptAliases } from './concepts.js';
import { classifyEntries } from './criticality.js';
import { buildDependencyMap } from './dependencies.js';
import { listManifestFiles } from './walker.js';

export { analyzeFile } from './analyzer.js';
export { buildDependencyMap } from './dependencies.js';
export { extractConceptAliases } from './concepts.js';
export { classifyEntries, getCriticalEntries } from './criticality.js';
export { isAlwaysSkipped, isGitWorkTree, listManifestFiles } from './walker.js';

/** The most entries one manifest holds; the API refuses more (MaxManifestEntries). */
export const MAX_MANIFEST_ENTRIES = 20000;

/** Marks a summary the generator read from the file itself. */
export const STATIC_ENRICHMENT = 'static';

/**
 * Build one manifest entry from a file's analysis.
 *
 * A summary that is only "<name> in <dir>" says nothing the path does not, so
 * it is left empty: link_commit then lists the file in needsSummary like any
 * other undescribed one. A real first pass is marked static, which keeps it
 * in needsSummary until someone writes a better one.
 */
export function buildEntry(file, analysis, dependencies, now) {
  const summary = analysis.summaryIsFallback ? '' : (analysis.summary || '');
  const entry = {
    path: file.relativePath,
    type: analysis.type,
    tags: analysis.tags,
    summary,
    dependencies: dependencies || [],
    lastAnalyzed: now,
  };
  if (summary) entry.enrichment_method = STATIC_ENRICHMENT;
  if (analysis.language) entry.language = analysis.language;
  if (analysis.layer) entry.layer = analysis.layer;
  if (analysis.domain) entry.domain = analysis.domain;
  if (analysis.exports) entry.exports = analysis.exports;
  return entry;
}

/** Add criticality scores and signals to the entries that have any. */
function applyCriticality(entries, root) {
  const results = classifyEntries({ entries }, { projectRoot: root });
  const byPath = new Map(results.map(r => [r.path, r]));
  for (const entry of entries) {
    const result = byPath.get(entry.path);
    if (result && result.score > 0) {
      entry.criticality_score = Math.round(result.score * 1000) / 1000;
      entry.criticality_signals = result.signals;
    }
  }
}

/** Counts reported back to the agent. */
export function summarizeEntries(entries) {
  let withFirstPassSummary = 0;
  let dependencies = 0;
  for (const entry of entries) {
    if (entry.summary) withFirstPassSummary++;
    dependencies += entry.dependencies.length;
  }
  return {
    entries: entries.length,
    withFirstPassSummary,
    withoutSummary: entries.length - withFirstPassSummary,
    dependencies,
  };
}

/** Thrown when a checkout has more files in scope than a manifest holds. */
export class TooManyFilesError extends Error {
  constructor(count, max = MAX_MANIFEST_ENTRIES) {
    super(`${count} files in scope, over the ${max} a manifest holds`);
    this.name = 'TooManyFilesError';
    this.count = count;
    this.max = max;
  }
}

/**
 * Generate a full manifest of a checkout.
 *
 * @param {string} root - Repository root
 * @param {object} [options]
 * @param {boolean} [options.includeUntracked] - Also cover untracked, unignored files
 * @param {string} [options.projectName]
 * @param {string} [options.generator]
 * @param {boolean} [options.withConcepts] - Add concept aliases (local manifests only; never uploaded)
 * @param {number} [options.maxEntries] - Refuse with TooManyFilesError above this
 * @param {string} [options.now] - ISO timestamp, for tests
 * @returns {{manifest: object, stats: object, scope: 'config'|'default'}}
 */
export function generateManifest(root, options = {}) {
  const now = options.now || new Date().toISOString();
  const maxEntries = options.maxEntries ?? MAX_MANIFEST_ENTRIES;
  const { files, scope } = listManifestFiles(root, { includeUntracked: options.includeUntracked });
  if (files.length > maxEntries) throw new TooManyFilesError(files.length, maxEntries);

  const depMap = buildDependencyMap(files, root);
  const entries = files.map(file => buildEntry(file, analyzeFile(file), depMap.get(file.relativePath), now));
  applyCriticality(entries, root);

  const manifest = {
    metadata: {
      version: '1.0.0',
      generatedAt: now,
      projectName: options.projectName || 'project',
      entryCount: entries.length,
      generator: options.generator || 'ezmodo-manifest-generator@1.0.0',
    },
    entries,
  };
  if (options.withConcepts) manifest.conceptAliases = extractConceptAliases(root);
  return { manifest, stats: summarizeEntries(entries), scope };
}

// ============================================================================
// Incremental update of a local manifest file
// ============================================================================

/**
 * Parse `git diff --name-status` output.
 * @returns {{changed: string[], deleted: string[], renamed: Array<{from: string, to: string}>}}
 */
export function parseNameStatus(output) {
  const result = { changed: [], deleted: [], renamed: [] };
  for (const line of (output || '').split('\n')) {
    if (!line.trim()) continue;
    const [status, first, second] = line.split('\t');
    if (!status || !first) continue;
    if (status === 'D') result.deleted.push(first);
    else if (status.startsWith('R') && second) result.renamed.push({ from: first, to: second });
    else result.changed.push(status.startsWith('C') && second ? second : first);
  }
  return result;
}

function gitNameStatus(root, args) {
  try {
    return execFileSync('git', ['diff', '--name-status', ...args], {
      cwd: root, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    return '';
  }
}

/**
 * What changed since `base` (default HEAD~1), committed or not.
 * `base` must look like a git ref: it is passed as an argument, never to a
 * shell, but a leading "-" would still read as an option.
 */
export function changedSince(root, base) {
  const ref = base || 'HEAD~1';
  if (ref.startsWith('-')) throw new Error(`base ${JSON.stringify(ref)} is not a git ref`);
  const committed = parseNameStatus(gitNameStatus(root, [ref, 'HEAD']));
  const working = parseNameStatus(gitNameStatus(root, ['HEAD']));
  return {
    changed: [...new Set([...committed.changed, ...working.changed])],
    deleted: [...new Set([...committed.deleted, ...working.deleted])],
    renamed: [...committed.renamed, ...working.renamed],
  };
}

/**
 * Re-analyse the files that changed and merge them into an existing manifest.
 *
 * @param {string} root
 * @param {object} manifest - The existing manifest ({metadata, entries})
 * @param {object} [options]
 * @param {string[]} [options.paths] - Re-analyse exactly these files/folders instead of the git diff
 * @param {string} [options.base] - Git ref to diff against (default HEAD~1)
 * @param {boolean} [options.includeUntracked]
 * @param {string} [options.now]
 * @returns {{manifest: object, counts: {updated: number, removed: number, renamed: number}}}
 */
export function updateManifest(root, manifest, options = {}) {
  const now = options.now || new Date().toISOString();
  const entryMap = new Map((manifest.entries || []).map(e => [e.path, e]));
  const counts = { updated: 0, removed: 0, renamed: 0 };

  const { files } = listManifestFiles(root, { includeUntracked: options.includeUntracked ?? true });
  const fileByPath = new Map(files.map(f => [f.relativePath, f]));

  let targets;
  if (Array.isArray(options.paths) && options.paths.length > 0) {
    const { files: under } = listManifestFiles(root, {
      includeUntracked: options.includeUntracked ?? true, paths: options.paths,
    });
    targets = under.map(f => f.relativePath);
  } else {
    const diff = changedSince(root, options.base);
    for (const p of diff.deleted) {
      if (entryMap.delete(p)) counts.removed++;
    }
    for (const { from, to } of diff.renamed) {
      const entry = entryMap.get(from);
      if (!entry) continue;
      entryMap.delete(from);
      entryMap.set(to, { ...entry, path: to });
      counts.renamed++;
    }
    targets = [...diff.changed, ...diff.renamed.map(r => r.to)];
  }

  if (targets.length > 0) {
    const depMap = buildDependencyMap(files, root);
    for (const p of new Set(targets)) {
      const file = fileByPath.get(p);
      if (!file) {
        if (entryMap.delete(p)) counts.removed++; // out of scope or gone
        continue;
      }
      const previous = entryMap.get(p);
      const entry = buildEntry(file, analyzeFile(file), depMap.get(p), now);
      // A summary someone wrote outlives re-analysis; only a first pass is redone.
      if (previous?.summary && previous.enrichment_method !== STATIC_ENRICHMENT) {
        entry.summary = previous.summary;
        if (previous.enrichment_method) entry.enrichment_method = previous.enrichment_method;
        else delete entry.enrichment_method;
      }
      entryMap.set(p, entry);
      counts.updated++;
    }
  }

  const entries = [...entryMap.values()].sort((a, b) => a.path.localeCompare(b.path));
  return {
    manifest: {
      ...manifest,
      metadata: { ...manifest.metadata, generatedAt: now, entryCount: entries.length },
      entries,
    },
    counts,
  };
}

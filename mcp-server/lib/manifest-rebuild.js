/**
 * rebuild_manifest: generating a manifest from the checkout with the bundled
 * generator (T:5012, DEC:386, words drawn in D:239).
 *
 *   start        a project's first manifest: scan the files git tracks and
 *                upload it. Anyone who can edit the project; refused when the
 *                project already has one.
 *   full         the same scan, replacing the project's manifest. Workspace
 *                admins and owners (the API decides). Summaries agents wrote
 *                survive it.
 *   incremental  re-analyse what changed into the LOCAL manifest file, as
 *                before; link_commit keeps the API copy current.
 *
 * The generator runs as a child process (lib/manifest-generator/cli.js), as a
 * file and an argv array, never a shell string (E-297): a scan of a large
 * checkout would otherwise block every other tool call, and target_paths comes
 * from the tool call.
 */

import { execFile } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';
import { MCP_VERSION } from './version.js';

const execFileAsync = promisify(execFile);

export const GENERATOR_CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), 'manifest-generator', 'cli.js');
export const MAX_MANIFEST_ENTRIES = 20000;
export const GENERATOR_ID = `ezmodo-mcp-manifest@${MCP_VERSION}`;
const GENERATOR_TIMEOUT_MS = 5 * 60 * 1000;

// ============================================================================
// Words (D:239)
// ============================================================================

export const NOT_A_CHECKOUT_MESSAGE =
  'rebuild_manifest start scans the files git tracks, and this directory is not a git checkout linked to an ' +
  'ezmodo project (.ezmodo/config.json). Run it from the repository\'s root.';

export const START_NOTE_TEMPLATE = (count) =>
  `Started the manifest from the ${formatThousands(count)} files git tracks here. Summaries marked first-pass ` +
  'were read from the code\'s own comments; write a better one with update_manifest_entries when you change a ' +
  'file, and link_commit will list those files in needsSummary.';

export const FULL_NOTE_TEMPLATE = (count) =>
  `Replaced the manifest with a scan of the ${formatThousands(count)} files git tracks here. Summaries agents ` +
  'wrote were kept; first-pass ones were refreshed from the code\'s own comments.';

/** D:239 frame C1, from the manifest status the API reports. */
export function manifestExistsMessage(status) {
  const details = [];
  if (Number.isFinite(status?.entryCount)) details.push(`${formatThousands(status.entryCount)} files`);
  const uploaded = status?.uploadedAt ? String(status.uploadedAt).slice(0, 10) : '';
  let tail = '';
  if (uploaded) tail += `uploaded ${uploaded}`;
  if (status?.generator) tail += `${tail ? ' ' : ''}by ${status.generator}`;
  if (tail) details.push(tail);
  const what = details.length > 0
    ? `This project already has a manifest (${details.join(', ')})`
    : 'This project already has a manifest';
  return `${what}. start only creates a first one; link_commit keeps it current. To replace it with a fresh ` +
    'scan use mode:"full", which needs a workspace admin.';
}

/** D:239 frame C3. */
export function tooManyFilesMessage(count, max = MAX_MANIFEST_ENTRIES) {
  return `This checkout has ${formatThousands(count)} files in scope, over the ${formatThousands(max)} a ` +
    'manifest holds. Narrow it with include/exclude in .ezmodo/manifest/config.json and run start again.';
}

export function formatThousands(n) {
  return Number(n).toLocaleString('en-US');
}

// ============================================================================
// Arguments
// ============================================================================

/**
 * Check target_paths: plain repo-relative paths only, so none can act as a
 * flag to the generator or escape the checkout (E-297).
 */
export function validateTargetPaths(targetPaths) {
  if (targetPaths === undefined || targetPaths === null) return [];
  if (!Array.isArray(targetPaths)) throw new Error('target_paths must be an array of paths');
  for (const p of targetPaths) {
    if (typeof p !== 'string' || p === '' || p.includes('\0') || p.includes(',') ||
        p.startsWith('-') || path.isAbsolute(p) || p.split(/[\\/]/).includes('..')) {
      throw new Error(
        `target_paths entry ${JSON.stringify(p)} is not a repo-relative path ` +
          '(no leading "-", "..", absolute paths or commas)'
      );
    }
  }
  return targetPaths;
}

/**
 * The generator command for a mode, as a file and an argv array.
 *
 * @param {'generate'|'update'} command
 * @param {object} options - root, out (generate), manifest (update), paths, projectName
 */
export function generatorCommand(command, options) {
  const args = [GENERATOR_CLI, command, '--root', options.root];
  if (command === 'generate') {
    args.push('--out', options.out, '--generator', GENERATOR_ID,
      '--max-entries', String(MAX_MANIFEST_ENTRIES));
    if (options.projectName) args.push('--project-name', options.projectName);
  } else {
    args.push('--manifest', options.manifest);
    const paths = validateTargetPaths(options.paths);
    if (paths.length > 0) args.push('--paths', paths.join(','));
  }
  return { file: process.execPath, args };
}

/** Run the generator and parse its one-line JSON answer, success or not. */
export async function runGenerator(command, run = execFileAsync) {
  try {
    const { stdout } = await run(command.file, command.args, {
      timeout: GENERATOR_TIMEOUT_MS,
      maxBuffer: 16 * 1024 * 1024,
    });
    return parseGeneratorOutput(stdout);
  } catch (err) {
    const parsed = err?.stdout ? parseGeneratorOutput(err.stdout) : null;
    if (parsed && parsed.ok === false) return parsed;
    return { ok: false, error: err?.message || String(err) };
  }
}

function parseGeneratorOutput(stdout) {
  const line = String(stdout || '').trim().split('\n').pop();
  try {
    return JSON.parse(line);
  } catch {
    return { ok: false, error: `the manifest generator answered something unexpected: ${line.slice(0, 200)}` };
  }
}

// ============================================================================
// start / full
// ============================================================================

/**
 * Scan the checkout and upload the manifest.
 *
 * @param {object} params
 * @param {'start'|'full'} params.mode
 * @param {string|null} params.root - The checkout root (where .ezmodo/config.json is)
 * @param {object|null} params.config - The parsed .ezmodo/config.json
 * @param {boolean} params.isGitRoot - Whether root is the top of a git work tree
 * @param {string|null} [params.branch]
 * @param {string|null} [params.localManifestPath] - Also write the result here (full only)
 * @param {object} deps
 * @param {(endpoint: string, data: object) => Promise<any>} deps.callApi
 * @param {Function} [deps.run] - execFile-like, for tests
 */
export async function scanAndUpload(params, deps) {
  const { mode, root, config, isGitRoot } = params;
  const projectId = config?.projectId;
  if (!root || !projectId || !isGitRoot) {
    return { success: false, mode, error: NOT_A_CHECKOUT_MESSAGE, _source: 'local' };
  }

  if (mode === 'start') {
    // A failed check is not a refusal: the upload refuses an existing manifest anyway.
    const status = await deps.callApi('mcpGetManifestStatus', { projectId }).catch(() => null);
    if (status?.exists) {
      return { success: false, mode, error: manifestExistsMessage(status), _source: 'remote' };
    }
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ezmodo-manifest-'));
  const out = path.join(tmpDir, 'manifest.json');
  try {
    const generated = await runGenerator(
      generatorCommand('generate', { root, out, projectName: config.projectName || config.projectSlug }),
      deps.run,
    );
    if (!generated.ok) {
      const error = generated.code === 'too_many_files'
        ? tooManyFilesMessage(generated.count, generated.max)
        : `The manifest generator failed: ${generated.error}`;
      return { success: false, mode, error, _source: 'local' };
    }

    const manifest = JSON.parse(await fs.readFile(out, 'utf-8'));
    let uploaded;
    try {
      uploaded = await deps.callApi('mcpUploadManifest', {
        projectId,
        mode,
        metadata: manifest.metadata,
        entries: manifest.entries,
        ...(params.branch && { branch: params.branch }),
      });
    } catch (err) {
      // The API's refusals are D:239's words (C1, C3, C4): pass them through.
      return { success: false, mode, error: err?.message || String(err), _source: 'remote' };
    }

    if (mode === 'full' && params.localManifestPath) {
      await fs.writeFile(params.localManifestPath, JSON.stringify(manifest, null, 2) + '\n');
    }

    const stats = generated.stats;
    return {
      success: true,
      mode,
      entriesUploaded: uploaded?.entriesWritten ?? stats.entries,
      ...(mode === 'full' && { entriesRemoved: uploaded?.entriesDeleted ?? 0 }),
      withFirstPassSummary: stats.withFirstPassSummary,
      withoutSummary: stats.withoutSummary,
      dependencies: stats.dependencies,
      scope: generated.scope === 'config'
        ? '.ezmodo/manifest/config.json'
        : 'default (no .ezmodo/manifest/config.json)',
      generator: GENERATOR_ID,
      note: mode === 'start' ? START_NOTE_TEMPLATE(stats.entries) : FULL_NOTE_TEMPLATE(stats.entries),
      _source: 'remote',
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

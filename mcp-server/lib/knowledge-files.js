/**
 * A project's knowledge as local OKF files (E:363 T:4207).
 *
 * export_knowledge writes the bundle the API builds into
 * `.ezmodo/knowledge/<projectSlug>/`: one markdown file per feature, decision,
 * fact, document and "how it works" summary, plus index.md and log.md. The
 * folder opens as an Obsidian vault and diffs cleanly between exports.
 *
 * `.okf-export.json` beside the files records a hash of every file as
 * written. That is how a re-export tells "the person edited this" from "this
 * is what the last export wrote": an edited file is never overwritten unless
 * the caller passes `overwrite`, and is listed in `localChanges` instead. A file
 * the last export wrote that the new bundle no longer has (a deleted fact) is
 * removed, unless it was edited. Files the export never wrote are left alone.
 *
 * A `.gitignore` of `*` keeps the folder out of commits even in a repo that
 * tracks parts of `.ezmodo/`: the export is a copy of what EzModo holds, and
 * a person who wants it in git copies it somewhere deliberate.
 *
 * Paths come from the API and are checked here anyway: each must be a
 * relative `.md` path with no `..`, every directory must resolve inside the
 * knowledge folder, and every file is written without following symlinks
 * (E-297), so a committed `.ezmodo/knowledge/x -> ~/.ssh` cannot redirect a
 * write.
 */

import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { ensureDirInside, ezmodoSubdir, readFileNoFollow, writeFileNoFollow } from './local-paths.js';

export const MANIFEST_FILE = '.okf-export.json';
const GITIGNORE = '# Written by the EzModo MCP server (export_knowledge). This folder is a copy of\n' +
  '# what EzModo holds; copy it elsewhere to commit it.\n*\n';

const hash = (text) => crypto.createHash('sha256').update(text ?? '', 'utf8').digest('hex');

/** `.ezmodo/knowledge`, or null when this is not a tracked checkout. */
export async function knowledgeRoot() {
  return ezmodoSubdir('knowledge');
}

/** A bundle path is safe to write: relative, "/"-separated, .md, no "..". */
export function isSafeBundlePath(p) {
  if (typeof p !== 'string' || p === '' || p.includes('\0') || p.includes('\\')) return false;
  if (p.startsWith('/') || !p.endsWith('.md')) return false;
  return p.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..' && !seg.startsWith('.'));
}

/** The folder name for a project's bundle. */
export function bundleDirName(projectSlug, projectId) {
  const base = String(projectSlug || projectId || 'project').replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^[-.]+/, '');
  return base || 'project';
}

async function readManifest(dir) {
  const text = await readFileNoFollow(path.join(dir, MANIFEST_FILE));
  if (text == null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Write a bundle's files under `.ezmodo/knowledge/<slug>/`.
 *
 * Returns null when there is no `.ezmodo` directory (the remote connector).
 * Otherwise { dir, written, unchanged, removed, localChanges }, paths relative
 * to dir. localChanges are files edited since the last export that were left
 * as they are (pass overwrite to replace them).
 */
export async function writeKnowledgeFiles({ projectId, projectSlug, files }, { overwrite = false } = {}) {
  const root = await knowledgeRoot();
  if (!root) return null;
  const dir = path.join(root, bundleDirName(projectSlug, projectId));
  await ensureDirInside(dir, root);

  const previous = (await readManifest(dir)) ?? {};
  const before = previous.projectId === projectId ? previous.hashes ?? {} : {};
  const hashes = {};
  const result = { dir, written: [], unchanged: [], removed: [], localChanges: [] };

  // Edited since the last export (or never written by it): leave it alone.
  const editedLocally = async (rel) => {
    const current = await readFileNoFollow(path.join(dir, ...rel.split('/')));
    if (current == null) return false;
    return before[rel] == null || hash(current) !== before[rel];
  };

  const wanted = new Set();
  for (const file of files ?? []) {
    if (!isSafeBundlePath(file?.path)) {
      throw new Error(`Refusing to write ${JSON.stringify(file?.path)}: not a relative .md path in the bundle`);
    }
    wanted.add(file.path);
    const target = path.join(dir, ...file.path.split('/'));
    const content = file.content ?? '';
    const next = hash(content);
    if (before[file.path] === next && (await readFileNoFollow(target)) === content) {
      hashes[file.path] = next;
      result.unchanged.push(file.path);
      continue;
    }
    if (!overwrite && (await editedLocally(file.path))) {
      // Keep the old hash so the file still reads as edited next time.
      if (before[file.path]) hashes[file.path] = before[file.path];
      result.localChanges.push(file.path);
      continue;
    }
    await ensureDirInside(path.dirname(target), dir);
    await writeFileNoFollow(target, content);
    hashes[file.path] = next;
    result.written.push(file.path);
  }

  for (const rel of Object.keys(before).sort()) {
    if (wanted.has(rel) || !isSafeBundlePath(rel)) continue;
    if (!overwrite && (await editedLocally(rel))) {
      hashes[rel] = before[rel];
      result.localChanges.push(rel);
      continue;
    }
    try {
      await fs.unlink(path.join(dir, ...rel.split('/')));
      result.removed.push(rel);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }

  await writeFileNoFollow(path.join(dir, '.gitignore'), GITIGNORE);
  const manifest = {
    projectId,
    projectSlug,
    hashes: Object.fromEntries(Object.entries(hashes).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
    note: 'Written by the EzModo MCP server (export_knowledge). It records what the last export wrote, ' +
      'so a re-export never overwrites a file you edited. Do not edit this file.',
  };
  await writeFileNoFollow(path.join(dir, MANIFEST_FILE), JSON.stringify(manifest, null, 2) + '\n');
  result.localChanges.sort();
  return result;
}

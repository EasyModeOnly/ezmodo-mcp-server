/**
 * Turning an LSP WorkspaceEdit into a plan: the new content of every file,
 * the file moves, a diff an agent can read, and a planId that pins all of it
 * (DEC:258).
 *
 * The plan is computed in memory against the files as they are on disk. Each
 * file records the hash of the content its edits were applied to; the apply
 * step refuses if any file no longer has that hash, and a real run that
 * names the planId of an earlier dryRun refuses unless the plan comes out
 * identical. That is how "what you previewed is what gets written" holds
 * even when the agent or a person edits a file in between.
 */

import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { lineStarts, offsetAt, splitLines } from './positions.js';
import { isInside } from '../local-paths.js';
import { toRel } from './checkout.js';

export const sha256 = (text) => createHash('sha256').update(text).digest('hex');

function uriToPath(uri) {
  if (typeof uri !== 'string' || !uri.startsWith('file:')) {
    throw new Error(`language server returned a non-file URI (${String(uri).slice(0, 80)}); refusing the edit`);
  }
  return fileURLToPath(uri);
}

/**
 * Flatten a WorkspaceEdit into text edits per ORIGINAL path plus file
 * operations, in order.
 *
 * A documentChanges list may rename a file and then edit it under its new
 * URI (gopls does for package moves). Text edits are applied before any file
 * operation, so an edit addressed to a renamed file's new URI is mapped back
 * to its original path.
 *
 * Every path must be inside `root`, or the whole edit is refused: a server
 * that wants to touch a file outside the checkout (GOROOT, a global
 * node_modules) is not making a change we can take responsibility for.
 */
export function normalizeWorkspaceEdit(edit, root) {
  const textEdits = new Map(); // abs original path → [{range, newText}]
  const versions = new Map(); // abs original path → version the server saw
  const fileOps = [];
  const renamedTo = new Map(); // current abs → original abs

  const inside = (abs) => {
    if (!isInside(root, abs)) {
      throw new Error(`the edit touches ${abs}, which is outside the repository root; refusing all of it`);
    }
    return abs;
  };
  const original = (abs) => renamedTo.get(abs) || abs;
  const addEdits = (abs, edits, version) => {
    const key = original(inside(abs));
    if (!textEdits.has(key)) textEdits.set(key, []);
    textEdits.get(key).push(...(edits || []).map((e) => ({ range: e.range, newText: e.newText ?? e.insertText ?? '' })));
    if (version !== undefined && version !== null) versions.set(key, version);
  };

  if (!edit) return { textEdits, versions, fileOps };

  if (Array.isArray(edit.documentChanges)) {
    for (const change of edit.documentChanges) {
      if (change.kind === 'rename') {
        const from = inside(uriToPath(change.oldUri));
        const to = inside(uriToPath(change.newUri));
        renamedTo.set(to, original(from));
        fileOps.push({ kind: 'rename', from: original(from), to });
      } else if (change.kind === 'create') {
        fileOps.push({ kind: 'create', path: inside(uriToPath(change.uri)) });
      } else if (change.kind === 'delete') {
        fileOps.push({ kind: 'delete', path: inside(uriToPath(change.uri)) });
      } else if (change.textDocument) {
        addEdits(uriToPath(change.textDocument.uri), change.edits, change.textDocument.version);
      }
    }
  } else if (edit.changes) {
    for (const [uri, edits] of Object.entries(edit.changes)) addEdits(uriToPath(uri), edits);
  }
  return { textEdits, versions, fileOps };
}

/**
 * Apply LSP text edits to `text`. All ranges refer to the original text, as
 * LSP specifies; overlapping edits are an error rather than a guess.
 * Returns the new text and, for each edit, the original text it replaced.
 */
export function applyTextEdits(text, edits) {
  const starts = lineStarts(text);
  const resolved = edits.map((e, index) => ({
    index,
    start: offsetAt(starts, text, e.range.start),
    end: offsetAt(starts, text, e.range.end),
    newText: e.newText,
    range: e.range,
  }));
  resolved.sort((a, b) => a.start - b.start || a.end - b.end || a.index - b.index);
  for (let i = 1; i < resolved.length; i++) {
    if (resolved[i].start < resolved[i - 1].end) {
      throw new Error('the language server returned overlapping edits; refusing to guess an order');
    }
  }
  let out = '';
  let cursor = 0;
  for (const e of resolved) {
    out += text.slice(cursor, e.start) + e.newText;
    cursor = e.end;
  }
  out += text.slice(cursor);
  return {
    text: out,
    replaced: resolved.map((e) => ({ range: e.range, oldText: text.slice(e.start, e.end), newText: e.newText })),
  };
}

/**
 * Hunks for a file: each group of touched lines, before and after. Edits on
 * the same or adjacent lines are merged so a line with two renames shows once.
 */
export function fileHunks(before, edits) {
  if (edits.length === 0) return [];
  const sorted = [...edits].sort((a, b) => a.range.start.line - b.range.start.line ||
    a.range.start.character - b.range.start.character);
  const groups = [];
  for (const e of sorted) {
    const last = groups[groups.length - 1];
    if (last && e.range.start.line <= last.endLine) {
      last.endLine = Math.max(last.endLine, e.range.end.line);
      last.edits.push(e);
    } else {
      groups.push({ startLine: e.range.start.line, endLine: e.range.end.line, edits: [e] });
    }
  }
  const beforeLines = splitLines(before);
  return groups.map((g) => {
    const oldLines = beforeLines.slice(g.startLine, g.endLine + 1);
    const local = g.edits.map((e) => ({
      range: {
        start: { line: e.range.start.line - g.startLine, character: e.range.start.character },
        end: { line: e.range.end.line - g.startLine, character: e.range.end.character },
      },
      newText: e.newText,
    }));
    const newLines = splitLines(applyTextEdits(oldLines.join('\n'), local).text);
    return { startLine: g.startLine + 1, oldLines, newLines };
  });
}

/**
 * Build the plan for a normalized edit.
 *
 * @param {object} args
 * @param {string} args.root
 * @param {ReturnType<typeof normalizeWorkspaceEdit>} args.normalized
 * @param {(abs: string) => string} args.readText current content of a file
 * @param {(replaced: {oldText: string, newText: string}) => boolean} [args.acceptEdit]
 *   a per-edit sanity check; a false answer is collected in `suspect`
 */
export function buildPlan({ root, normalized, readText, acceptEdit }) {
  const files = [];
  const suspect = [];
  for (const [abs, edits] of [...normalized.textEdits.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (edits.length === 0) continue;
    const before = readText(abs);
    const { text: after, replaced } = applyTextEdits(before, edits);
    if (acceptEdit) {
      for (const r of replaced) {
        if (!acceptEdit(r)) suspect.push({ path: toRel(root, abs), line: r.range.start.line + 1, oldText: r.oldText });
      }
    }
    if (after === before) continue;
    files.push({
      abs,
      path: toRel(root, abs),
      edits: edits.length,
      hash: sha256(before),
      afterHash: sha256(after),
      before,
      after,
      hunks: fileHunks(before, edits),
    });
  }
  const fileOps = normalized.fileOps.map((op) => (op.kind === 'rename'
    ? { kind: 'rename', from: toRel(root, op.from), to: toRel(root, op.to), absFrom: op.from, absTo: op.to }
    : { kind: op.kind, path: toRel(root, op.path), abs: op.path }));

  let insertions = 0;
  let deletions = 0;
  for (const f of files) {
    f.insertions = 0;
    f.deletions = 0;
    for (const h of f.hunks) {
      f.deletions += h.oldLines.length;
      f.insertions += h.newLines.length;
    }
    insertions += f.insertions;
    deletions += f.deletions;
  }

  const planId = sha256(JSON.stringify({
    files: files.map((f) => [f.path, f.hash, f.afterHash]),
    fileOps: fileOps.map(({ kind, from, to, path: p }) => [kind, from, to, p]),
  })).slice(0, 16);

  return {
    files,
    fileOps,
    suspect,
    totals: { files: files.length, edits: files.reduce((n, f) => n + f.edits, 0) },
    diffStat: { files: files.length, insertions, deletions },
    planId,
  };
}

/** A unified-diff-like preview of the plan, capped at `maxLines`. */
export function renderPreview(plan, maxLines = 200) {
  const out = [];
  let truncated = false;
  const push = (line) => {
    if (out.length >= maxLines) {
      truncated = true;
      return false;
    }
    out.push(line.length > 300 ? `${line.slice(0, 300)}…` : line);
    return true;
  };
  for (const op of plan.fileOps) {
    if (!push(op.kind === 'rename' ? `rename ${op.from} → ${op.to}` : `${op.kind} ${op.path}`)) break;
  }
  outer: for (const f of plan.files) {
    if (!push(`--- ${f.path}`)) break;
    for (const h of f.hunks) {
      if (!push(`@@ ${f.path}:${h.startLine} @@`)) break outer;
      for (const l of h.oldLines) if (!push(`-${l}`)) break outer;
      for (const l of h.newLines) if (!push(`+${l}`)) break outer;
    }
  }
  return { text: out.join('\n'), truncated };
}

/** Files listed per result; the totals and diffStat always cover all of them. */
export const MAX_LISTED_FILES = 300;

/** The plan as returned to the caller: no file contents, no absolute paths. */
export function describePlan(plan, { previewLines = 200 } = {}) {
  const preview = renderPreview(plan, previewLines);
  const listed = plan.files.slice(0, MAX_LISTED_FILES);
  return {
    files: listed.map((f) => ({
      path: f.path, edits: f.edits, insertions: f.insertions, deletions: f.deletions, hash: f.hash.slice(0, 12),
    })),
    ...(plan.files.length > listed.length && { filesOmitted: plan.files.length - listed.length }),
    fileOps: plan.fileOps.map(({ kind, from, to, path: p }) => (kind === 'rename' ? { kind, from, to } : { kind, path: p })),
    totals: plan.totals,
    diffStat: plan.diffStat,
    preview: preview.text,
    ...(preview.truncated && { previewTruncated: true }),
    planId: plan.planId,
  };
}

/** Repo-relative paths a plan touches: edited files, and both ends of every move. */
export function touchedPaths(plan) {
  const out = new Set(plan.files.map((f) => f.path));
  for (const op of plan.fileOps) {
    if (op.kind === 'rename') {
      out.add(op.from);
      out.add(op.to);
    } else {
      out.add(op.path);
    }
  }
  return [...out];
}


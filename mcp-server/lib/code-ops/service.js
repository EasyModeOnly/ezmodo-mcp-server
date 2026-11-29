/**
 * Code operations (E-356): find_references, go_to_definition, rename_symbol,
 * move_file and organize_imports, as one service over the language-server
 * manager. The contract is DEC:258.
 *
 * Each call resolves the checkout (refusing outside one), confines the path
 * to it, picks the language and project folder, gets a warm server and waits
 * until it has loaded. Reads return repo-relative `path:line:col: snippet`
 * lines. Writes (see ./writes.js) compute a plan from the server's
 * WorkspaceEdit and apply it themselves.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { LANGUAGES, languageForFile } from './languages.js';
import { getManager } from './server-manager.js';
import { resolveCheckout, resolveInRoot, toRel } from './checkout.js';
import { findSymbolOccurrences, resolvePosition, splitLines } from './positions.js';
import { isInside } from '../local-paths.js';

export const DEFAULT_LIMIT = 100;
export const MAX_LIMIT = 500;
const SNIPPET_MAX = 160;

/** A location as `path:line:col`, repo-relative when inside the checkout. */
function formatLocation(root, abs, { line, character }) {
  const shown = isInside(root, abs) ? toRel(root, abs) : abs;
  return `${shown}:${line + 1}:${character + 1}`;
}

/** Normalise Location | Location[] | LocationLink[] | null to [{abs, start}]. */
export function toLocations(result) {
  if (!result) return [];
  const list = Array.isArray(result) ? result : [result];
  return list
    .map((l) => {
      const uri = l.targetUri || l.uri;
      const range = l.targetSelectionRange || l.targetRange || l.range;
      if (!uri || !uri.startsWith('file:') || !range) return null;
      return { abs: fileURLToPath(uri), start: range.start };
    })
    .filter(Boolean);
}

export class CodeOps {
  /**
   * @param {object} [deps]
   * @param {import('./server-manager.js').LanguageServerManager} [deps.manager]
   * @param {readonly object[]} [deps.languages]
   * @param {() => string} [deps.cwd]
   */
  constructor({ manager, languages = LANGUAGES, cwd = () => process.cwd() } = {}) {
    this.manager = manager;
    this.languages = languages;
    this.cwd = cwd;
  }

  getManager() {
    return this.manager || getManager();
  }

  /** Checkout, file, language and project folder for a file argument. */
  locate(file, { mustExist = true } = {}) {
    const checkout = resolveCheckout(this.cwd());
    const abs = resolveInRoot(checkout.root, file, { mustExist });
    const language = languageForFile(abs, this.languages);
    if (!language) {
      const known = this.languages.flatMap((l) => l.extensions).join(', ');
      throw new Error(`No language server handles ${path.extname(abs) || 'this file'} (supported: ${known})`);
    }
    const project = language.projectFolder(path.dirname(abs), checkout.root);
    if (!project) throw new Error(`${toRel(checkout.root, abs)}: ${language.missingProjectMessage}`);
    return { ...checkout, abs, rel: toRel(checkout.root, abs), language, ...project };
  }

  /** A ready server for the located file, plus readiness and warnings. */
  async session(loc) {
    const handle = await this.getManager().acquire(loc.language, loc.folder, loc.root);
    const ready = await handle.prepare(loc.abs);
    const warnings = [];
    if (!ready.complete) {
      warnings.push(`${loc.language.name} server had not finished loading after ${Math.round(ready.ms / 1000)}s; results may be partial`);
    }
    if (loc.projectKind === 'inferred') {
      warnings.push(
        `${toRel(loc.root, loc.folder) || '.'} has no tsconfig.json or jsconfig.json, so tsserver only sees open files; ` +
          'cross-file results will be missing. Add a jsconfig.json.'
      );
    }
    return { handle, ready, warnings };
  }

  /** Shared header of every result. */
  header(loc, handle, ready, warnings) {
    return {
      language: loc.language.id,
      server: handle.describe(),
      ready: { ms: ready.ms, complete: ready.complete },
      projectFolder: toRel(loc.root, loc.folder) || '.',
      projectKind: loc.projectKind,
      ...(warnings.length > 0 && { warnings }),
    };
  }

  /** The current text of a file: what the server has open, else the disk. */
  readText(handle, abs) {
    return handle?.open.get(abs)?.text ?? readFileSync(abs, 'utf8');
  }

  /**
   * Resolve the position argument. A symbol named more than once in the file
   * (its declaration plus uses, or a mention in a comment) is first looked up
   * among the file's declarations: if exactly one declares that name, that is
   * the one meant. Otherwise the ambiguity is refused, as resolvePosition
   * does, rather than guessed.
   */
  async position(handle, abs, { line, column, symbol, occurrence }) {
    const text = this.readText(handle, abs);
    try {
      return resolvePosition(text, { line, column, symbol, occurrence });
    } catch (error) {
      const ambiguous = symbol && occurrence == null && line == null && /occurs \d+ times/.test(error.message);
      if (!ambiguous || !handle.capabilities.documentSymbolProvider) throw error;
      const declared = await this.declarationsNamed(handle, abs, text, symbol);
      if (declared.length === 1) return declared[0];
      throw error;
    }
  }

  async declarationsNamed(handle, abs, text, symbol) {
    let result;
    try {
      result = await handle.request('textDocument/documentSymbol', { textDocument: { uri: pathToFileURL(abs).href } });
    } catch {
      return [];
    }
    const found = [];
    const walk = (items) => {
      for (const item of items || []) {
        const bare = String(item.name || '').replace(/^\(.*?\)\s*\.?/, '').replace(/\(.*$/, '').trim();
        if (bare === symbol) {
          const range = item.selectionRange || item.location?.range || item.range;
          if (range) found.push(range.start);
        }
        walk(item.children);
      }
    };
    walk(result);
    // A SymbolInformation range starts at the declaration, not the name:
    // move each to the name's first occurrence at or after it.
    const occurrences = findSymbolOccurrences(text, symbol);
    const exact = found.map((start) => occurrences.find((o) => o.line > start.line ||
      (o.line === start.line && o.character >= start.character))).filter(Boolean);
    return [...new Map(exact.map((p) => [`${p.line}:${p.character}`, p])).values()];
  }

  /** Locations as `path:line:col: snippet` lines, sorted, deduplicated. */
  renderLocations(root, locations) {
    const lineCache = new Map();
    const lineOf = (abs, line) => {
      if (!lineCache.has(abs)) {
        try {
          lineCache.set(abs, splitLines(readFileSync(abs, 'utf8')));
        } catch {
          lineCache.set(abs, []);
        }
      }
      const text = (lineCache.get(abs)[line] || '').trim();
      return text.length > SNIPPET_MAX ? `${text.slice(0, SNIPPET_MAX)}…` : text;
    };
    const seen = new Set();
    return locations
      .slice()
      .sort((a, b) => a.abs.localeCompare(b.abs) || a.start.line - b.start.line || a.start.character - b.start.character)
      .filter((l) => {
        const key = `${l.abs}:${l.start.line}:${l.start.character}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((l) => ({
        line: `${formatLocation(root, l.abs, l.start)}: ${lineOf(l.abs, l.start.line)}`,
        external: !isInside(root, l.abs),
        abs: l.abs,
      }));
  }

  async findReferences({ file, line, column, symbol, occurrence, includeDeclaration = true, limit = DEFAULT_LIMIT, offset = 0 }) {
    const loc = this.locate(file);
    const { handle, ready, warnings } = await this.session(loc);
    const position = await this.position(handle, loc.abs, { line, column, symbol, occurrence });
    const result = await handle.request('textDocument/references', {
      textDocument: { uri: pathToFileURL(loc.abs).href },
      position,
      context: { includeDeclaration: includeDeclaration !== false },
    });
    const rendered = this.renderLocations(loc.root, toLocations(result));
    const size = Math.min(Math.max(Number(limit) || DEFAULT_LIMIT, 1), MAX_LIMIT);
    const start = Math.max(Number(offset) || 0, 0);
    const page = rendered.slice(start, start + size);
    const files = new Set(rendered.map((r) => r.abs));
    return {
      ...this.header(loc, handle, ready, warnings),
      at: formatLocation(loc.root, loc.abs, position),
      total: rendered.length,
      files: files.size,
      offset: start,
      returned: page.length,
      hasMore: start + page.length < rendered.length,
      ...(start + page.length < rendered.length && { nextOffset: start + page.length }),
      references: page.map((r) => r.line),
      ...(rendered.length === 0 && { note: `No references at ${formatLocation(loc.root, loc.abs, position)}: is that position inside a comment or string?` }),
      ...(rendered.some((r) => r.external) && { note: 'Locations outside the repository are shown with absolute paths.' }),
    };
  }

  async goToDefinition({ file, line, column, symbol, occurrence }) {
    const loc = this.locate(file);
    const { handle, ready, warnings } = await this.session(loc);
    const position = await this.position(handle, loc.abs, { line, column, symbol, occurrence });
    const result = await handle.request('textDocument/definition', {
      textDocument: { uri: pathToFileURL(loc.abs).href },
      position,
    });
    const rendered = this.renderLocations(loc.root, toLocations(result));
    return {
      ...this.header(loc, handle, ready, warnings),
      at: formatLocation(loc.root, loc.abs, position),
      definitions: rendered.map((r) => r.line),
      ...(rendered.length === 0 && { note: 'The language server found no definition at this position.' }),
    };
  }
}

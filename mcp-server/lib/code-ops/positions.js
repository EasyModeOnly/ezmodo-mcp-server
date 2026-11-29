/**
 * Positions: between the 1-based line/column an agent reads in a file, the
 * 0-based UTF-16 position LSP speaks, and offsets in a JS string (which are
 * UTF-16 code units already, so LSP's default encoding maps straight on).
 */

/** Offsets at which each line starts. LSP counts \r\n, \n and \r as line ends. */
export function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (ch === 13 /* \r */) {
      if (text.charCodeAt(i + 1) === 10) i++;
      starts.push(i + 1);
    } else if (ch === 10 /* \n */) {
      starts.push(i + 1);
    }
  }
  return starts;
}

/** The text of every line, without its line ending. */
export function splitLines(text) {
  return text.split(/\r\n|\r|\n/);
}

/** LSP position → string offset. Clamped to the text, as LSP requires. */
export function offsetAt(starts, text, { line, character }) {
  if (line >= starts.length) return text.length;
  if (line < 0) return 0;
  const lineStart = starts[line];
  const nextStart = line + 1 < starts.length ? starts[line + 1] : text.length;
  let lineEnd = nextStart;
  // Do not let a character index run into the line ending.
  while (lineEnd > lineStart && (text[lineEnd - 1] === '\n' || text[lineEnd - 1] === '\r')) lineEnd--;
  return Math.min(lineStart + Math.max(character, 0), lineEnd);
}

const IDENT = /[\p{L}\p{N}_$]/u;

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Every whole-word occurrence of `symbol` as LSP positions. */
export function findSymbolOccurrences(text, symbol) {
  const out = [];
  const starts = lineStarts(text);
  const re = new RegExp(escapeRegExp(symbol), 'gu');
  let match;
  let line = 0;
  while ((match = re.exec(text)) !== null) {
    const at = match.index;
    const before = at > 0 ? text[at - 1] : '';
    const after = text[at + symbol.length] || '';
    if ((before && IDENT.test(before)) || (after && IDENT.test(after))) continue;
    while (line + 1 < starts.length && starts[line + 1] <= at) line++;
    out.push({ line, character: at - starts[line] });
  }
  return out;
}

/**
 * Resolve tool input to an LSP position in `text`.
 *
 * Either `line` + `column` (1-based, as editors and grep show them) or
 * `symbol` (+ optional 1-based `occurrence`). A symbol that occurs more than
 * once with no occurrence chosen is refused rather than guessed: renaming the
 * wrong `Format` is exactly the mistake these tools exist to prevent.
 */
export function resolvePosition(text, { line, column, symbol, occurrence } = {}) {
  if (symbol !== undefined && symbol !== null && symbol !== '') {
    if (typeof symbol !== 'string' || !/^[\p{L}\p{N}_$]+$/u.test(symbol)) {
      throw new Error('symbol must be a bare identifier (letters, digits, _ or $)');
    }
    const found = findSymbolOccurrences(text, symbol);
    if (found.length === 0) throw new Error(`"${symbol}" does not occur in this file as a whole word`);
    if (occurrence !== undefined && occurrence !== null) {
      const n = Number(occurrence);
      if (!Number.isInteger(n) || n < 1 || n > found.length) {
        throw new Error(`occurrence must be between 1 and ${found.length}`);
      }
      return found[n - 1];
    }
    if (found.length > 1 && (line === undefined || line === null)) {
      const where = found.slice(0, 10).map((p, i) => `#${i + 1} ${p.line + 1}:${p.character + 1}`).join(', ');
      throw new Error(
        `"${symbol}" occurs ${found.length} times in this file (${where}${found.length > 10 ? ', …' : ''}); ` +
          'pass occurrence or line/column to say which'
      );
    }
    if (found.length > 1) {
      const onLine = found.filter((p) => p.line === Number(line) - 1);
      if (onLine.length === 1) return onLine[0];
      throw new Error(`"${symbol}" does not occur exactly once on line ${line}; pass column`);
    }
    return found[0];
  }
  const l = Number(line);
  const c = Number(column);
  if (!Number.isInteger(l) || l < 1 || !Number.isInteger(c) || c < 1) {
    throw new Error('Pass symbol, or line and column (both 1-based)');
  }
  const starts = lineStarts(text);
  if (l > starts.length) throw new Error(`line ${l} is past the end of the file (${starts.length} lines)`);
  return { line: l - 1, character: c - 1 };
}

/** 1-based "line:column" for an LSP position. */
export function displayPosition({ line, character }) {
  return `${line + 1}:${character + 1}`;
}

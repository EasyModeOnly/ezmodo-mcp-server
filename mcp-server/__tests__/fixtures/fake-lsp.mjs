#!/usr/bin/env node
// A fake language server for the code-ops tests (E-356). Speaks just enough
// LSP over stdio for the tests to drive the real client, manager and apply
// path without gopls, tsserver or Dart on the machine.
//
// "Symbols" are whole words in files with FAKE_LSP_EXT under the workspace
// folder. References and rename are word matches; willRenameFiles rewrites
// `'./<old base name>'` specifiers; organizeImports sorts a leading block of
// `import` lines.
//
// Env:
//   FAKE_LSP_EXT          file extension it owns (default .ts)
//   FAKE_LSP_READY_MS     delay before ending the "loading" progress (default 30)
//   FAKE_LSP_NO_PROGRESS  never report progress
//   FAKE_LSP_LOG          append every received method (and params) as a JSON line
//   FAKE_LSP_RENAME_OUTSIDE  make rename also edit a file outside the root
//   FAKE_LSP_GO_PACKAGE   answer a rename of a `package x` clause like gopls does

import { appendFileSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const EXT = process.env.FAKE_LSP_EXT || '.ts';
const READY_MS = Number(process.env.FAKE_LSP_READY_MS || 30);
let root = process.cwd();
const open = new Map();
let buffer = Buffer.alloc(0);
let loaded = false;

function log(method, params) {
  if (process.env.FAKE_LSP_LOG) appendFileSync(process.env.FAKE_LSP_LOG, JSON.stringify({ method, params }) + '\n');
}

function send(msg) {
  const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...msg }));
  process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`);
  process.stdout.write(body);
}

function files(dir = root) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue;
    const abs = path.join(dir, name);
    if (statSync(abs).isDirectory()) out.push(...files(abs));
    else if (abs.endsWith(EXT)) out.push(abs);
  }
  return out.sort();
}

const textOf = (abs) => open.get(abs) ?? readFileSync(abs, 'utf8');

function wordAt(text, { line, character }) {
  const l = text.split('\n')[line] || '';
  let s = character;
  let e = character;
  while (s > 0 && /\w/.test(l[s - 1])) s--;
  while (e < l.length && /\w/.test(l[e])) e++;
  return s === e ? null : { word: l.slice(s, e), start: s, end: e, line };
}

function occurrences(word) {
  const out = [];
  for (const abs of files()) {
    const lines = textOf(abs).split('\n');
    lines.forEach((l, line) => {
      const re = new RegExp(`\\b${word}\\b`, 'g');
      let m;
      while ((m = re.exec(l))) out.push({ abs, line, start: m.index, end: m.index + word.length });
    });
  }
  return out;
}

const loc = (o) => ({ uri: pathToFileURL(o.abs).href, range: { start: { line: o.line, character: o.start }, end: { line: o.line, character: o.end } } });

function handle(msg) {
  const { id, method, params } = msg;
  if (method) log(method, params);
  if (id !== undefined && !method) return; // response to our request
  switch (method) {
  case 'initialize':
    root = fileURLToPath(params.rootUri);
    return send({ id, result: {
      serverInfo: { name: 'fake-lsp', version: '1.0' },
      capabilities: {
        referencesProvider: true, definitionProvider: true, documentSymbolProvider: true,
        renameProvider: { prepareProvider: true },
        codeActionProvider: { codeActionKinds: ['source.organizeImports'] },
        workspace: { fileOperations: { willRename: { filters: [] }, didRename: { filters: [] } } },
      },
    } });
  case 'initialized':
    return;
  case 'textDocument/didOpen':
    open.set(fileURLToPath(params.textDocument.uri), params.textDocument.text);
    if (!loaded && !process.env.FAKE_LSP_NO_PROGRESS) {
      loaded = true;
      send({ id: 'p1', method: 'window/workDoneProgress/create', params: { token: 'load' } });
      send({ method: '$/progress', params: { token: 'load', value: { kind: 'begin', title: 'Loading' } } });
      setTimeout(() => send({ method: '$/progress', params: { token: 'load', value: { kind: 'end' } } }), READY_MS);
    }
    return;
  case 'textDocument/didChange':
    open.set(fileURLToPath(params.textDocument.uri), params.contentChanges[0].text);
    return;
  case 'textDocument/didClose':
    open.delete(fileURLToPath(params.textDocument.uri));
    return;
  case 'textDocument/references': {
    const w = wordAt(textOf(fileURLToPath(params.textDocument.uri)), params.position);
    return send({ id, result: w ? occurrences(w.word).map(loc) : [] });
  }
  case 'textDocument/documentSymbol': {
    const uri = params.textDocument.uri;
    const out = [];
    textOf(fileURLToPath(uri)).split('\n').forEach((l, line) => {
      const m = /^(?:export )?(?:function|const|class) (\w+)/.exec(l);
      if (m) out.push({ name: m[1], kind: 12, location: { uri, range: { start: { line, character: 0 }, end: { line, character: l.length } } } });
    });
    return send({ id, result: out });
  }
  case 'textDocument/definition': {
    const w = wordAt(textOf(fileURLToPath(params.textDocument.uri)), params.position);
    const first = w && occurrences(w.word)[0];
    return send({ id, result: first ? loc(first) : null });
  }
  case 'textDocument/prepareRename': {
    const w = wordAt(textOf(fileURLToPath(params.textDocument.uri)), params.position);
    return send({ id, result: w ? { range: { start: { line: w.line, character: w.start }, end: { line: w.line, character: w.end } }, placeholder: w.word } : null });
  }
  case 'textDocument/rename': {
    const abs = fileURLToPath(params.textDocument.uri);
    const text = textOf(abs);
    const w = wordAt(text, params.position);
    if (!w) return send({ id, error: { code: -32602, message: 'no symbol' } });
    const lineText = text.split('\n')[params.position.line];
    if (process.env.FAKE_LSP_GO_PACKAGE && /^package \w+/.test(lineText)) {
      const dir = path.dirname(abs);
      const newDir = path.join(path.dirname(dir), params.newName);
      const changes = [];
      for (const f of files()) {
        const t = textOf(f);
        const edits = [];
        t.split('\n').forEach((l, line) => {
          if (f.startsWith(dir + path.sep) && l.startsWith(`package ${w.word}`)) {
            edits.push({ range: { start: { line, character: 8 }, end: { line, character: 8 + w.word.length } }, newText: params.newName });
          }
          const imp = l.indexOf(`/${w.word}"`);
          if (imp >= 0) edits.push({ range: { start: { line, character: imp + 1 }, end: { line, character: imp + 1 + w.word.length } }, newText: params.newName });
          const re = new RegExp(`\\b${w.word}\\.`, 'g');
          let m;
          while ((m = re.exec(l))) edits.push({ range: { start: { line, character: m.index }, end: { line, character: m.index + w.word.length } }, newText: params.newName });
        });
        if (edits.length) changes.push({ textDocument: { uri: pathToFileURL(f).href, version: null }, edits });
      }
      for (const f of files(dir)) {
        changes.push({ kind: 'rename', oldUri: pathToFileURL(f).href, newUri: pathToFileURL(path.join(newDir, path.basename(f))).href });
      }
      changes.push({ kind: 'delete', uri: pathToFileURL(dir).href });
      return send({ id, result: { documentChanges: changes } });
    }
    const changes = {};
    for (const o of occurrences(w.word)) {
      const uri = pathToFileURL(o.abs).href;
      (changes[uri] ||= []).push({ range: loc(o).range, newText: params.newName });
    }
    if (process.env.FAKE_LSP_RENAME_OUTSIDE) {
      changes[pathToFileURL(path.join(path.dirname(root), 'outside' + EXT)).href] = [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, newText: 'x' }];
    }
    return send({ id, result: { changes } });
  }
  case 'workspace/willRenameFiles': {
    const changes = {};
    for (const { oldUri, newUri } of params.files) {
      const oldBase = path.basename(fileURLToPath(oldUri), EXT);
      const newBase = path.basename(fileURLToPath(newUri), EXT);
      for (const f of files()) {
        textOf(f).split('\n').forEach((l, line) => {
          const at = l.indexOf(`'./${oldBase}'`);
          if (at >= 0) {
            (changes[pathToFileURL(f).href] ||= []).push({ range: { start: { line, character: at + 3 }, end: { line, character: at + 3 + oldBase.length } }, newText: newBase });
          }
        });
      }
    }
    return send({ id, result: { changes } });
  }
  case 'textDocument/codeAction': {
    const abs = fileURLToPath(params.textDocument.uri);
    const lines = textOf(abs).split('\n');
    let n = 0;
    while (n < lines.length && lines[n].startsWith('import ')) n++;
    const sorted = lines.slice(0, n).slice().sort();
    if (n === 0 || sorted.join('\n') === lines.slice(0, n).join('\n')) return send({ id, result: [] });
    return send({ id, result: [{
      title: 'Organize imports', kind: 'source.organizeImports',
      edit: { changes: { [params.textDocument.uri]: [{ range: { start: { line: 0, character: 0 }, end: { line: n - 1, character: lines[n - 1].length } }, newText: sorted.join('\n') }] } },
    }] });
  }
  case 'shutdown':
    return send({ id, result: null });
  case 'exit':
    process.exit(0);
    return;
  default:
    if (id !== undefined) send({ id, result: null });
  }
}

process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  for (;;) {
    const sep = buffer.indexOf('\r\n\r\n');
    if (sep < 0) return;
    const len = Number(/Content-Length: (\d+)/i.exec(buffer.subarray(0, sep).toString())[1]);
    if (buffer.length < sep + 4 + len) return;
    const msg = JSON.parse(buffer.subarray(sep + 4, sep + 4 + len).toString());
    buffer = buffer.subarray(sep + 4 + len);
    handle(msg);
  }
});
process.stdin.on('end', () => process.exit(0));

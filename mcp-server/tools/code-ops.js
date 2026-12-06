/**
 * Code operation tools (E-356, contract DEC:258): language-server-backed
 * navigation and refactoring in the local checkout.
 *
 * LOCAL ONLY. Listed in LOCAL_ONLY_TOOLS (lib/remote-tools.js), so the
 * remote connector never lists or dispatches them, and listed by the stdio
 * server only when it runs in a git checkout EzModo tracks.
 */

const POSITION_PROPERTIES = {
  file: {
    type: 'string',
    description: 'The file the symbol is in (repo-relative or absolute)',
  },
  symbol: {
    type: 'string',
    description: 'Instead of line/column; refused if ambiguous without occurrence or line',
  },
  occurrence: {
    type: 'number',
    description: 'With symbol: which occurrence, 1-based',
  },
  line: { type: 'number', description: '1-based' },
  column: { type: 'number', description: '1-based' },
};

export const CODE_OPS_READ_TOOLS = [
  {
    name: 'find_references',
    description: 'Every reference to a symbol, from the language server (gopls, tsserver, Dart): type-aware, no ' +
      'matches in comments, strings or unrelated names. Name it by file + line/column or file + ' +
      'symbol. Returns sorted `path:line:col: snippet` lines, paged. If `ready.complete` is false or ' +
      '`warnings` say so, results are partial. Local checkout only.',
    inputSchema: {
      type: 'object',
      properties: {
        ...POSITION_PROPERTIES,
        includeDeclaration: { type: 'boolean', description: 'Default true' },
        limit: { type: 'number', description: 'Default 100, max 500' },
        offset: { type: 'number', description: 'nextOffset for the next page' },
      },
      required: ['file'],
    },
  },
  {
    name: 'go_to_definition',
    description: 'Where a symbol is defined, from the language server. Name it by file + line/column or file + ' +
      'symbol. Returns `path:line:col: snippet` lines. Local checkout only.',
    inputSchema: {
      type: 'object',
      properties: POSITION_PROPERTIES,
      required: ['file'],
    },
  },
];

/** Arguments every write takes (DEC:258). */
const WRITE_PROPERTIES = {
  dryRun: {
    type: 'boolean',
    description: 'Default true: return the plan (with planId), write nothing',
  },
  planId: {
    type: 'string',
    description: 'With dryRun:false: the reviewed plan\'s id; refused if the files changed since',
  },
  force: {
    type: 'boolean',
    description: 'Edit files with uncommitted changes, or over 1000 files',
  },
  previewLines: { type: 'number', description: 'Default 200' },
  taskId: {
    type: 'string',
    description: 'Default: the task in progress in this worktree',
  },
};

const WRITE_CONTRACT = 'Defaults to dryRun:true (writes nothing, returns a plan with planId); apply with ' +
  'dryRun:false and that planId. A real run writes every file or none, refuses files with uncommitted ' +
  'changes unless force:true, stays inside the checkout, records the changed files on the active task, ' +
  'and returns the build command to run. Local checkout only.';

export const CODE_OPS_WRITE_TOOLS = [
  {
    name: 'rename_symbol',
    description: 'Rename a symbol everywhere, through the language server (gopls, tsserver, Dart): type-aware, ' +
      'unlike search-and-replace. Prefer it to editing call sites by hand. Name it by file + ' +
      'line/column or file + symbol. ' +
      WRITE_CONTRACT,
    inputSchema: {
      type: 'object',
      properties: {
        ...POSITION_PROPERTIES,
        newName: { type: 'string', description: 'The new name' },
        ...WRITE_PROPERTIES,
      },
      required: ['file', 'newName'],
    },
  },
  {
    name: 'move_file',
    description: 'Move a file and rewrite every import of it, through the language server (TS/JS, Dart). For ' +
      'Go, pass a package DIRECTORY and a sibling directory named after the new package. A `git mv`, ' +
      'within the same project. ' +
      WRITE_CONTRACT,
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'File or Go package directory' },
        to: { type: 'string', description: 'Must not exist yet' },
        ...WRITE_PROPERTIES,
      },
      required: ['from', 'to'],
    },
  },
  {
    name: 'organize_imports',
    description: 'Sort imports and remove unused ones, with the language server\'s organize-imports action. ' +
      WRITE_CONTRACT,
    inputSchema: {
      type: 'object',
      properties: {
        file: { type: 'string', description: 'Repo-relative' },
        ...WRITE_PROPERTIES,
      },
      required: ['file'],
    },
  },
];

export const CODE_OPS_TOOLS = [...CODE_OPS_READ_TOOLS, ...CODE_OPS_WRITE_TOOLS];

export const CODE_OPS_TOOL_NAMES = Object.freeze(CODE_OPS_TOOLS.map((t) => t.name));

export { POSITION_PROPERTIES, WRITE_PROPERTIES, WRITE_CONTRACT };

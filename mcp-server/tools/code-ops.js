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
    description: 'Repo-relative (or absolute, inside the checkout) path of the file the symbol is in.',
  },
  symbol: {
    type: 'string',
    description: 'The identifier, as an alternative to line/column. Refused if it occurs more than once in ' +
      'the file and neither occurrence nor line says which.',
  },
  occurrence: {
    type: 'number',
    description: 'With symbol: which whole-word occurrence in the file, 1-based.',
  },
  line: { type: 'number', description: '1-based line, as editors and grep show it.' },
  column: { type: 'number', description: '1-based column on that line.' },
};

export const CODE_OPS_READ_TOOLS = [
  {
    name: 'find_references',
    description: 'Every reference to a symbol, from the language server (gopls for Go, tsserver for TS/JS, ' +
      'the Dart analysis server), so it is type-aware: no matches in comments, strings or unrelated names, ' +
      'which grep cannot promise. Name the symbol by file + line/column, or file + symbol. Returns ' +
      '`path:line:col: snippet` lines, sorted, paginated (limit, offset). Read `ready.complete` and ' +
      '`warnings`: a server that had not finished loading, or a JS folder with no jsconfig.json, gives ' +
      'partial results. The first call for a language starts its server (about 1s for Go, 4s for a ' +
      'large TS project); later calls are fast. Local checkout only.',
    inputSchema: {
      type: 'object',
      properties: {
        ...POSITION_PROPERTIES,
        includeDeclaration: { type: 'boolean', description: 'Include the declaration itself (default true).' },
        limit: { type: 'number', description: 'Lines per page (default 100, max 500).' },
        offset: { type: 'number', description: 'Skip this many (for the next page, pass nextOffset).' },
      },
      required: ['file'],
    },
  },
  {
    name: 'go_to_definition',
    description: 'Where a symbol is defined, from the language server. Name it by file + line/column, or ' +
      'file + symbol. Returns `path:line:col: snippet` lines (more than one for, e.g., a Go interface ' +
      'method); definitions outside the checkout (stdlib, node_modules) are shown with absolute paths. ' +
      'Local checkout only.',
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
    description: 'Default TRUE: compute and return the plan (files, edits, diff preview, planId) and write ' +
      'nothing. Pass false to apply.',
  },
  planId: {
    type: 'string',
    description: 'With dryRun:false: the planId from the dryRun you reviewed. The write is refused unless the ' +
      'plan is still identical, i.e. nobody edited the files in between.',
  },
  force: {
    type: 'boolean',
    description: 'Edit files that have uncommitted changes, or more than 1000 files. Never overrides a merge ' +
      'conflict, an ignored file or a path outside the checkout.',
  },
  previewLines: { type: 'number', description: 'Cap on preview lines (default 200).' },
  taskId: {
    type: 'string',
    description: 'Task to record the changed files on. Defaults to the task this worktree has in progress.',
  },
};

const WRITE_CONTRACT = 'Defaults to dryRun:true, which writes nothing and returns the plan with a planId; apply ' +
  'with dryRun:false and that planId. A real run writes every file or none (any failure is rolled back), ' +
  'refuses files with uncommitted changes unless force:true, never touches merge conflicts, ignored files or ' +
  'anything outside the checkout, records the changed files on the active task as changedFiles, and returns ' +
  'the build command to run next (it does not run it). Local checkout only.';

export const CODE_OPS_WRITE_TOOLS = [
  {
    name: 'rename_symbol',
    description: 'Rename a symbol everywhere it is used, through the language server (gopls, tsserver, Dart): ' +
      'type-aware, so it never touches comments, strings or unrelated names the way search-and-replace does. ' +
      'Prefer it over editing call sites by hand. Name the symbol by file + line/column or file + symbol. ' +
      WRITE_CONTRACT,
    inputSchema: {
      type: 'object',
      properties: {
        ...POSITION_PROPERTIES,
        newName: { type: 'string', description: 'The new name.' },
        ...WRITE_PROPERTIES,
      },
      required: ['file', 'newName'],
    },
  },
  {
    name: 'move_file',
    description: 'Move a file and rewrite every import that points at it, through the language server: ' +
      'TS/JS via tsserver (getEditsForFileRename), Dart via the analysis server. For Go, pass a package ' +
      'DIRECTORY and a sibling directory named after the new package: gopls renames the package, moves the ' +
      'directory and fixes import paths (single Go files cannot be moved this way). The move is `git mv`, so ' +
      'history follows. The destination must stay in the same project (tsconfig/pubspec/go.mod). ' +
      WRITE_CONTRACT,
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Repo-relative path of the file (or Go package directory) to move.' },
        to: { type: 'string', description: 'Repo-relative destination. Must not exist yet.' },
        ...WRITE_PROPERTIES,
      },
      required: ['from', 'to'],
    },
  },
  {
    name: 'organize_imports',
    description: 'Sort imports and remove unused ones in a file, with the language server\'s own ' +
      'organize-imports action (gopls, tsserver, Dart), so the result matches what the editor would do. ' +
      WRITE_CONTRACT,
    inputSchema: {
      type: 'object',
      properties: {
        file: { type: 'string', description: 'Repo-relative path of the file.' },
        ...WRITE_PROPERTIES,
      },
      required: ['file'],
    },
  },
];

export const CODE_OPS_TOOLS = [...CODE_OPS_READ_TOOLS, ...CODE_OPS_WRITE_TOOLS];

export const CODE_OPS_TOOL_NAMES = Object.freeze(CODE_OPS_TOOLS.map((t) => t.name));

export { POSITION_PROPERTIES, WRITE_PROPERTIES, WRITE_CONTRACT };

/**
 * The languages code operations support, and what each needs (E-356, T:4162).
 *
 * One object per language, each answering the same questions: which files
 * are mine, which folder is the project root for one of them, how do I start
 * the server, is everything it needs present, what should the agent run
 * afterwards. Adding a language is adding an object here; nothing else
 * branches on the language id.
 *
 * Prerequisites are checked up front because every server degrades silently
 * without them (T:4160): Dart without `pub get` found 5 of 32 references,
 * tsserver without a project config only sees the open file. Refusing with
 * the command that fixes it beats a short list that looks complete.
 */

// A namespace import, read at call time: tests that mock child_process with
// only the functions they need must still be able to load this module.
import * as childProcess from 'node:child_process';
import { accessSync, constants, existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

/** Raised when a server or a prerequisite is missing. Its message names the fix. */
export class NotAvailableError extends Error {
  constructor(message, { language, fix } = {}) {
    super(message);
    this.name = 'NotAvailableError';
    this.code = 'not_available';
    this.language = language;
    this.fix = fix;
  }
}

/** First executable named `name` on PATH, or null. No shell, no child process. */
export function findOnPath(name, envPath = process.env.PATH || '') {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of envPath.split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = path.join(dir, name + ext);
      try {
        accessSync(candidate, constants.X_OK);
        if (statSync(candidate).isFile()) return candidate;
      } catch {
        // not here
      }
    }
  }
  return null;
}

/** Walk from `dir` up to `root` (inclusive) and return the first dir where `test(dir)` holds. */
export function findUp(dir, root, test) {
  let current = dir;
  for (;;) {
    if (test(current)) return current;
    if (current === root) return null;
    const parent = path.dirname(current);
    if (parent === current || path.relative(root, parent).startsWith('..')) return null;
    current = parent;
  }
}

const has = (dir, name) => existsSync(path.join(dir, name));

// ------------------------------------------------------------------- Go --

function resolveGopls(env) {
  if (env.EZMODO_GOPLS_PATH) return env.EZMODO_GOPLS_PATH;
  const onPath = findOnPath('gopls', env.PATH);
  if (onPath) return onPath;
  const go = findOnPath('go', env.PATH);
  if (!go) return null;
  try {
    const gopath = childProcess.execFileSync(go, ['env', 'GOPATH'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    for (const entry of gopath.split(path.delimiter)) {
      const candidate = path.join(entry, 'bin', process.platform === 'win32' ? 'gopls.exe' : 'gopls');
      if (existsSync(candidate)) return candidate;
    }
  } catch {
    // no usable go
  }
  return null;
}

export const GO = Object.freeze({
  id: 'go',
  name: 'Go',
  extensions: ['.go'],
  languageIdFor: () => 'go',
  projectFolder(dir, root) {
    const folder = findUp(dir, root, (d) => has(d, 'go.mod'));
    return folder ? { folder, projectKind: 'configured' } : null;
  },
  missingProjectMessage: 'no go.mod between this file and the repository root',
  resolveServer(env = process.env) {
    const gopls = resolveGopls(env);
    if (!gopls) {
      throw new NotAvailableError(
        'gopls is not installed (looked on PATH and in $(go env GOPATH)/bin)',
        { language: 'go', fix: 'go install golang.org/x/tools/gopls@latest' }
      );
    }
    return { command: gopls, args: ['serve'] };
  },
  prerequisites(_folder, env = process.env) {
    if (!findOnPath('go', env.PATH)) {
      return [{ problem: 'the go toolchain is not on PATH; gopls needs it to load packages', fix: 'install Go from https://go.dev/dl/' }];
    }
    return [];
  },
  initializationOptions: () => ({}),
  followUp: (folderRel) => `cd ${folderRel || '.'} && go build ./... && go vet ./...`,
});

// ----------------------------------------------------------- TypeScript --

const TS_LANGUAGE_IDS = {
  '.ts': 'typescript', '.mts': 'typescript', '.cts': 'typescript', '.tsx': 'typescriptreact',
  '.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript', '.jsx': 'javascriptreact',
};

/**
 * typescript-language-server ships with this package, pinned in package.json
 * (5.3.0: node >= 20 like the package itself). It never brings its own
 * TypeScript: tsserver comes from the project, because typescript 7 has no
 * tsserver at all and a different version would disagree with the project's
 * own type-check.
 */
function resolveTsls(env) {
  if (env.EZMODO_TSLS_PATH) return env.EZMODO_TSLS_PATH;
  try {
    const require = createRequire(import.meta.url);
    const pkg = require.resolve('typescript-language-server/package.json');
    return path.join(path.dirname(pkg), 'lib', 'cli.mjs');
  } catch {
    return null;
  }
}

/** The project's own typescript package directory, searched upward to the root. */
export function findTypeScript(folder, root) {
  const dir = findUp(folder, root, (d) => has(d, path.join('node_modules', 'typescript', 'package.json')));
  return dir ? path.join(dir, 'node_modules', 'typescript') : null;
}

export const TYPESCRIPT = Object.freeze({
  id: 'typescript',
  name: 'TypeScript/JavaScript',
  extensions: Object.keys(TS_LANGUAGE_IDS),
  languageIdFor: (file) => TS_LANGUAGE_IDS[path.extname(file)] || 'typescript',
  projectFolder(dir, root) {
    const configured = findUp(dir, root, (d) => has(d, 'tsconfig.json') || has(d, 'jsconfig.json'));
    if (configured) return { folder: configured, projectKind: 'configured' };
    // No config: tsserver builds an inferred project from the open files
    // only, so references across files will be missing. Said so in results.
    const pkg = findUp(dir, root, (d) => has(d, 'package.json'));
    return pkg ? { folder: pkg, projectKind: 'inferred' } : null;
  },
  missingProjectMessage: 'no tsconfig.json, jsconfig.json or package.json between this file and the repository root',
  resolveServer(env = process.env) {
    const cli = resolveTsls(env);
    if (!cli || !existsSync(cli)) {
      throw new NotAvailableError(
        'typescript-language-server is not installed with @ezmodo/mcp-server',
        { language: 'typescript', fix: 'npm install (in the checkout that runs the MCP server) or reinstall @ezmodo/mcp-server' }
      );
    }
    return cli.endsWith('.js') || cli.endsWith('.mjs')
      ? { command: process.execPath, args: [cli, '--stdio'] }
      : { command: cli, args: ['--stdio'] };
  },
  prerequisites(folder, _env, root) {
    const ts = findTypeScript(folder, root || folder);
    if (!ts) {
      return [{ problem: 'the project has no node_modules/typescript, so there is no tsserver to ask', fix: `npm ci (in ${path.relative(root || folder, folder) || '.'} or the workspace root)` }];
    }
    let version = '';
    try {
      version = JSON.parse(readFileSync(path.join(ts, 'package.json'), 'utf8')).version || '';
    } catch {
      // unreadable: the tsserver check below decides
    }
    if (Number(version.split('.')[0]) >= 7 || !existsSync(path.join(ts, 'lib', 'tsserver.js'))) {
      return [{ problem: `typescript ${version || '(unknown)'} has no tsserver.js (typescript 7 is the native port)`, fix: 'pin typescript 5.x or 6.x in the project' }];
    }
    return [];
  },
  initializationOptions(folder, root) {
    const ts = findTypeScript(folder, root || folder);
    return ts ? { tsserver: { path: path.join(ts, 'lib', 'tsserver.js') } } : {};
  },
  followUp: (folderRel) => `cd ${folderRel || '.'} && npx tsc --noEmit -p .`,
});

// ----------------------------------------------------------------- Dart --

export const DART = Object.freeze({
  id: 'dart',
  name: 'Dart/Flutter',
  extensions: ['.dart'],
  languageIdFor: () => 'dart',
  projectFolder(dir, root) {
    const folder = findUp(dir, root, (d) => has(d, 'pubspec.yaml'));
    return folder ? { folder, projectKind: 'configured' } : null;
  },
  missingProjectMessage: 'no pubspec.yaml between this file and the repository root',
  resolveServer(env = process.env) {
    const dart = env.EZMODO_DART_PATH || findOnPath('dart', env.PATH);
    if (!dart) {
      throw new NotAvailableError(
        'the dart SDK is not on PATH',
        { language: 'dart', fix: 'install Flutter (https://docs.flutter.dev/get-started/install) or the Dart SDK and put its bin/ on PATH' }
      );
    }
    return { command: dart, args: ['language-server', '--protocol=lsp', '--client-id=ezmodo-mcp', '--client-version=1'] };
  },
  prerequisites(folder) {
    if (!has(folder, path.join('.dart_tool', 'package_config.json'))) {
      let flutter = false;
      try {
        flutter = /sdk:\s*flutter/.test(readFileSync(path.join(folder, 'pubspec.yaml'), 'utf8'));
      } catch {
        // treat as plain Dart
      }
      return [{
        problem: 'packages are not fetched (.dart_tool/package_config.json is missing), so package: imports do not resolve',
        fix: `cd ${folder} && ${flutter ? 'flutter' : 'dart'} pub get`,
      }];
    }
    return [];
  },
  initializationOptions: () => ({ onlyAnalyzeProjectsWithOpenFiles: false }),
  followUp: (folderRel) => `cd ${folderRel || '.'} && dart analyze`,
});

export const LANGUAGES = Object.freeze([GO, TYPESCRIPT, DART]);

/** The language that owns `file` by extension, or null. */
export function languageForFile(file, languages = LANGUAGES) {
  const ext = path.extname(file).toLowerCase();
  return languages.find((lang) => lang.extensions.includes(ext)) || null;
}

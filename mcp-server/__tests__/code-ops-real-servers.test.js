/**
 * Code ops against the REAL language servers, on small fixtures (E-356).
 *
 * Opt-in: EZMODO_CODE_OPS_REAL_LSP=1. CI does not install gopls or the Dart
 * SDK, and these take seconds each, so the default run skips them and the
 * fake-LSP suites cover the logic. A language whose server or toolchain is
 * missing is skipped too, never failed.
 *
 *   EZMODO_CODE_OPS_REAL_LSP=1 npm test --workspace=@ezmodo/mcp-server -- code-ops-real
 */

import { jest } from '@jest/globals';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { CodeOps } from '../lib/code-ops/service.js';
import { CodeWrites } from '../lib/code-ops/writes.js';
import { LanguageServerManager } from '../lib/code-ops/server-manager.js';
import { DART, GO, TYPESCRIPT } from '../lib/code-ops/languages.js';
import { makeCheckout } from './code-ops-helpers.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_TYPESCRIPT = path.resolve(HERE, '..', '..', 'node_modules', 'typescript');
const enabled = process.env.EZMODO_CODE_OPS_REAL_LSP === '1';

function available(lang) {
  try {
    lang.resolveServer();
    return true;
  } catch {
    return false;
  }
}

const suite = enabled ? describe : describe.skip;

suite('real language servers', () => {
  jest.setTimeout(180000);
  let co;
  let manager;
  let ops;
  let writes;
  const updates = [];

  function start(files, prepare) {
    co = makeCheckout(files);
    if (prepare) {
      prepare(co.root);
      co.commit('fixture');
    }
    manager = new LanguageServerManager();
    ops = new CodeOps({ manager, cwd: () => co.root });
    writes = new CodeWrites({ ops, updateTask: async (a) => { updates.push(a); return {}; } });
  }

  afterEach(async () => {
    await manager?.shutdownAll();
    co?.cleanup();
    co = null;
  });

  const goTest = available(GO) ? it : it.skip;
  goTest('Go (gopls): references, rename across packages, and the result builds', async () => {
    start({
      'go.mod': 'module example.com/m\n\ngo 1.22\n',
      'foo/foo.go': 'package foo\n\n// Hello says hi.\nfunc Hello() string { return "hi" }\n',
      'cmd/main.go': 'package main\n\nimport (\n\t"fmt"\n\n\t"example.com/m/foo"\n)\n\nfunc main() { fmt.Println(foo.Hello()) }\n',
    });
    const refs = await ops.findReferences({ file: 'foo/foo.go', symbol: 'Hello' });
    expect(refs.references).toEqual([
      'cmd/main.go:9:31: func main() { fmt.Println(foo.Hello()) }',
      'foo/foo.go:4:6: func Hello() string { return "hi" }',
    ]);
    const dry = await writes.renameSymbol({ file: 'foo/foo.go', symbol: 'Hello', newName: 'Greet' });
    expect(dry.totals.files).toBe(2);
    const r = await writes.renameSymbol({ file: 'foo/foo.go', symbol: 'Hello', newName: 'Greet', dryRun: false, planId: dry.planId });
    expect(r.applied).toBe(true);
    expect(readFileSync(path.join(co.root, 'cmd/main.go'), 'utf8')).toContain('foo.Greet()');
    execFileSync('go', ['build', './...'], { cwd: co.root });
  });

  goTest('Go (gopls): move a package directory and organize imports', async () => {
    start({
      'go.mod': 'module example.com/m\n\ngo 1.22\n',
      'foo/foo.go': 'package foo\n\nfunc Hello() string { return "hi" }\n',
      'cmd/main.go': 'package main\n\nimport (\n\t"strings"\n\t"fmt"\n\n\t"example.com/m/foo"\n)\n\nfunc main() { fmt.Println(strings.ToUpper(foo.Hello())) }\n',
    });
    const moved = await writes.moveFile({ from: 'foo', to: 'greet', dryRun: false });
    expect(moved.applied).toBe(true);
    expect(readFileSync(path.join(co.root, 'greet/foo.go'), 'utf8')).toMatch(/^package greet/);
    expect(readFileSync(path.join(co.root, 'cmd/main.go'), 'utf8')).toContain('"example.com/m/greet"');
    expect(readFileSync(path.join(co.root, 'cmd/main.go'), 'utf8')).toContain('greet.Hello()');
    execFileSync('go', ['build', './...'], { cwd: co.root });

    co.commit('moved');
    const organized = await writes.organizeImports({ file: 'cmd/main.go', dryRun: false });
    expect(organized.applied).toBe(true);
    expect(readFileSync(path.join(co.root, 'cmd/main.go'), 'utf8')).toMatch(/"fmt"\n\t"strings"/);
  });

  const tsTest = existsSync(REPO_TYPESCRIPT) && available(TYPESCRIPT) ? it : it.skip;
  tsTest('TypeScript (tsserver): rename an export used by another module', async () => {
    start({
      'tsconfig.json': '{"compilerOptions":{"strict":true,"module":"esnext","moduleResolution":"bundler","noEmit":true},"include":["src"]}\n',
      'src/a.ts': 'export function foo(): number { return 1; }\n// foo is mentioned here\n',
      'src/b.ts': 'import { foo } from \'./a\';\nexport const x = foo() + foo();\n',
    }, (root) => {
      // The project's own tsserver, as in a real checkout (ignored by git).
      mkdirSync(path.join(root, 'node_modules'));
      symlinkSync(REPO_TYPESCRIPT, path.join(root, 'node_modules', 'typescript'), 'dir');
    });
    const r = await writes.renameSymbol({ file: 'src/a.ts', symbol: 'foo', newName: 'bar', dryRun: false });
    expect(r.applied).toBe(true);
    expect(readFileSync(path.join(co.root, 'src/b.ts'), 'utf8')).toBe('import { bar } from \'./a\';\nexport const x = bar() + bar();\n');
    // The comment is untouched: that is the point of going through the server.
    expect(readFileSync(path.join(co.root, 'src/a.ts'), 'utf8')).toContain('// foo is mentioned here');
  });

  tsTest('TypeScript (tsserver): move a file and rewrite its importers', async () => {
    start({
      'tsconfig.json': '{"compilerOptions":{"strict":true,"module":"esnext","moduleResolution":"bundler","noEmit":true},"include":["src"]}\n',
      'src/util.ts': 'export const x = 1;\n',
      'src/b.ts': 'import { x } from \'./util\';\nexport const y = x;\n',
    }, (root) => {
      mkdirSync(path.join(root, 'node_modules'));
      symlinkSync(REPO_TYPESCRIPT, path.join(root, 'node_modules', 'typescript'), 'dir');
    });
    const r = await writes.moveFile({ from: 'src/util.ts', to: 'src/lib/util.ts', dryRun: false });
    expect(r.applied).toBe(true);
    expect(readFileSync(path.join(co.root, 'src/b.ts'), 'utf8')).toContain('from \'./lib/util\'');
    expect(existsSync(path.join(co.root, 'src/lib/util.ts'))).toBe(true);
  });

  const dartTest = available(DART) ? it : it.skip;
  dartTest('Dart (analysis server): move a file and rewrite its imports', async () => {
    start({
      'pubspec.yaml': 'name: fixture\nenvironment:\n  sdk: ^3.0.0\n',
      'lib/a.dart': 'class Foo {}\n',
      'lib/b.dart': 'import \'a.dart\';\n\nFoo make() => Foo();\n',
    }, (root) => execFileSync('dart', ['pub', 'get', '--offline'], { cwd: root, stdio: 'ignore' }));
    const r = await writes.moveFile({ from: 'lib/a.dart', to: 'lib/src/a.dart', dryRun: false });
    expect(r.applied).toBe(true);
    expect(readFileSync(path.join(co.root, 'lib/b.dart'), 'utf8')).toContain('src/a.dart');
  });

  dartTest('Dart (analysis server): rename a class used through a package: import', async () => {
    start({
      'pubspec.yaml': 'name: fixture\nenvironment:\n  sdk: ^3.0.0\n',
      'lib/a.dart': 'class Foo {\n  int value() => 1;\n}\n',
      'lib/b.dart': 'import \'package:fixture/a.dart\';\n\nint use() => Foo().value();\n',
    }, (root) => execFileSync('dart', ['pub', 'get', '--offline'], { cwd: root, stdio: 'ignore' }));
    const r = await writes.renameSymbol({ file: 'lib/a.dart', symbol: 'Foo', newName: 'Bar', dryRun: false });
    expect(r.applied).toBe(true);
    expect(readFileSync(path.join(co.root, 'lib/b.dart'), 'utf8')).toContain('Bar().value()');
  });
});

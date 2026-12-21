#!/usr/bin/env node
/**
 * Runs the bundled manifest generator in a child process, so a scan of a large
 * checkout never blocks the MCP server's event loop (T:5012).
 *
 *   node cli.js generate --root <dir> --out <file> [--include-untracked]
 *        [--project-name <name>] [--generator <id>] [--concepts] [--max-entries <n>]
 *   node cli.js update --root <dir> --manifest <file> [--paths a,b] [--base <ref>]
 *
 * Prints one JSON object on stdout: {ok:true, stats|counts, scope} or
 * {ok:false, error, code?}. Exits 1 on failure.
 */

import fs from 'fs';
import path from 'path';
import { TooManyFilesError, generateManifest, summarizeEntries, updateManifest } from './index.js';

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (!arg.startsWith('--')) throw new Error(`unexpected argument ${JSON.stringify(arg)}`);
    const key = arg.slice(2);
    const next = rest[i + 1];
    if (next === undefined || next.startsWith('--')) {
      flags[key] = true;
    } else {
      flags[key] = next;
      i++;
    }
  }
  return { command, flags };
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}

export function run(argv) {
  const { command, flags } = parseArgs(argv);
  const root = path.resolve(typeof flags.root === 'string' ? flags.root : process.cwd());

  if (command === 'generate') {
    if (typeof flags.out !== 'string') throw new Error('generate needs --out <file>');
    const { manifest, stats, scope } = generateManifest(root, {
      includeUntracked: flags['include-untracked'] === true,
      projectName: typeof flags['project-name'] === 'string' ? flags['project-name'] : undefined,
      generator: typeof flags.generator === 'string' ? flags.generator : undefined,
      withConcepts: flags.concepts === true,
      maxEntries: flags['max-entries'] ? Number(flags['max-entries']) : undefined,
    });
    writeJson(path.resolve(flags.out), manifest);
    return { ok: true, stats, scope, generatedAt: manifest.metadata.generatedAt };
  }

  if (command === 'update') {
    if (typeof flags.manifest !== 'string') throw new Error('update needs --manifest <file>');
    const file = path.resolve(flags.manifest);
    const existing = JSON.parse(fs.readFileSync(file, 'utf-8'));
    const { manifest, counts } = updateManifest(root, existing, {
      paths: typeof flags.paths === 'string' ? flags.paths.split(',').filter(Boolean) : undefined,
      base: typeof flags.base === 'string' ? flags.base : undefined,
    });
    writeJson(file, manifest);
    return { ok: true, counts, stats: summarizeEntries(manifest.entries), generatedAt: manifest.metadata.generatedAt };
  }

  throw new Error(`unknown command ${JSON.stringify(command)} (generate or update)`);
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (invokedDirectly) {
  try {
    process.stdout.write(JSON.stringify(run(process.argv.slice(2))) + '\n');
  } catch (error) {
    const failure = { ok: false, error: error?.message || String(error) };
    if (error instanceof TooManyFilesError) {
      failure.code = 'too_many_files';
      failure.count = error.count;
      failure.max = error.max;
    }
    process.stdout.write(JSON.stringify(failure) + '\n');
    process.exitCode = 1;
  }
}

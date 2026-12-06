#!/usr/bin/env node
/**
 * Measure tools/list per surface and profile, and prove a prose trim kept every
 * schema's structure (E:363 T:4221).
 *
 *   node scripts/tool-schema-report.mjs --save before.json
 *   ...edit descriptions...
 *   node scripts/tool-schema-report.mjs --compare before.json
 *
 * --save writes, per surface and profile, the tools/list size in characters
 * (JSON.stringify of the tools array, as the budget test measures it), each
 * tool's size, and each tool's SHAPE: its full definition with every schema
 * `description` removed. --compare prints the size changes and exits 1 if any
 * shape differs, so "prose only" is checked rather than asserted: a removed or
 * renamed parameter, a type, enum, default, required or annotation change all
 * show up as a shape difference.
 *
 * A property NAMED "description" (manage_task's description parameter) is part
 * of the shape and is kept; only `description` keywords on schema nodes go.
 *
 *   node scripts/tool-schema-report.mjs --baseline
 *
 * rewrites __tests__/fixtures/tool-shapes.json, the baseline CI compares every
 * tool's shape to (T:4227). Run it only when a parameter change is intended,
 * and commit the fixture with the change: its diff is the reviewer's view of
 * the parameters that moved.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  SURFACES,
  buildShapeBaseline,
  listTools,
  toolShape,
} from './tool-shapes.mjs';

const PROFILES = ['all', 'core'];

/** The committed baseline __tests__/tool-shapes.test.js holds CI to. */
const BASELINE_PATH = fileURLToPath(new URL('../__tests__/fixtures/tool-shapes.json', import.meta.url));

async function measure() {
  const report = {};
  for (const [label, options] of Object.entries(SURFACES)) {
    for (const profile of PROFILES) {
      const tools = await listTools({ ...options, toolProfile: profile });
      report[`${label}/${profile}`] = {
        chars: JSON.stringify(tools).length,
        tools: Object.fromEntries(tools.map((tool) => [tool.name, {
          chars: JSON.stringify(tool).length,
          shape: JSON.stringify(toolShape(tool)),
        }])),
      };
    }
  }
  return report;
}

const [mode, file] = process.argv.slice(2);
const now = mode === '--baseline' ? null : await measure();

if (mode === '--baseline') {
  writeFileSync(BASELINE_PATH, `${JSON.stringify(await buildShapeBaseline(), null, 1)}\n`);
  console.log(`wrote ${BASELINE_PATH}`);
} else if (mode === '--save' && file) {
  writeFileSync(file, JSON.stringify(now, null, 1));
  for (const [key, value] of Object.entries(now)) console.log(`${key.padEnd(20)} ${value.chars}`);
} else if (mode === '--compare' && file) {
  const before = JSON.parse(readFileSync(file, 'utf8'));
  const shapeChanges = [];
  for (const [key, value] of Object.entries(now)) {
    const old = before[key];
    console.log(`${key.padEnd(20)} ${String(old?.chars ?? '-').padStart(8)} -> ${String(value.chars).padStart(8)}`);
    for (const [name, tool] of Object.entries(value.tools)) {
      if (!old?.tools[name]) shapeChanges.push(`${key}: ${name} is new`);
      else if (old.tools[name].shape !== tool.shape) shapeChanges.push(`${key}: ${name} changed shape`);
    }
    for (const name of Object.keys(old?.tools ?? {})) {
      if (!value.tools[name]) shapeChanges.push(`${key}: ${name} is gone`);
    }
  }
  const full = now['localCodeOps/all'].tools;
  const old = before['localCodeOps/all'].tools;
  const changed = Object.keys(full)
    .filter((name) => old[name] && old[name].chars !== full[name].chars)
    .sort((a, b) => (old[b].chars - full[b].chars) - (old[a].chars - full[a].chars));
  console.log('\nPer tool (local + code ops, full definition):');
  const pad = (n) => String(n).padStart(7);
  for (const name of changed) console.log(`${name.padEnd(30)} ${pad(old[name].chars)} -> ${pad(full[name].chars)}`);
  if (shapeChanges.length) {
    console.error(`\nShape changed (not prose only):\n  ${shapeChanges.join('\n  ')}`);
    process.exit(1);
  }
  console.log('\nShapes identical with descriptions stripped: prose only.');
} else {
  console.error('usage: tool-schema-report.mjs --save <file> | --compare <file> | --baseline');
  process.exit(2);
}

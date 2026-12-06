/**
 * Tool SHAPES: each tool's full definition with every schema `description`
 * removed (E:363 T:4221, T:4227). Two tool definitions with the same shape
 * differ only in prose, so comparing shapes is how a description trim is
 * checked to have changed no parameter: a removed or renamed parameter, a type,
 * enum, default, required or annotation change all show up.
 *
 * Used by scripts/tool-schema-report.mjs (sizes and --compare by hand) and by
 * __tests__/tool-shapes.test.js, which holds every surface's tools/list to the
 * committed baseline in __tests__/fixtures/tool-shapes.json, so CI catches it.
 */
import { isDeepStrictEqual } from 'node:util';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createServer } from '../lib/create-server.js';

/** The surfaces a client can be served, as createServer options. */
export const SURFACES = {
  localCodeOps: { surface: 'local', codeOps: true },
  local: { surface: 'local', codeOps: false },
  remote: { surface: 'remote' },
};

/** Keys whose value is a map of name → schema, not a schema itself. */
const SCHEMA_MAPS = new Set(['properties', 'patternProperties', '$defs', 'definitions']);

/**
 * The schema with every `description` keyword removed, recursively. A
 * property NAMED "description" (manage_task's description parameter) is part
 * of the shape and is kept.
 */
export function stripDescriptions(node) {
  if (Array.isArray(node)) return node.map(stripDescriptions);
  if (!node || typeof node !== 'object') return node;
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === 'description' && typeof value === 'string') continue;
    if (SCHEMA_MAPS.has(key) && value && typeof value === 'object' && !Array.isArray(value)) {
      out[key] = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, stripDescriptions(v)]));
    } else {
      out[key] = stripDescriptions(value);
    }
  }
  return out;
}

/** A tool definition's shape: everything but its prose. */
export function toolShape(tool) {
  return stripDescriptions(tool);
}

/** tools/list as a client of `options` would receive it. */
export async function listTools(options) {
  const server = createServer(options);
  const [client, serverSide] = InMemoryTransport.createLinkedPair();
  let reply;
  client.onmessage = (message) => reply?.(message);
  await server.connect(serverSide);
  await client.start();
  const result = new Promise((resolve) => { reply = resolve; });
  await client.send({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
  const message = await result;
  await server.close();
  return message.result.tools;
}

/**
 * The baseline: under the `all` profile (every tool in full), the tool names
 * each surface lists, one shape per tool, and a per-surface override only
 * where a surface serves a different shape. Core tools are byte-identical
 * under core and all (tool-profile.test.js), and stubs are generated, so the
 * `all` profile covers every hand-written schema.
 */
export async function buildShapeBaseline() {
  const surfaces = {};
  const shapes = {};
  const surfaceShapes = {};
  for (const [label, options] of Object.entries(SURFACES)) {
    const tools = await listTools({ ...options, toolProfile: 'all' });
    surfaces[label] = tools.map((tool) => tool.name).sort();
    for (const tool of tools) {
      const shape = toolShape(tool);
      if (!(tool.name in shapes)) shapes[tool.name] = shape;
      else if (!isDeepStrictEqual(shapes[tool.name], shape)) {
        (surfaceShapes[label] ??= {})[tool.name] = shape;
      }
    }
  }
  return { surfaces, shapes, surfaceShapes };
}

/** Paths (a.b[2].c) at which two JSON values differ, at most `limit` of them. */
export function differingPaths(a, b, path = '', out = [], limit = 20) {
  if (out.length >= limit || isDeepStrictEqual(a, b)) return out;
  const bothObjects = a && b && typeof a === 'object' && typeof b === 'object'
    && Array.isArray(a) === Array.isArray(b);
  if (!bothObjects) {
    out.push(`${path || '(root)'}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`);
    return out;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    const sub = Array.isArray(a) ? `${path}[${key}]` : (path ? `${path}.${key}` : key);
    differingPaths(a[key], b[key], sub, out, limit);
  }
  return out;
}

/**
 * Every difference between two baselines, as readable lines. Empty when the
 * tools differ in prose only.
 */
export function compareBaselines(expected, actual) {
  const problems = [];
  const labels = new Set([...Object.keys(expected.surfaces), ...Object.keys(actual.surfaces)]);
  for (const label of labels) {
    const want = new Set(expected.surfaces[label] ?? []);
    const got = new Set(actual.surfaces[label] ?? []);
    for (const name of got) if (!want.has(name)) problems.push(`${label}: ${name} is new`);
    for (const name of want) if (!got.has(name)) problems.push(`${label}: ${name} is gone`);
    for (const name of got) {
      if (!want.has(name)) continue;
      const before = expected.surfaceShapes[label]?.[name] ?? expected.shapes[name];
      const after = actual.surfaceShapes[label]?.[name] ?? actual.shapes[name];
      for (const line of differingPaths(before, after)) {
        problems.push(`${label}: ${name} ${line}`);
      }
    }
  }
  return problems;
}

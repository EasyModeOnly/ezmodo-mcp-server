/**
 * Tool profiles: which tools a client sees in full, and which as stubs
 * (E:363 T:4208, DEC:268).
 *
 * WHY. Every tool here, listed in full, came to ~352,000 characters (about
 * 100K tokens) on the local surface. Claude Code and the Claude apps defer MCP
 * tools behind a search and only load a schema when they need it, so they never
 * paid that. Codex, Copilot, Cursor and other clients that load tools up front
 * pay it on every request, before the agent has done anything.
 *
 * WHAT. The `core` profile lists the everyday tools in full and every other
 * tool as a stub: its name, one line saying what it does, a permissive input
 * schema, and a pointer to `describe_tools`, which returns the full definition
 * on demand. A stub is still a real tool. It is listed, and it dispatches to the
 * same handler as before; the only difference is that the agent has to ask for
 * the parameters first. A stubbed call whose arguments do not fit the full
 * schema gets that schema back in the error, so a guess costs one round trip,
 * never a wrong write.
 *
 * The `all` profile is what every client got before: every tool in full.
 *
 * WHO GETS WHICH. A client that defers tools is better off with `all`: its
 * search matches on descriptions, and a one-line stub is worse to search and
 * then needs a describe_tools call besides. So:
 *   - EZMODO_TOOLS=all|core (or ?tools= on the connector URL) always wins.
 *   - Local (stdio): Claude Code gets `all` (detected from the client name it
 *     sends in initialize; the plugin also sets EZMODO_TOOLS=all), every other
 *     client gets `core`.
 *   - Remote connector: `all`, because the clients it is documented for
 *     (claude.ai, Claude Desktop, the Claude mobile apps) defer connector
 *     tools. A client that does not can add ?tools=core to the URL.
 *
 * DETERMINISM. Both profiles keep the order of tools/index.js and derive stub
 * text mechanically from the definition, so the list is byte-identical from one
 * session to the next and a prompt cache over it holds.
 */

/**
 * The everyday tools, listed in full under `core`. Chosen from what the
 * work-tracking contract, the plugin's skills, hooks and commands, and the
 * server instructions tell an agent to call (counted with grep over
 * plugins/ezmodo, mcp-server/prompts and lib/instructions*.js; recorded on
 * T:4208). A tool that is not served on a surface is simply absent there.
 *
 * Kept out on purpose: tools named only by an on-demand skill or command
 * (manage_deliverable and manage_release by the release skill, manage_test_case
 * by testing flows), which an agent reaches through describe_tools when that
 * skill runs.
 */
export const CORE_TOOLS = Object.freeze([
  // Session start and sign-in.
  'authenticate',
  'get_current_project_context',
  'get_context',
  'catch_up',
  // Tasks and epics: the work-tracking contract.
  'get_task',
  'manage_task',
  'search_tasks',
  'get_epic',
  'manage_epic',
  'search_epics',
  'report_untracked_work',
  'update_manifest_entries',
  // Features and links: link-upkeep.
  'search_features',
  'manage_feature',
  'resolve_links',
  'resolve_link_suggestions',
  'resolve_refs',
  // Questions, decisions and knowledge.
  'manage_question',
  'list_questions',
  'manage_decision',
  'get_decision',
  'decide',
  'list_facts',
  'manage_fact',
  // Documents.
  'get_document',
  'manage_document',
  // Code operations (E-356): instruction 15 tells agents to prefer them over
  // hand edits, and they are listed only in a tracked checkout anyway.
  'find_references',
  'go_to_definition',
  'rename_symbol',
  'move_file',
  'organize_imports',
]);

export const DESCRIBE_TOOLS_NAME = 'describe_tools';

/** At most this many tools per describe_tools call, to bound the answer. */
export const DESCRIBE_TOOLS_MAX = 10;

/** Stub one-liners are cut to this many characters before the pointer. */
export const STUB_SUMMARY_MAX = 110;

// Repeated on every stub (~100 under core), so every character here counts
// about a hundred times (T:4221). describe_tools' own description says the rest.
export const STUB_POINTER = 'Stub: schema via describe_tools.';

export const TOOL_PROFILES = Object.freeze(['all', 'core']);

/** The describe_tools definition. Served only under `core`. */
export const DESCRIBE_TOOLS_TOOL = Object.freeze({
  name: DESCRIBE_TOOLS_NAME,
  description:
    'Full definitions (description and input schema) of tools listed as stubs. ' +
    `A tool whose description ends "${STUB_POINTER}" is callable, but call this ` +
    `first with its name to learn its parameters. Up to ${DESCRIBE_TOOLS_MAX} names per call.`,
  inputSchema: {
    type: 'object',
    properties: {
      names: {
        type: 'array',
        items: { type: 'string' },
        minItems: 1,
        maxItems: DESCRIBE_TOOLS_MAX,
        description: 'Tool names, e.g. ["manage_release", "list_test_cases"]',
      },
    },
    required: ['names'],
  },
  annotations: { readOnlyHint: true },
});

/**
 * Which profile to serve.
 *
 * @param {object} options
 * @param {'local'|'remote'} options.surface
 * @param {string} [options.requested] An explicit choice (the connector's
 *   ?tools= query, or a test). Wins over everything when valid.
 * @param {string} [options.env] EZMODO_TOOLS. `auto` or unset means "decide".
 * @param {string} [options.clientName] The client's name from initialize.
 * @returns {'all'|'core'}
 */
export function resolveToolProfile({ surface, requested, env, clientName } = {}) {
  for (const choice of [requested, env]) {
    const value = typeof choice === 'string' ? choice.trim().toLowerCase() : '';
    if (TOOL_PROFILES.includes(value)) return value;
  }
  if (surface === 'remote') return 'all';
  return isDeferringClient(clientName) ? 'all' : 'core';
}

/** Clients known to defer MCP tools behind a search (they load schemas on demand). */
export function isDeferringClient(clientName) {
  return typeof clientName === 'string' && /claude[\s_-]?code/i.test(clientName);
}

/**
 * The first sentence of a description, cut to STUB_SUMMARY_MAX characters at a
 * word boundary. Mechanical on purpose: no per-tool summary to keep in step.
 */
export function stubSummary(description = '') {
  const flat = String(description).replace(/\s+/g, ' ').trim();
  const [first] = flat.split(/(?<=[.!?])\s+(?=[A-Z`"(*])/);
  const sentence = first || flat;
  if (sentence.length <= STUB_SUMMARY_MAX) return sentence;
  const cut = sentence.slice(0, STUB_SUMMARY_MAX);
  const space = cut.lastIndexOf(' ');
  return `${(space > 40 ? cut.slice(0, space) : cut).replace(/[,;:(\s]+$/, '')}…`;
}

/** The stub a client sees in place of a full definition. Keeps annotations. */
export function toStub(tool) {
  const summary = stubSummary(tool.description);
  return {
    name: tool.name,
    description: `${summary}${/[.!?…]$/.test(summary) ? '' : '.'} ${STUB_POINTER}`,
    inputSchema: { type: 'object', additionalProperties: true },
    ...(tool.annotations ? { annotations: tool.annotations } : {}),
  };
}

/**
 * The tool surface for one profile.
 *
 * @param {Array<object>} tools Full definitions already filtered and annotated
 *   for the surface (create-server.js does that).
 * @param {'all'|'core'} profile
 * @returns {{ listed: object[], full: Map<string, object>, stubbed: Set<string> }}
 *   `listed` is what tools/list returns; `full` maps every dispatchable name to
 *   its full definition; `stubbed` names the tools listed as stubs.
 */
export function buildToolSurface(tools, profile) {
  const full = new Map(tools.map((tool) => [tool.name, tool]));
  if (profile !== 'core') return { listed: tools, full, stubbed: new Set() };

  const core = new Set(CORE_TOOLS);
  const stubbed = new Set();
  const listed = [];
  for (const tool of tools) {
    if (core.has(tool.name)) {
      listed.push(tool);
    } else {
      stubbed.add(tool.name);
      listed.push(toStub(tool));
    }
    // Right after authenticate on the local surface (which must stay first:
    // it works before there is a credential), first on the remote one.
    if (listed.length === 1 && tool.name === 'authenticate') listed.push(DESCRIBE_TOOLS_TOOL);
  }
  if (!listed.includes(DESCRIBE_TOOLS_TOOL)) listed.unshift(DESCRIBE_TOOLS_TOOL);
  full.set(DESCRIBE_TOOLS_NAME, DESCRIBE_TOOLS_TOOL);
  return { listed, full, stubbed };
}

/**
 * The describe_tools answer: full definitions for the names asked, and the
 * names that are not served here.
 */
export function describeTools(full, args = {}) {
  const names = Array.isArray(args.names) ? args.names : typeof args.names === 'string' ? [args.names] : [];
  if (names.length === 0) {
    throw new Error('describe_tools needs names: an array of tool names, e.g. ["manage_release"].');
  }
  if (names.length > DESCRIBE_TOOLS_MAX) {
    throw new Error(`describe_tools takes at most ${DESCRIBE_TOOLS_MAX} names per call; ask again for the rest.`);
  }
  const tools = [];
  const unknown = [];
  for (const name of [...new Set(names)]) {
    const tool = full.get(name);
    if (tool) {
      tools.push({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema });
    } else {
      unknown.push(name);
    }
  }
  return unknown.length > 0 ? { tools, unknown } : { tools };
}

const TYPE_CHECKS = {
  string: (value) => typeof value === 'string',
  number: (value) => typeof value === 'number' && Number.isFinite(value),
  integer: (value) => Number.isInteger(value),
  boolean: (value) => typeof value === 'boolean',
  array: (value) => Array.isArray(value),
  object: (value) => value !== null && typeof value === 'object' && !Array.isArray(value),
  null: (value) => value === null,
};

function typeMatches(schema, value) {
  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
  if (types.length === 0) return true;
  return types.some((type) => TYPE_CHECKS[type]?.(value) ?? true);
}

/**
 * A shallow check of a stubbed call's arguments against the full schema:
 * missing required properties, properties the tool does not have, top-level
 * type and enum mismatches. Deliberately shallow. It exists to catch an agent
 * that guessed at a tool it has not described, which almost always shows at the
 * top level (a wrong name, a missing action), and the API still validates
 * everything properly.
 *
 * @returns {string[]} Problems; empty when the arguments fit.
 */
export function checkArgs(schema, args) {
  const problems = [];
  const input = args ?? {};
  if (!TYPE_CHECKS.object(input)) return ['arguments must be an object'];
  const properties = schema?.properties ?? {};
  for (const name of schema?.required ?? []) {
    if (input[name] === undefined) problems.push(`missing required "${name}"`);
  }
  if (schema?.additionalProperties !== true) {
    for (const name of Object.keys(input)) {
      if (!Object.hasOwn(properties, name)) problems.push(`unknown parameter "${name}"`);
    }
  }
  for (const [name, value] of Object.entries(input)) {
    const property = properties[name];
    if (!property || value === undefined) continue;
    if (!typeMatches(property, value)) {
      problems.push(`"${name}" must be ${[].concat(property.type).join(' or ')}`);
    } else if (Array.isArray(property.enum) && !property.enum.includes(value)) {
      problems.push(`"${name}" must be one of ${property.enum.map((v) => JSON.stringify(v)).join(', ')}`);
    }
  }
  return problems;
}

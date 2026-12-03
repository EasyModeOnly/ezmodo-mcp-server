/**
 * Fact Tools
 * MCP tools for managing project-scoped facts (knowledge entries)
 *
 * Facts are short, tagged knowledge items scoped to a project — useful for
 * capturing decisions, conventions, and reference info that humans and AI
 * agents need.
 */

export const FACT_TOOLS = [
  {
    name: 'manage_fact',
    description: 'Create, update, or delete project facts (knowledge entries), or confirm or contradict one. ' +
      'Facts are short, tagged knowledge items scoped to a project — useful for capturing decisions, ' +
      'conventions, and reference info that humans and AI agents need. ' +
      'A fact you create starts "unverified". When you rely on a fact and it holds, "confirm" it; when you find' +
      ' it is wrong, "contradict" it with a note saying what you found. ' +
      'Your session counts once whatever you send; three sessions confirming make it "machine_confirmed", and a' +
      ' newer contradiction makes it "contested". ' +
      'Only a person can make it "human_reviewed". Changing a fact\'s title or content clears ' +
      'its confirmations, since they vouched for the old text. ' +
      'Set staleAfter on anything that will stop being true (a version, a workaround, a temporary setup).',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['create', 'update', 'delete', 'confirm', 'contradict'],
          description: 'Action to perform',
        },
        projectId: {
          type: 'string',
          description: 'Project ID (required for create, delete, confirm and contradict)',
        },
        factId: {
          type: 'string',
          description: 'Fact ID (required for update, delete, confirm and contradict)',
        },
        title: {
          type: 'string',
          description: 'Fact title (required for create)',
        },
        content: {
          type: 'string',
          description: 'Fact content (supports markdown)',
        },
        pinned: {
          type: 'boolean',
          description: 'Pin fact to top of list',
        },
        tagIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Tag IDs for categorization',
        },
        staleAfter: {
          type: 'string',
          description: 'ISO 8601 time after which the fact should no longer be trusted (create, update)',
        },
        clearStaleAfter: {
          type: 'boolean',
          description: 'Remove the fact\'s expiry (update)',
        },
        note: {
          type: 'string',
          description: 'What you found (required for contradict, optional for confirm)',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'list_facts',
    description: 'List all project facts (knowledge entries) for a project. Returns pinned facts first. ' +
      'Each fact carries `trust` (unverified | machine_confirmed | human_reviewed | contested), `stale` (past ' +
      'its staleAfter), ' +
      'generatedBy (human | agent | unknown) and its confirmation and contradiction counts. Do not rely on a ' +
      'stale or contested fact without checking it.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Project ID (required)',
        },
        factId: {
          type: 'string',
          description: 'Optional: get a single fact by ID instead of listing all',
        },
        excludeStale: {
          type: 'boolean',
          description: 'Leave out facts past their staleAfter',
        },
      },
      required: ['projectId'],
    },
  },
];

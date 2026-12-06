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
    description: 'Project facts: short tagged knowledge (conventions, decisions, reference). New facts start ' +
      '"unverified". When you rely on one and it holds, "confirm" it; when it is wrong, "contradict" ' +
      'it with a note. Three sessions confirming make it "machine_confirmed"; a newer contradiction ' +
      'makes it "contested"; only a person makes it "human_reviewed". Editing title or content ' +
      'clears confirmations. Set staleAfter on anything that will stop being true.',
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
          description: 'Required for create, delete, confirm, contradict',
        },
        factId: {
          type: 'string',
          description: 'Required for update, delete, confirm, contradict',
        },
        title: {
          type: 'string',
          description: 'Required for create',
        },
        content: {
          type: 'string',
          description: 'Markdown',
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
          description: 'ISO 8601: when to stop trusting it',
        },
        clearStaleAfter: {
          type: 'boolean',
          description: 'Remove the fact\'s expiry (update)',
        },
        note: {
          type: 'string',
          description: 'What you found (required for contradict)',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'list_facts',
    description: 'A project\'s facts, pinned first, each with `trust` (unverified | machine_confirmed | ' +
      'human_reviewed | contested), `stale`, generatedBy and confirmation counts. Check a stale or ' +
      'contested fact before relying on it.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Project ID (required)',
        },
        factId: {
          type: 'string',
          description: 'One fact instead of the list',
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

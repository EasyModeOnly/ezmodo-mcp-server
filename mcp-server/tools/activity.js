/**
 * Activity Timeline Tools
 * MCP tools for querying project activity/changes
 */

export const ACTIVITY_TOOLS = [
  {
    name: 'get_project_changes',
    description: 'Get recent activity and changes for a project. Returns structured events (task created/completed, epic progress, doc updates, etc.) with an aggregate summary. Use this to understand what happened in a project since a given date.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'The project ID to get changes for (required)',
        },
        since: {
          type: 'string',
          description: 'ISO 8601 date or relative duration. Examples: "2026-04-01T00:00:00Z", "7d" (last 7 days), "2w" (last 2 weeks), "30d" (last 30 days). Default: 7 days ago.',
        },
        entityTypes: {
          type: 'string',
          description: 'Comma-separated entity types to filter by. Options: task, epic, goal, document, project, comment. Example: "task,epic"',
        },
        eventTypes: {
          type: 'string',
          description: 'Comma-separated event types to filter by. Examples: "task_completed,task_created", "epic_status_changed"',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of events to return (default: 20, max: 100)',
          default: 20,
        },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'catch_up',
    description: 'Catch me up: a project\'s activity since a date, for YOU to summarise for your person, one ' +
      'line per task, epic, goal, milestone or document (status journey, other changes, comments, ' +
      'who, when), most significant first. `totals` covers the whole window. Small windows come ' +
      'inline (`items`); large ones, in a checkout, go to a file under .ezmodo/catch-up/ with top ' +
      '`highlights` (read it in chunks); remotely, page with `cursor`. scope "epic" (epicId) is ' +
      'get_epic_activity. For a sprint, pass its start as `since`.',
    inputSchema: {
      type: 'object',
      properties: {
        scope: {
          type: 'string',
          enum: ['project', 'epic'],
          description: 'What to catch up on (default "project")',
        },
        projectId: {
          type: 'string',
          description: 'Default: this checkout\'s project',
        },
        epicId: {
          type: 'string',
          description: 'The epic (scope "epic")',
        },
        since: {
          type: 'string',
          description: 'ISO 8601 or "7d", "2w", "1m" (default 7d; for an epic, since you last caught up)',
        },
        entityTypes: {
          type: 'string',
          description: 'Comma-separated: task, epic, goal, milestone, document, project',
        },
        cursor: {
          type: 'string',
          description: 'nextCursor from the previous page (remote)',
        },
        markSeen: {
          type: 'boolean',
          description: 'Scope "epic" only: mark the epic as caught up (default true)',
        },
      },
    },
  },
];

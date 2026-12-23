/**
 * Audit Log Tools (E-378 T:4892)
 * The workspace audit log that Settings > Security > Audit log shows, for
 * workspace owners and admins. Read only: there is no export over MCP.
 */

export const AUDIT_LOG_TOOLS = [
  {
    name: 'get_audit_log',
    description: 'Read the workspace audit log: who changed what and when, newest first, with ' +
      'agent actions marked "via" the person whose key they used. Owners and admins of a team ' +
      'workspace only (personal workspaces have none); an API key needs full access. Each entry has the actor, action, item ' +
      '(title, number, project), source and each change with old and new values; ids of other ' +
      'items are already names. PAGED: pass nextCursor back as cursor while hasMore is true. ' +
      'Filters combine with AND; list values within one filter combine with OR. ' +
      'Exporting stays in the web app, where it is recorded.',
    inputSchema: {
      type: 'object',
      properties: {
        organizationId: {
          type: 'string',
          description: 'Workspace (default: this checkout\'s)',
        },
        actorId: { type: 'string', description: 'Only entries by this user or agent id' },
        onBehalfOf: { type: 'string', description: 'Only agent entries made with this user\'s key' },
        actorType: {
          type: 'string',
          enum: ['human', 'ai', 'system'],
          description: 'Only entries by people, agents or the system',
        },
        itemType: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['task', 'epic', 'project', 'document', 'goal', 'milestone', 'member', 'workspace',
              'api_key', 'team', 'tag', 'feature_flag', 'design', 'question'],
          },
          description: 'Only these kinds of item',
        },
        action: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['created', 'changed', 'deleted', 'restored', 'member_added_removed', 'role_changed',
              'key_created_revoked', 'exported'],
          },
          description: 'Only these kinds of action',
        },
        from: { type: 'string', description: 'RFC 3339 time, inclusive' },
        to: { type: 'string', description: 'RFC 3339 time, exclusive' },
        limit: { type: 'number', description: 'Page size (default 50, max 100)' },
        cursor: { type: 'string', description: 'nextCursor from the previous page' },
        includeTotal: { type: 'boolean', description: 'Also count every matching entry (slower)' },
      },
    },
  },
];

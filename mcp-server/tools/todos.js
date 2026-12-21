/**
 * Todo Tools
 * MCP tools for managing personal todos (todo list)
 *
 * Todos are lightweight personal tasks for quick capture.
 * They can later be promoted to full project tasks via move_to_project.
 *
 * Consolidated: manage_todo (create/update/complete/move_to_project/move_to_workspace) + list_todos
 * E-265: due dates and reminders (dueDate, remindAt, remindBeforeDue).
 * E:384: todos per workspace. Each person has a private desk in each workspace
 * they use (workspaceId); without one, the personal workspace as before.
 */

export const TODO_TOOLS = [
  {
    name: 'manage_todo',
    description: 'Create, update, complete, or promote personal todos. ' +
      'Todos are lightweight tasks for quick capture that can be promoted to project tasks. ' +
      'create and update take a due date and a reminder: remindAt fires once at a time you give, ' +
      'remindBeforeDue fires that long before the due date and follows it if it moves. ' +
      'Times without an offset ("2026-10-02T09:00") are read in the person\'s own timezone; the ' +
      'response says which zone was used and warns when none is set and UTC was assumed — tell ' +
      'your person rather than guessing. For something that repeats, use manage_recurring_task. ' +
      'Todos live on the person\'s private desk in a workspace: pass workspaceId to keep one in a ' +
      'team workspace (default: their personal workspace), and move_to_workspace to move it to ' +
      'their desk in another.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['create', 'update', 'complete', 'move_to_project', 'move_to_workspace'],
          description: 'Action to perform',
        },
        // --- Identifiers ---
        todoId: {
          type: 'string',
          description: 'Todo ID (required for update, complete, move_to_project, move_to_workspace)',
        },
        workspaceId: {
          type: 'string',
          description: 'Workspace whose desk holds the todo (create). Each person has a private desk in each ' +
            'workspace they use; omit for their personal workspace, the default. A team-scoped key ' +
            'works only in its own workspace. For move_to_workspace: the workspace to move it to.',
        },
        // --- Create fields ---
        title: {
          type: 'string',
          description: 'Todo title (required for create; optional on update)',
        },
        description: {
          type: 'string',
          description: 'Optional description or notes — supports markdown (create, update)',
        },
        priority: {
          type: 'string',
          enum: ['low', 'medium', 'high', 'urgent'],
          description: 'Priority (update only)',
        },
        // --- Due date and reminder (create, update) ---
        dueDate: {
          type: 'string',
          description: 'When it is due (create, update): a date "2026-10-02" (= end of that day in the ' +
            'person\'s timezone), a local time "2026-10-02T17:00", or an ISO instant with offset. ' +
            'On update, "" clears it.',
        },
        remindAt: {
          type: 'string',
          description: 'Add a one-off reminder (create, update): a local time "2026-10-02T09:00" ' +
            '(read in the person\'s timezone) or an ISO instant with offset "2026-10-02T07:00:00Z".',
        },
        remindBeforeDue: {
          type: 'string',
          description: 'Add a reminder this long before the due date (create, update): "1d", "2h", ' +
            '"1w", "3d12h". It moves when the due date moves, and waits while there is none.',
        },
        timezone: {
          type: 'string',
          description: 'IANA zone ("Europe/Paris") for dueDate/remindAt local times. Omit to use the ' +
            'person\'s own timezone.',
        },
        // --- Move to project fields ---
        projectId: {
          type: 'string',
          description: 'Target project ID (required for move_to_project)',
        },
        epicId: {
          type: 'string',
          description: 'Optional epic to assign the task to (move_to_project only)',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'list_todos',
    description: 'List personal todos from your todo list. Returns active todos by default. ' +
      'Without workspaceId: the personal workspace\'s todos. With a workspace id: your desk there. ' +
      'With "all": every workspace you (or this key) can reach, newest first, one page at a time, ' +
      'each todo naming its workspaceId and workspaceName.',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['active', 'completed', 'all'],
          description: 'Filter by status (default: active)',
        },
        workspaceId: {
          type: 'string',
          description: 'A workspace id, or "all" for the combined list across workspaces',
        },
        limit: {
          type: 'number',
          description: 'Page size for workspaceId "all" (default 50, max 200)',
        },
        offset: {
          type: 'number',
          description: 'Rows to skip for workspaceId "all"; the answer says hasMore and total',
        },
      },
    },
  },
];

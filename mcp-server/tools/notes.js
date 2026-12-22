/**
 * Note Tools (E-204)
 * MCP tools for the calling user's personal notes.
 *
 * Notes are PRIVATE to the user: they live on the user's own desk in a
 * workspace (their personal workspace unless workspaceId names another, E:384),
 * are never visible to teammates unless the owner shares one, read only, with
 * people or teams of its workspace (T:5029), and are reachable from any
 * organization.
 * Content goes in and comes out as markdown. A note can be
 * promoted into a task, bug or epic in a real project, which links the new
 * item back to the note.
 *
 * Kept to four tools on purpose — every tool costs context in every session:
 * list_notes + get_note (reads), manage_note, manage_note_folder.
 */

const PRIVACY =
  'Notes are the user\'s PRIVATE scratch notes, never shown to teammates unless the user ' +
  'shares one. Each person ' +
  'has a desk in each workspace they use; without workspaceId notes live in their ' +
  'personal workspace, the same whichever organization is active.';

const MARKDOWN_FORMAT =
  'Checklists are GFM task items (`- [ ] todo`, `- [x] done`). References to ' +
  'tasks, epics, projects or goals are links like ' +
  '`[#Fix login bug](ezmodo://task/<entityId>?org=<orgId>&number=42)`; a promoted ' +
  'reference uses `ezmodo://ref/<type>/<id>?org=<orgId>`. Keep these links ' +
  'unchanged when rewriting a note — removing one removes the reference and its ' +
  'backlink. To add a reference, write the same link with the entity\'s type, id ' +
  'and organization id.';

const MARKDOWN_SAFETY =
  'Some notes hold formatting markdown cannot represent (underline, @user ' +
  'mentions, highlight, tables); for those get_note returns markdownLossless: ' +
  'false and their content is an approximation.';

export const NOTE_TOOLS = [
  {
    name: 'list_notes',
    description: `List the user's personal notes (title, snippet, pin, folder). ${PRIVACY} ` +
      'Use get_note for a note\'s full markdown content.',
    inputSchema: {
      type: 'object',
      properties: {
        folderId: {
          type: 'string',
          description: 'Only notes in this note folder. "root" = notes not in any folder. ' +
            'Omit for all notes.',
        },
        query: {
          type: 'string',
          description: 'Case-insensitive match on title or snippet',
        },
        limit: {
          type: 'number',
          description: 'Maximum notes to return',
        },
        workspaceId: {
          type: 'string',
          description: 'A workspace id: your notes on your desk there. "all": every workspace you ' +
            '(or this key) can reach, pinned first, each note naming its workspaceId and ' +
            'workspaceName. Omit for your personal workspace.',
        },
        offset: {
          type: 'number',
          description: 'Rows to skip for workspaceId "all" or sharedWithMe; the answer says hasMore and total',
        },
        sharedWithMe: {
          type: 'boolean',
          description: 'List the notes other people shared with you (read only), with each ' +
            'owner and workspace, instead of your own',
        },
      },
    },
  },
  {
    name: 'get_note',
    description: `Get one personal note with its full content as markdown. ${MARKDOWN_FORMAT} ` +
      `${MARKDOWN_SAFETY} Check markdownLossless before rewriting a note with manage_note ` +
      'content: when it is false, use append instead. Also opens a note someone shared ' +
      `with you: access is "view" (read only, never edit it) or "owner". ${PRIVACY}`,
    inputSchema: {
      type: 'object',
      properties: {
        noteId: {
          type: 'string',
          description: 'Note ID (required)',
        },
      },
      required: ['noteId'],
    },
  },
  {
    name: 'manage_note',
    description: `Create, edit, move, pin, delete, promote or share a personal note. ${PRIVACY} ` +
      'Content is markdown. "promote" turns the note into a task, bug or epic in a ' +
      'project of the user\'s choosing and links the new item back to the note. ' +
      '"share" lets people or teams of the note\'s workspace READ it (never edit); only ' +
      'its owner shares, and moving it to another workspace stops the sharing.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['create', 'update', 'delete', 'move', 'move_to_workspace', 'pin', 'promote',
            'share', 'unshare', 'list_shares'],
          description: 'Action to perform',
        },
        noteId: {
          type: 'string',
          description: 'Note ID (required for everything except create)',
        },
        title: {
          type: 'string',
          description: 'Note title (create, update). For promote: the new item\'s title ' +
            '(defaults to the note title).',
        },
        content: {
          type: 'string',
          description: 'Markdown body. On update it REPLACES the whole note (create, update). ' +
            'Refused (409 note_not_markdown_safe) on update when the note is not markdown-safe ' +
            '(get_note markdownLossless: false), because replacing it would strip formatting ' +
            `markdown cannot hold — use append instead. ${MARKDOWN_FORMAT}`,
        },
        append: {
          type: 'string',
          description: 'Markdown appended to the end of the note, keeping what is there (update). ' +
            'Safe on every note, including ones that are not markdown-safe.',
        },
        folderId: {
          type: 'string',
          description: 'Note folder (create, move). For move, "root" or "" moves the note ' +
            'out of any folder.',
        },
        workspaceId: {
          type: 'string',
          description: 'Workspace whose desk holds the note (create; omit for the personal ' +
            'workspace). For move_to_workspace: the workspace to move it to (it lands outside ' +
            'any folder).',
        },
        userIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'share: user ids of active members of the note\'s workspace',
        },
        teamIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'share: team ids of the note\'s workspace; whoever is in the team can read it',
        },
        shareId: {
          type: 'string',
          description: 'unshare: the share to remove (from list_shares or share)',
        },
        isPinned: {
          type: 'boolean',
          description: 'Pin state (pin; default true — pass false to unpin)',
        },
        // --- Promote fields ---
        kind: {
          type: 'string',
          enum: ['task', 'bug', 'epic'],
          description: 'What to promote the note into (required for promote)',
        },
        organizationId: {
          type: 'string',
          description: 'Organization of the target project (required for promote)',
        },
        projectId: {
          type: 'string',
          description: 'Target project (required for promote)',
        },
        description: {
          type: 'string',
          description: 'New item\'s description, markdown (promote; defaults to the note\'s text)',
        },
        priority: {
          type: 'string',
          enum: ['low', 'medium', 'high', 'urgent'],
          description: 'New task/bug\'s priority (promote; ignored for kind epic, which has no priority)',
        },
        epicId: {
          type: 'string',
          description: 'Epic to put the new task/bug in (promote, kind task|bug; rejected for kind epic)',
        },
        featureId: {
          type: 'string',
          description: 'Feature to link the new item to (promote; same organization). Required for ' +
            'kind epic when the project requires every epic to be linked to a Feature — find one ' +
            'with search_features. For task/bug the created task is linked to it.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'manage_note_folder',
    description: 'List, create, rename, move or delete the folders that organize the user\'s ' +
      'personal notes (separate from project document folders). Deleting a folder never ' +
      'deletes notes: its notes and subfolders move up to its parent.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'create', 'rename', 'move', 'delete'],
          description: 'Action to perform',
        },
        folderId: {
          type: 'string',
          description: 'Folder ID (required for rename, move, delete)',
        },
        name: {
          type: 'string',
          description: 'Folder name (required for create, rename)',
        },
        parentId: {
          type: 'string',
          description: 'Parent folder (create, move). For move, "root" or "" moves it to the top level.',
        },
        workspaceId: {
          type: 'string',
          description: 'Workspace whose desk the folders are on (list, create; omit for the ' +
            'personal workspace). Rename, move and delete find the folder by id.',
        },
      },
      required: ['action'],
    },
  },
];

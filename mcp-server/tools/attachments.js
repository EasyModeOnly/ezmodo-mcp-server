/**
 * Attachment Tools (E-21 #158)
 * MCP tools for AI agents to read and manage file attachments on any entity.
 *
 * Read/manage only: agents can list attachments, fetch signed download/preview
 * URLs, and delete attachments. Files are CREATED via the app's two-phase
 * signed-URL upload flow, not through MCP (byte uploads don't belong in tool
 * args), so there is deliberately no upload tool.
 */

// The ATTACHABLE set, NOT the linkable set — deliberately not LINKABLE_TYPES
// (tools/linkable-types.js). Attachments only exist on these four entities;
// offering the 14 linkable types would advertise combinations the API rejects.
const ENTITY_TYPES = ['task', 'epic', 'goal', 'project'];

export const ATTACHMENT_TOOLS = [
  {
    name: 'list_attachments',
    description:
      'List file attachments. Two modes: (1) pass entityType + entityId to list ' +
      'the files on ONE entity (task/epic/goal/project), or (2) pass projectId to ' +
      'get the PROJECT-WIDE aggregate — the files across the project\'s tasks, ' +
      'epics, documents, goals, and the project itself, each enriched with its ' +
      'source entity (entityTitle / entityNumber; a task\'s file also names its ' +
      'epic: epicId / epicNumber / epicTitle). The aggregate is paged, newest ' +
      'first: 50 files by default (limit, max 500); read total and hasMore, and ' +
      'pass offset for the next page. Project mode also filters on the server: ' +
      'q searches file names, the task or epic a file is on (title, or a ref ' +
      'like T:12 / E:3; an epic includes its tasks\' files) and each row says ' +
      'matchedVia (name|task|epic); epicId, taskId, entityKind, notOnAnyTask, ' +
      'category, addedFrom/addedTo, unused and sort narrow or order it; total ' +
      'and totalSize count every match. Document images are included unless ' +
      'documentImages says exclude or only. Returns attachment metadata (id, ' +
      'name, mimeType, size, storagePath, uploadedAt, entityType, entityId).',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description:
            'Project ID for the project-wide aggregate view. Mutually exclusive ' +
            'with entityType/entityId — supply this OR the entity pair.',
        },
        entityType: {
          type: 'string',
          enum: ENTITY_TYPES,
          description: 'Entity type for single-entity mode (with entityId).',
        },
        entityId: {
          type: 'string',
          description: 'Entity ID for single-entity mode (with entityType).',
        },
        limit: {
          type: 'number',
          description: 'Project mode: files per page (default 50, max 500).',
        },
        offset: {
          type: 'number',
          description: 'Project mode: files to skip, for the next page (default 0).',
        },
        q: {
          type: 'string',
          description:
            'Project mode: search file names and the title of the task or epic ' +
            'a file is on; a ref (T:12, E:3) lists that task\'s or epic\'s files.',
        },
        epicId: {
          type: 'string',
          description: 'Project mode: the epic\'s own files and its tasks\' files.',
        },
        taskId: {
          type: 'string',
          description: 'Project mode: one task\'s files.',
        },
        entityKind: {
          type: 'string',
          enum: ['task', 'epic', 'document', 'goal', 'project'],
          description: 'Project mode: only files on this kind of item.',
        },
        notOnAnyTask: {
          type: 'boolean',
          description: 'Project mode: only the project\'s own files (on no task, epic, document or goal).',
        },
        category: {
          type: 'string',
          enum: ['images', 'pdfs', 'documents', 'spreadsheets', 'archives', 'video', 'other', 'cloud'],
          description: 'Project mode: one type of file; cloud = Google Drive and OneDrive links.',
        },
        addedFrom: {
          type: 'string',
          description: 'Project mode: added on or after this date (YYYY-MM-DD, UTC) or time (RFC 3339).',
        },
        addedTo: {
          type: 'string',
          description: 'Project mode: added on or before this date (YYYY-MM-DD, UTC), or before this RFC 3339 time.',
        },
        unused: {
          type: 'boolean',
          description:
            'Project mode: true = only document images no version of their document uses; ' +
            'false = all but those.',
        },
        documentImages: {
          type: 'string',
          enum: ['include', 'exclude', 'only'],
          description: 'Project mode: images in the project\'s documents (default include).',
        },
        sort: {
          type: 'string',
          enum: ['newest', 'name', 'size'],
          description: 'Project mode: order (default newest; size = largest first).',
        },
      },
      // Server requires either projectId or (entityType + entityId).
      required: [],
    },
  },
  {
    name: 'get_attachment_url',
    description:
      'Get a short-lived signed URL for an attachment so its contents can be ' +
      'fetched. By default the URL force-downloads the file; pass ' +
      'disposition:"inline" for a preview URL that renders in the browser — ' +
      'honored only for safe types (raster images + PDF), otherwise it still ' +
      'downloads. Get the attachmentId from list_attachments.',
    inputSchema: {
      type: 'object',
      properties: {
        attachmentId: {
          type: 'string',
          description: 'The attachment ID (from list_attachments).',
        },
        disposition: {
          type: 'string',
          enum: ['attachment', 'inline'],
          description:
            'attachment (default) = force download; inline = preview URL for ' +
            'safe types (images/PDF).',
        },
      },
      required: ['attachmentId'],
    },
  },
  {
    name: 'delete_attachment',
    description:
      'Delete an attachment by ID. Soft-deletes the metadata, removes the stored ' +
      'file, and releases the org\'s tracked storage usage. Get the attachmentId ' +
      'from list_attachments.',
    inputSchema: {
      type: 'object',
      properties: {
        attachmentId: {
          type: 'string',
          description: 'The attachment ID to delete (from list_attachments).',
        },
      },
      required: ['attachmentId'],
    },
  },
];

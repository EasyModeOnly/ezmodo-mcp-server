/**
 * Documentation Tools
 * MCP tools for managing project documentation, versions, and templates
 */

import { LINKS_ARRAY_SCHEMA, RELATED_ITEM_SCHEMA } from './link-params.js';

// The deprecated related-item params without the per-property prose `links`
// already carries: same structure, enum by reference. tools/list is paid for
// by every client on every session (T:4208).
const withoutPropertyDescriptions = (schema) => ({
  ...schema,
  properties: Object.fromEntries(Object.entries(schema.properties).map(([key, prop]) => {
    const brief = { ...prop };
    delete brief.description;
    return [key, brief];
  })),
});
const RELATED_ITEM_BRIEF = withoutPropertyDescriptions(RELATED_ITEM_SCHEMA);

/**
 * Folder contents filters (E-343 #3958), shared by get_document's list mode
 * and list_org_documents: they run on the server over the whole folder, so a
 * filtered page never misses a match that sat on a later page.
 */
const CONTENTS_FILTER_PROPERTIES = {
  q: {
    type: 'string',
    description: 'Search titles, summaries and child folder names',
  },
  statuses: {
    type: 'array',
    items: { type: 'string', enum: ['draft', 'in_review', 'published', 'archived'] },
    description: '["in_review"] is what waits for review',
  },
  types: {
    type: 'array',
    items: { type: 'string' },
    description: 'Document types, e.g. ["guide", "adr"]',
  },
  ownerIds: {
    type: 'array',
    items: { type: 'string' },
    description: 'Creators\' user ids',
  },
  tagIds: {
    type: 'array',
    items: { type: 'string' },
    description: 'Any of these tag ids',
  },
  sort: {
    type: 'string',
    enum: ['manual', 'updated', 'name', 'created'],
    description: '"manual" (drag order, default), "updated"/"created" (newest first), "name" (A to Z)',
  },
  dir: { type: 'string', enum: ['asc', 'desc'], description: 'Overrides the sort\'s natural direction' },
  cursor: {
    type: 'string',
    description: 'nextCursor, same filters and sort. Continue while hasMore: a page can be short when ' +
      'documents are hidden from you.',
  },
  includeIndex: {
    type: 'boolean',
    description: 'Include the folder\'s index page (default left out)',
  },
};

export const DOCUMENT_TOOLS = [
  {
    name: 'manage_document',
    description: 'Create or update markdown documents. To change one, prefer `edits` (find-and-replace on ' +
      'get_document\'s markdown) or, in a checkout, edit the .ezmodo/docs file and send ' +
      'fromFile:true; with expectedUpdatedAt a newer save is not overwritten (409). `content` on ' +
      'update replaces the whole body (create_version first for a checkpoint). Embed a diagram with ' +
      'a ```diagram-ref fence holding its id. Editing a PUBLISHED document makes a draft; ' +
      'submit_for_review asks a person to publish (agents cannot). add_image: documentId, alt, ' +
      'filePath or base64+mimeType, and a position. In how-tos, one screenshot per step, cropped to ' +
      'what the reader must find. Published pages are public: look at every image first; never real ' +
      'customer data, secrets (keys, tokens, passwords, signed URLs, even partly masked) or private ' +
      'things; crop or skip, do not blur. import: one .md or .zip; each .md becomes a DRAFT, ' +
      'existing documents never change (clashing titles get " (imported)"), the rest is listed in ' +
      'notCarried; run dryRun:true first. export: documentId, folderId, projectId alone or ' +
      'organizationId alone (the workspace docs), as md or pdf (max 500); written to ' +
      '.ezmodo/exports/ in a checkout, else base64 up to 5 MB.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'create', 'update', 'create_version', 'restore', 'submit_for_review', 'withdraw_review',
            'discard_edits', 'add_image', 'import', 'export',
          ],
          description: '"create_version" (note?) saves a named checkpoint. "restore" (historyEntryId, from ' +
            'get_document includeHistory; check with diffFrom) makes an old version current. ' +
            '"submit_for_review" (note?) asks a person to publish; "withdraw_review" takes it back. ' +
            '"discard_edits" (expectedUpdatedAt) reverts a published document\'s draft.',
        },
        projectId: {
          type: 'string',
          description: 'Create and import take projectId or organizationId',
        },
        organizationId: {
          type: 'string',
          description: 'Without projectId: an org-scoped document (areas: get_org_areas); type "adr" or ' +
            '"how-it-works" without folderId files into that area. Alone on export, exports the ' +
            'workspace docs root.',
        },
        documentId: {
          type: 'string',
          description: 'Required except for create and import',
        },
        note: {
          type: 'string',
          description: 'submit_for_review: what changed and why; create_version: the version\'s name',
        },
        historyEntryId: {
          type: 'string',
          description: 'restore',
        },
        format: {
          type: 'string',
          enum: ['md', 'pdf'],
          description: 'Required for export',
        },
        includeSubfolders: {
          type: 'boolean',
          description: 'export of a folder or root (default true)',
        },
        version: {
          type: 'string',
          enum: ['current', 'published'],
          description: 'export: "current" (default, drafts included) or each document\'s published copy',
        },
        filePath: {
          type: 'string',
          description: 'add_image, import (.md or .zip): a file in this checkout (no symlinks); images up to 10 ' +
            'MB, import 22 MB. Over the remote connector use base64.',
        },
        base64: {
          type: 'string',
          description: 'add_image (with mimeType), import (with name): the file\'s bytes',
        },
        name: {
          type: 'string',
          description: 'import: the file\'s name, required with base64 (its extension decides how it is read)',
        },
        dryRun: {
          type: 'boolean',
          description: 'import: return the plan without writing',
        },
        mimeType: {
          type: 'string',
          enum: ['image/png', 'image/jpeg', 'image/gif', 'image/webp'],
          description: 'add_image: required with base64',
        },
        alt: {
          type: 'string',
          description: 'Required for add_image: what the image shows and why, in a sentence',
        },
        caption: {
          type: 'string',
          description: 'add_image',
        },
        afterHeading: {
          type: 'string',
          description: 'add_image: below this heading, without the leading #s',
        },
        afterText: {
          type: 'string',
          description: 'add_image: below the block containing this text (must occur exactly once)',
        },
        append: {
          type: 'boolean',
          description: 'add_image: at the end',
        },
        title: {
          type: 'string',
          description: 'Required for create',
        },
        content: {
          type: 'string',
          description: 'Markdown. For a "diagram" document, its mermaid source (bare or fenced).',
        },
        edits: {
          type: 'array',
          description: 'update: in order, all or nothing (max 50); each oldString must occur exactly once. ' +
            'Not with content or fromFile, nor on diagrams.',
          items: {
            type: 'object',
            properties: {
              oldString: { type: 'string' },
              newString: { type: 'string', description: '"" deletes' },
            },
            required: ['oldString', 'newString'],
          },
        },
        expectedUpdatedAt: {
          type: 'string',
          description: 'The updatedAt you read; a newer save gets 409. fromFile sends it for you.',
        },
        fromFile: {
          type: 'boolean',
          description: 'update: push your edits to the .ezmodo/docs file. On conflict yours is kept as ' +
            '<name>.mine.md.',
        },
        type: {
          type: 'string',
          enum: ['setup', 'api', 'architecture', 'troubleshooting', 'guide', 'diagram', 'description', 'adr', 'how-it-works', 'other'],
          description: '"diagram": content is mermaid source, or "excalidraw"/"sitemap" for an empty one. ' +
            '"adr": org-scoped decision record (organizationId). "how-it-works": org overview. "description" ' +
            'is system-managed.',
          default: 'guide',
        },
        publicAccess: {
          type: 'boolean',
          default: true,
        },
        folderId: {
          type: 'string',
          description: 'Also the import target or folder to export',
        },
        isIndex: {
          type: 'boolean',
          description: 'The folder\'s index page (one per folder)',
        },
        order: {
          type: 'number',
          description: 'Lower sorts first; auto on create',
        },
        tagIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Tag ids, not names. On update REPLACES the set; [] clears.',
        },
        relatedTaskIds: {
          type: 'array',
          items: { type: 'string' },
        },
        summary: {
          type: 'string',
        },
        keyPoints: {
          type: 'array',
          items: { type: 'string' },
        },
        aiContext: {
          type: 'object',
          description: 'Alternative to top-level summary/keyPoints',
          properties: {
            summary: { type: 'string' },
            keyPoints: { type: 'array', items: { type: 'string' } },
            relatedTasks: { type: 'array', items: { type: 'string' } },
            relatedDocs: { type: 'array', items: { type: 'string' } },
          },
        },
        links: LINKS_ARRAY_SCHEMA,
        addRelatedItem: {
          ...RELATED_ITEM_BRIEF,
          description: 'DEPRECATED: use manage_link',
        },
        removeRelatedItem: {
          ...RELATED_ITEM_BRIEF,
          description: 'DEPRECATED: use manage_link',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'list_org_documents',
    description: 'List an organization\'s ORG-SCOPED (project-less) documents (E-195). ' +
      'These are documents created with organizationId and no projectId — e.g. cross-project ' +
      'ADRs and "how it works" overviews living in the org\'s reserved document areas ' +
      '(Goals, Features, ADRs, How it works; see get_org_areas). ' +
      'Optionally filter to a single area/folder via folderId. ' +
      'With q, statuses, types, ownerIds, tagIds, sort or cursor it lists ONE folder (folderId, or the ' +
      'workspace root) like the web\'s folder page: child folders first with item counts, then a page of ' +
      'documents with summary, owner, status, hasUnpublishedEdits and restricted, plus total and nextCursor.',
    inputSchema: {
      type: 'object',
      properties: {
        organizationId: {
          type: 'string',
          description: 'Organization ID (required)',
        },
        ...CONTENTS_FILTER_PROPERTIES,
        folderId: {
          type: 'string',
          description: 'Optional area/folder ID to scope the list to. Omit to list all of ' +
            'the org\'s project-less documents.',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of documents to return (default 50, max 100)',
        },
      },
      required: ['organizationId'],
    },
  },
  {
    name: 'manage_document_template',
    description: 'Create or delete custom document templates. Templates provide pre-built ' +
      'document structures for common use cases.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['create', 'delete'],
          description: 'Action to perform',
        },
        // --- Identifiers ---
        templateId: {
          type: 'string',
          description: 'Template ID (required for delete)',
        },
        // --- Create fields ---
        name: {
          type: 'string',
          description: 'Template name (required for create)',
        },
        description: {
          type: 'string',
          description: 'Brief description of what this template is for (create only)',
        },
        content: {
          type: 'string',
          description: 'Template content in markdown format. Use {{PLACEHOLDER}} for variable parts. (required for create)',
        },
        category: {
          type: 'string',
          enum: ['api', 'architecture', 'guide', 'troubleshooting', 'setup', 'other'],
          description: 'Template category (create only)',
          default: 'other',
        },
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: 'Tags for categorizing the template (create only)',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'get_document',
    description: 'One document (documentId, or projectId + slug), or a project\'s documents (projectId). ' +
      'folderId lists one folder (omit for the root) with server-side filters over the whole folder; the ' +
      'answer has child folders with counts, documents, total and nextCursor/hasMore. A single document is ' +
      'saved to .ezmodo/docs/ and its path returned: edit the file, then manage_document update ' +
      'fromFile:true. Unpushed edits are never overwritten unless overwriteLocal:true. History: ' +
      'includeHistory lists versions (no bodies), historyEntryId reads one, diffFrom (+ diffTo, default ' +
      'current) diffs two; prefer a diff to reading both. A single lookup returns `access`; when ' +
      '`accessNotice` says it is restricted, don\'t copy its content where others can read it.',
    inputSchema: {
      type: 'object',
      properties: {
        documentId: {
          type: 'string',
          description: 'Single lookup',
        },
        projectId: {
          type: 'string',
          description: 'List mode, or with slug for a single lookup',
        },
        slug: {
          type: 'string',
          description: 'Single lookup, with projectId',
        },
        overwriteLocal: {
          type: 'boolean',
          description: 'Discard unpushed edits in the .ezmodo/docs file',
        },
        format: {
          type: 'string',
          enum: ['markdown', 'body'],
          description: '"body" is the raw ProseMirror JSON (for editor clients)',
          default: 'markdown',
        },
        // --- List mode filters ---
        folderId: {
          type: 'string',
          description: 'List this folder (omit with a filter for the root)',
        },
        limit: {
          type: 'number',
          description: 'Folder listing page size (default 50, max 200)',
        },
        ...CONTENTS_FILTER_PROPERTIES,
        docType: {
          type: 'string',
          enum: ['setup', 'api', 'architecture', 'troubleshooting', 'guide', 'diagram', 'process', 'context', 'other'],
          description: 'List mode filter',
        },
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: 'List mode filter',
        },
        status: {
          type: 'string',
          enum: ['draft', 'in_review', 'published', 'archived'],
          description: 'List mode filter',
        },
        // --- History fields (E-300) ---
        includeHistory: {
          type: 'boolean',
          description: 'Version history, newest first, no bodies',
        },
        includeVersions: {
          type: 'boolean',
          description: 'Alias of includeHistory',
        },
        historyEntryId: {
          type: 'string',
          description: 'Read this version (an id from includeHistory)',
        },
        diffFrom: {
          type: 'string',
          description: 'History entry id; returns changed fields and line hunks',
        },
        diffTo: {
          type: 'string',
          description: 'History entry id (default current)',
        },
        versionNumber: {
          type: 'number',
          description: 'DEPRECATED: use historyEntryId. N-th newest entry (1 = newest).',
        },
        historyLimit: {
          type: 'number',
          description: 'Max entries for includeHistory',
        },
        versionLimit: {
          type: 'number',
          description: 'Alias of historyLimit',
        },
      },
    },
  },
  {
    name: 'get_document_template',
    description: 'Retrieve a single template by ID, or list all templates. ' +
      'Provide templateId for single lookup, or omit to list all.',
    inputSchema: {
      type: 'object',
      properties: {
        templateId: {
          type: 'string',
          description: 'Template ID for single lookup',
        },
        // --- List filters ---
        category: {
          type: 'string',
          enum: ['api', 'architecture', 'guide', 'troubleshooting', 'setup', 'other'],
          description: 'Filter templates by category (list mode only)',
        },
        type: {
          type: 'string',
          enum: ['system', 'custom'],
          description: 'Filter by template type: system (built-in) or custom (user-created) (list mode only)',
        },
      },
    },
  },
];

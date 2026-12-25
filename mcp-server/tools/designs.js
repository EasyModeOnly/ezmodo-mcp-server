/**
 * Design Tools
 * MCP tools for Designs (the in-product living design system).
 *
 * A Design is an AI-authored HTML/CSS artifact that captures the product's house
 * style. kind ∈ theme|component|page. A design belongs to a project (E-326); what
 * a workspace shares lives in its shared-library project, which every project
 * sees. Designs LINK to features and other artifacts via the generic link graph —
 * they do not contain them.
 *
 * An agent should read the design system (get_design_system) to learn the
 * established house style before authoring or designing any new UI, so new
 * designs match the existing theme + components.
 */

import { LINKABLE_TYPES } from './linkable-types.js';
import { LINKS_ARRAY_SCHEMA } from './link-params.js';

export const DESIGN_TOOLS = [
  {
    name: 'manage_design',
    description: 'Create, update or delete a Design (an AI-authored HTML/CSS artifact: theme, ' +
      'component or page), or link it to features, epics, tasks and the like. A design belongs to a ' +
      'project; ones every project uses (house theme, shared components) go in the shared-library ' +
      'project. Call get_design_system before authoring, to learn the house style. To change a design ' +
      'send `edits` (find-and-replace), not the whole html/css, plus expectedUpdatedAt. Create and ' +
      'update return the summary and new updatedAt, not the markup. "restore" makes an older version ' +
      'current (find it with get_design includeHistory:true, check it with diffFrom). "paths" sets the ' +
      'code paths a THEME owns, so a project can have several: get_design_system picks the theme ' +
      'owning the longest prefix of the file being written; one with no paths is the default. A ' +
      'component belongs to the theme above it (parentDesignId).',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['create', 'update', 'delete', 'link', 'unlink', 'restore', 'paths', 'set_approval'],
          description: 'link/unlink: designId + targetType + targetId. restore: designId + ' +
            'historyEntryId + expectedUpdatedAt. paths: designId + paths + pathsMode. set_approval: ' +
            'designId + approval; approval questions about the design set it too.',
        },
        // --- Identifiers ---
        organizationId: {
          type: 'string',
          description: 'Required for create',
        },
        designId: {
          type: 'string',
          description: 'Required for every action but create',
        },
        historyEntryId: {
          type: 'string',
          description: 'restore: from get_design includeHistory:true',
        },
        // --- Create / update fields ---
        kind: {
          type: 'string',
          enum: ['theme', 'component', 'page'],
          description: 'Required for create. theme = house style/tokens; component = reusable piece; ' +
            'page = full layout',
        },
        name: {
          type: 'string',
          description: 'Required for create, e.g. "Primary Button"',
        },
        slug: {
          type: 'string',
        },
        html: {
          type: 'string',
          description: 'Markup, usually Tailwind-classed',
        },
        css: {
          type: 'string',
        },
        description: {
          type: 'string',
          description: 'How it is used; markdown',
        },
        parentDesignId: {
          type: 'string',
          description: 'Design to nest under, e.g. a component\'s theme',
        },
        status: {
          type: 'string',
          enum: ['draft', 'active', 'deprecated'],
          description: 'Default "draft"',
        },
        approval: {
          type: 'string',
          enum: ['waiting', 'changes_requested', 'approved', 'none'],
        },
        note: {
          type: 'string',
          description: 'set_approval',
        },
        projectId: {
          type: 'string',
          description: 'Owning project; cannot be cleared. Omitted on create: this checkout\'s ' +
            'project, else the shared library, else refused.',
        },
        fromFiles: {
          type: 'boolean',
          description: 'Update from the files get_design wrote to .ezmodo/designs/<slug>/: only edited ' +
            'fields, conditional on the downloaded version. Not with html/css/description/edits. On a ' +
            'conflict the files are refreshed and yours kept as *.mine.*. Local checkouts only.',
        },
        edits: {
          type: 'array',
          maxItems: 50,
          description: 'Update by find-and-replace; prefer it to resending a field. In order; each ' +
            'oldString must match exactly once, whitespace included. One failure writes nothing.',
          items: {
            type: 'object',
            properties: {
              field: { type: 'string', enum: ['html', 'css', 'description'] },
              oldString: { type: 'string' },
              newString: { type: 'string' },
            },
            required: ['field', 'oldString', 'newString'],
          },
        },
        expectedUpdatedAt: {
          type: 'string',
          description: 'The updatedAt you read, exactly (update, set_approval; required for restore). A design ' +
            'changed since is refused with 409, not overwritten: fetch, reapply, retry. Always send it.',
        },
        // --- link / unlink fields ---
        targetType: {
          type: 'string',
          enum: LINKABLE_TYPES,
          description: 'Required for link, unlink',
        },
        targetId: {
          type: 'string',
          description: 'Required for link, unlink',
        },
        // --- create-time link fields ---
        linkToType: {
          type: 'string',
          enum: LINKABLE_TYPES,
          description: 'Create: link the new design to this type',
        },
        linkToId: {
          type: 'string',
          description: 'Create, with linkToType',
        },
        links: LINKS_ARRAY_SCHEMA,
        // --- paths fields (E-328) ---
        paths: {
          type: 'array',
          items: { type: 'string' },
          description: 'paths: repo-relative files or folders, e.g. ["mobile/"]. Two active themes in ' +
            'a project cannot share one (refused, naming the owner).',
        },
        pathsMode: {
          type: 'string',
          enum: ['add', 'remove', 'replace'],
          description: 'Default "add". "replace" sets the whole list; [] clears it (a default theme).',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'get_design',
    description: 'Retrieve Designs in full (html, css, description). Pass designId for one, designIds ' +
      'for up to 10 in one call (e.g. the components you picked from get_design_system\'s index), ' +
      'or linkedType + linkedId to list the designs linked to an entity such as a feature (summaries ' +
      'unless includeContent is true). In a local checkout the content is WRITTEN to ' +
      '.ezmodo/designs/<slug>/ (index.html, styles.css, notes.md) and the response gives the paths ' +
      'instead: read the files you need, edit them, and push with manage_design update fromFiles:true. ' +
      'Elsewhere (or with inline:true) it is returned inline; then keep the updatedAt of any design ' +
      'you intend to change and send it as expectedUpdatedAt. History (designId): includeHistory lists ' +
      'versions, newest first, without markup; historyEntryId returns one past version inline and ' +
      'read-only (never written to the local files); diffFrom (+ diffTo, omitted = current) compares ' +
      'versions as line hunks for html, css and description. Prefer a diff to reading two versions.',
    inputSchema: {
      type: 'object',
      properties: {
        designId: {
          type: 'string',
          description: 'Design ID for a single lookup. A design slug also works when organizationId is given. ' +
            'The response carries webUrl: give that to the user rather than building a link yourself.',
        },
        designIds: {
          type: 'array',
          items: { type: 'string' },
          maxItems: 10,
          description: 'Up to 10 design IDs to fetch in full in one call',
        },
        organizationId: {
          type: 'string',
          description: 'Organization ID (optional; scopes a linkedType + linkedId lookup, and lets designId be a slug)',
        },
        linkedType: {
          type: 'string',
          enum: LINKABLE_TYPES,
          description: 'List designs linked to this entity type (requires linkedId), ' +
            'e.g. all designs on a feature',
        },
        linkedId: {
          type: 'string',
          description: 'ID of the entity to list linked designs for (requires linkedType)',
        },
        includeLinks: {
          type: 'boolean',
          description: 'If true (single lookup), also return the design\'s linked artifacts',
        },
        inline: {
          type: 'boolean',
          description: 'Return the content in the response instead of writing local files ' +
            '(designId / designIds). Default false.',
        },
        overwriteLocal: {
          type: 'boolean',
          description: 'Replace local files that hold edits never pushed (designId / designIds). ' +
            'Default false: such files are left alone and the response says so.',
        },
        // --- History (designId, E-300) ---
        includeHistory: {
          type: 'boolean',
          description: 'Also list the design\'s version history, newest first, without markup (designId)',
        },
        historyLimit: {
          type: 'number',
          description: 'Maximum number of history entries to list with includeHistory',
        },
        historyBefore: {
          type: 'string',
          description: 'includeHistory paging: list entries changed before this time. Pass the ' +
            'historyNextBefore value from the previous page (given when historyHasMore is true).',
        },
        historyEntryId: {
          type: 'string',
          description: 'Return one past version inline (designId): a history entry id from includeHistory',
        },
        includeApprovalHistory: {
          type: 'boolean',
          description: 'Also list the design\'s approval changes, newest first (designId): from, to, ' +
            'source, note, actor, at. At most 10.',
        },
        diffFrom: {
          type: 'string',
          description: 'Diff from this history entry id (designId). Returns changed fields and html, css ' +
            'and description as line hunks.',
        },
        diffTo: {
          type: 'string',
          description: 'Diff to this history entry id. Omit to diff against the current version. Needs diffFrom.',
        },
        includeContent: {
          type: 'boolean',
          description: 'linkedType mode: return full html/css/description instead of summaries ' +
            '(default false). Prefer fetching the few you need by designIds.',
        },
        // --- List filters (linkedType mode) ---
        projectId: {
          type: 'string',
          description: 'Filter to a single project\'s designs',
        },
        kind: {
          type: 'string',
          enum: ['theme', 'component', 'page'],
          description: 'Filter by design kind',
        },
        status: {
          type: 'string',
          enum: ['draft', 'active', 'deprecated'],
          description: 'Filter by status',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results',
        },
      },
    },
  },
  {
    name: 'list_designs',
    description: 'List an organization\'s Designs, optionally filtered by project, kind, status, theme ' +
      'surface, source, approval or a search. Returns one summary row per design (id, name, kind, status, ' +
      'approval, approvalEdited, openQuestionCount, summary, size, updatedAt), not its markup: fetch the ones you need ' +
      'with get_design designIds. Paged: the answer carries total, hasMore and deprecatedCount; pass ' +
      'offset to read further. unit:"family" lists one row per family (a root and its descendants); ' +
      'membersOf pages one family\'s members.',
    inputSchema: {
      type: 'object',
      properties: {
        organizationId: {
          type: 'string',
          description: 'Organization ID (required)',
        },
        projectId: {
          type: 'string',
          description: 'Filter to a single project\'s designs',
        },
        kind: {
          type: 'string',
          enum: ['theme', 'component', 'page'],
          description: 'Filter by design kind',
        },
        status: {
          type: 'string',
          enum: ['draft', 'active', 'deprecated'],
          description: 'Filter by status',
        },
        includeOrgWide: {
          type: 'boolean',
          description: 'When filtering by projectId, also include the designs that project sees from ' +
            'the workspace\'s shared library',
        },
        includeContent: {
          type: 'boolean',
          description: 'Return full html/css/description for every design instead of summaries ' +
            '(default false). This can be very large; prefer get_design designIds.',
        },
        statuses: {
          type: 'array',
          items: { type: 'string', enum: ['draft', 'active', 'deprecated'] },
          description: 'Keep designs in any of these statuses, e.g. ["active", "draft"] (instead of status)',
        },
        approval: {
          type: 'array',
          items: { type: 'string', enum: ['waiting', 'changes_requested', 'approved', 'approved_edited', 'none'] },
          description: 'approved_edited: approved, then html or css changed (approved finds them too)',
        },
        search: {
          type: 'string',
          description: 'Case-insensitive substring of the name, slug or description',
        },
        linkedTo: {
          type: 'array',
          items: { type: 'string' },
          description: 'Only designs linked to all of these refs (T:42, E:7, F:3, M:2, DOC:slug)',
        },
        notLinkedTo: {
          type: 'array',
          items: { type: 'string', enum: ['feature', 'epic'] },
          description: 'Only designs linked to no feature / no epic you can see',
        },
        theme: {
          type: 'string',
          description: 'Theme surface: a theme design id (that theme and the designs whose parent chain reaches it ' +
            'first), or "any" for designs under no theme',
        },
        source: {
          type: 'string',
          enum: ['project', 'library'],
          description: 'With projectId: only the project\'s own designs, or only the shared library\'s',
        },
        sortBy: {
          type: 'string',
          enum: ['name', 'kind', 'status', 'createdAt', 'updatedAt', 'approvalAskedAt'],
          description: 'Sort field (default createdAt, newest first); approvalAskedAt asc: waiting longest',
        },
        sortDir: {
          type: 'string',
          enum: ['asc', 'desc'],
          description: 'Sort direction',
        },
        limit: {
          type: 'number',
          description: 'Page size (default 200, max 500)',
        },
        offset: {
          type: 'number',
          description: 'Rows to skip, for the next page',
        },
        unit: {
          type: 'string',
          enum: ['design', 'family'],
          description: 'family: one row per family with familySize, familyWaitingCount, rootMatched and ' +
            'matchedMemberIds (members matching the filters); total counts families',
        },
        membersOf: {
          type: 'string',
          description: 'A design id: its descendants in tree order (depth, matched), 12 per page; ' +
            'the filters mark which match',
        },
        matchOnly: {
          type: 'boolean',
          description: 'With membersOf: only matching members and the designs on their path',
        },
      },
      required: ['organizationId'],
    },
  },
  {
    name: 'get_design_system',
    description: 'Call this before authoring or designing any new UI, page, or component. Returns ' +
      'the house style as an INDEX: the chosen theme with its CSS tokens, plus one short row per ' +
      'component and other theme (id, name, status, summary, size, updatedAt; approvalEdited: changed since it was approved). Drafts are included ' +
      'and labelled; deprecated designs are left out. It does not include component markup: pick the ' +
      'components relevant to what you are building and fetch them with get_design designIds. A ' +
      'project can have several themes, each owning code paths: pass `path`, the file you are about ' +
      'to write, and you get the theme that owns it (themeReason says why) with its components ' +
      'first, then components for any surface; other themes\' components come last under ' +
      'otherSurfaces. Scoped ' +
      'to a project (its own designs plus the shared library\'s): projectId, defaulting to this ' +
      'checkout\'s project. Unscoped (remote, no projectId) you get every project\'s designs and a ' +
      'theme that may belong to another project.',
    inputSchema: {
      type: 'object',
      properties: {
        organizationId: {
          type: 'string',
          description: 'Organization ID (required)',
        },
        projectId: {
          type: 'string',
          description: 'Scope the design system to a project: its own designs plus the shared ' +
            'library\'s. Defaults to this checkout\'s project; with none, it spans every project.',
        },
        path: {
          type: 'string',
          description: 'The repo-relative file you are about to write, e.g. ' +
            '"web/src/components/marketing/pricing-hero.tsx". Picks the theme owning its longest ' +
            'prefix, else the project default. Pass it: it is the precise answer. Omitted in a local ' +
            'checkout of this project, your working directory relative to the repo root is used.',
        },
      },
      required: ['organizationId'],
    },
  },
];

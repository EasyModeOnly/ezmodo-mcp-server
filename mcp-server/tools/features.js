/**
 * Feature Tools
 * MCP tools for the Feature Compendium (E-162).
 *
 * A Feature is a durable, user-facing product CAPABILITY — a NOUN, on a
 * separate axis from work. Epics/tasks are VERBS (work); features LINK to work,
 * they do not own it. Features are ORG-LEVEL, and a feature SPANS MULTIPLE
 * PROJECTS (E-242) — a real capability like "Push notifications" lives in api +
 * web + mobile at once:
 *  - projectIds []    → every project the capability spans; the FIRST is the
 *                       primary/owner. An empty set = cross-project / org-wide,
 *                       which is in scope for every project.
 *  - projectId        → DEPRECATED single-project form, treated as a
 *                       one-element projectIds. Still accepted everywhere.
 *  - parent_feature_id builds a sub-feature tree.
 *
 * The "is this a feature?" test: would a PM/user call it "a feature of the app"?
 * (push notifications = yes; "refactor auth middleware" = no, that's an epic).
 * Discipline: features track the product-capability map, NOT every change — do
 * not create a feature per task.
 */

import { LINKABLE_TYPES } from './linkable-types.js';

export const FEATURE_TOOLS = [
  {
    name: 'manage_feature',
    description: 'Features: durable product capabilities, org-level, that LINK to epics/tasks/milestones rather ' +
      'than contain them. Search with search_features BEFORE creating. `possibleDuplicates` on ' +
      'create is advisory (the feature already exists).',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'create', 'update', 'delete', 'link', 'unlink', 'paths',
            'promote_epic', 'generate_how_it_works', 'apply_how_it_works', 'how_it_works_context', 'apply_init',
          ],
          description: '"paths" (featureId, paths, pathsMode) sets the code paths the feature OWNS; work ' +
            'touching them auto-links. "promote_epic" (epicId) creates a feature from an epic and ' +
            'links it. "how_it_works_context" then "apply_how_it_works" saves YOUR summary; prefer ' +
            'it to "generate_how_it_works" (server AI quota). "apply_init" (organizationId, nodes) ' +
            'commits a human-approved init proposal, with each node\'s owned paths.',
        },
        // --- Identifiers ---
        organizationId: {
          type: 'string',
          description: 'Required for create',
        },
        featureId: {
          type: 'string',
          description: 'Required except for create, promote_epic and apply_init',
        },
        // --- apply_how_it_works (BYO-AI) ---
        markdown: {
          type: 'string',
          description: 'apply_how_it_works: the body you wrote',
        },
        sources: {
          type: 'object',
          description: 'apply_how_it_works: {claims:[{text, sources, confidence:"grounded"|"unverified"}], ' +
            'divergences:[{intent, reality, severity}]}; fabricated sources are dropped',
        },
        epicId: {
          type: 'string',
          description: 'promote_epic',
        },
        // --- Create / update fields ---
        title: {
          type: 'string',
          description: 'Required for create, e.g. "Push Notifications"',
        },
        description: {
          type: 'string',
          description: 'Markdown',
        },
        status: {
          type: 'string',
          enum: ['proposed', 'active', 'deprecated', 'removed'],
          description: 'Default "active"',
        },
        projectId: {
          type: 'string',
          description: 'DEPRECATED: use projectIds',
        },
        projectIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Projects it spans, the first the owner. On update REPLACES the set; [] makes it ' +
            'org-wide; omit to leave alone.',
        },
        parentFeatureId: {
          type: 'string',
          description: 'Omit for a root; "" on update makes it one',
        },
        expectedUpdatedAt: {
          type: 'string',
          description: 'Update: the updatedAt you read, exactly. A feature changed since is refused ' +
            'with 409, not overwritten: fetch, reapply, retry. Omitted, the last save wins.',
        },
        // --- link / unlink fields ---
        targetType: {
          type: 'string',
          enum: LINKABLE_TYPES,
          description: 'link, unlink',
        },
        targetId: {
          type: 'string',
          description: 'link, unlink',
        },
        // --- paths fields (E-258) ---
        paths: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              projectId: {
                type: 'string',
                description: 'One the feature spans',
              },
              sourcePath: {
                type: 'string',
                description: 'Repo-relative file or folder; exact prefix, not glob',
              },
            },
            required: ['projectId', 'sourcePath'],
          },
          description: 'A file resolves to the feature owning its LONGEST matching path. Own what is ' +
            'characteristic of the capability; leave shared plumbing unowned (a path several ' +
            'features own only yields suggestions).',
        },
        pathsMode: {
          type: 'string',
          enum: ['add', 'remove', 'replace'],
          description: 'Default "add"; "replace" sets the whole list ([] clears)',
        },
        // --- apply_init fields (E-167) ---
        nodes: {
          type: 'array',
          description: 'apply_init: nodes {tempId, title, description?, status?, ' +
            'parentTempId?|parentFeatureId?, mergeIntoFeatureId?, projectId?|projectIds?, links?, ' +
            'howItWorks?, paths?}. paths: repo-relative folders/files the feature OWNS, added to ' +
            'its code paths in the node\'s project so later work touching them auto-links; a ' +
            'refused path is reported (pathError) without failing the node',
          items: { type: 'object' },
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'get_feature',
    description: 'Retrieve a single Feature, list features for a project, view the feature tree, ' +
      'or list a feature\'s links. Provide featureId (or organizationId + featureSlug) for a single ' +
      'lookup; for list/tree provide organizationId AND a project scope (projectId, or ' +
      'projectIds for several at once) — an org can span several products, so list/tree is ' +
      'project-scoped (it still includes org-wide capabilities, i.e. features spanning no ' +
      'project). List mode is PAGINATED: the response carries total/hasMore alongside features, ' +
      'so use offset to page rather than assuming you got everything. ' +
      'Responses include `descriptionDocumentId` — the id of the backing rich-description Document ' +
      'when the description has been promoted to one (E-189), otherwise omitted.',
    inputSchema: {
      type: 'object',
      properties: {
        organizationId: {
          type: 'string',
          description: 'Organization ID (required for list/tree, alongside projectId; ' +
            'with featureSlug for slug lookup)',
        },
        featureId: {
          type: 'string',
          description: 'Feature ID for a single lookup',
        },
        featureSlug: {
          type: 'string',
          description: 'Feature slug for a single lookup (requires organizationId)',
        },
        tree: {
          type: 'boolean',
          description: 'If true, return the nested feature forest instead of a flat list',
        },
        includeLinks: {
          type: 'boolean',
          description: 'If true (single lookup), also return the feature\'s linked artifacts',
        },
        includePaths: {
          type: 'boolean',
          description: 'If true (single lookup), also return the code paths the feature owns (E-258).',
        },
        includeDetail: {
          type: 'boolean',
          description: 'If true (single lookup), return the aggregated detail: linked artifacts ' +
            'hydrated + grouped by type + a progress rollup over linked epics/tasks, plus the ' +
            'generated "how it works" summary (howItWorks/howItWorksSources/generatedAt/model on ' +
            'the feature) and a coarse howItWorksStale flag. Supersedes includeLinks.',
        },
        // --- List/tree filters ---
        projectId: {
          type: 'string',
          description: 'Scope the listing to one project. Either this or projectIds is REQUIRED ' +
            'for list/tree mode. Returns features spanning that project PLUS org-wide ' +
            '(cross-project) ones. Ignored for a single lookup by featureId/featureSlug.',
        },
        projectIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Scope the listing to several projects at once — satisfies the list/tree ' +
            'scope requirement in place of projectId. Use it when working across projects ' +
            '(e.g. api + web) to get one call instead of two. Wins over projectId.',
        },
        status: {
          type: 'string',
          enum: ['proposed', 'active', 'deprecated', 'removed'],
          description: 'Filter by status (list/tree mode)',
        },
        search: {
          type: 'string',
          description: 'Substring filter over title, description and slug (list mode). This is a ' +
            'literal text match — for "does this capability already exist?" use search_features, ' +
            'which ranks by meaning.',
        },
        sortBy: {
          type: 'string',
          enum: ['title', 'status', 'createdAt', 'updatedAt', 'howItWorksGeneratedAt'],
          description: 'Sort column (list mode, default "title"). An unrecognised value is an error.',
        },
        sortDir: {
          type: 'string',
          enum: ['asc', 'desc'],
          description: 'Sort direction (list mode, default "asc")',
        },
        limit: {
          type: 'number',
          description: 'Page size (list mode, default 25, max 500)',
        },
        offset: {
          type: 'number',
          description: 'Rows to skip (list mode, default 0). Page with this while hasMore is true.',
        },
      },
    },
  },
  {
    name: 'search_features',
    description: 'Find existing features by meaning, BEFORE creating one, so capabilities are not duplicated. ' +
      'Results are {feature, similarity}.',
    inputSchema: {
      type: 'object',
      properties: {
        organizationId: {
          type: 'string',
          description: 'Required',
        },
        query: {
          type: 'string',
          description: 'The capability in plain words, e.g. "let users get notified about activity"',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results (default: 10)',
        },
      },
      required: ['organizationId', 'query'],
    },
  },
];

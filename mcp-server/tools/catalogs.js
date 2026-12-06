/**
 * Catalog Tools (E-215)
 * MCP tools for project Catalogs — a generalized, code-derived catalog.
 * Generalizes the Database Schema entity (E-196): a versioned, checksum-gated
 * snapshot of a list that lives in code (kind = notifications | analytics_events
 * | db_schema | custom), with a GENERIC { columns, items } shape.
 *
 * Capture-at-build: when an agent changes a catalog's source of truth in code
 * (e.g. adds a notification type), it should call manage_catalog action:"snapshot"
 * with the source path/commit in `source`. Snapshots are checksum-gated
 * server-side, so re-snapshotting unchanged structure is a cheap no-op — the same
 * discipline as the DB Schema entity and the Feature Compendium (E-164/E-165).
 * This keeps the catalog from going stale.
 *
 * Snapshots come in two modes (E-226). mode:"patch" sends only upsertItems /
 * removeKeys and the server merges them onto the current version; mode:"replace"
 * (the default) carries the whole { columns, items }. Patch exists because a full
 * snapshot has to be GENERATED token by token — restating a 90+ table db_schema
 * catalog to change one table costs tens of minutes — so incremental capture
 * should always patch.
 *
 * Catalogs ride entity_links (relates_to) — link a catalog to the feature it maps,
 * the feature-flags that gate it, the epics/tasks that change it, and the EzModo
 * document that narrates it (use action:"link").
 */

import { LINKABLE_TYPES } from './linkable-types.js';

// Reusable JSON-schema fragment for one column definition in a snapshot. Columns
// are self-describing so any client can render the item table without knowing the
// kind.
const COLUMN_SCHEMA = {
  type: 'object',
  properties: {
    key: { type: 'string', description: 'Attribute key on items, e.g. "trigger"' },
    label: { type: 'string', description: 'Column header' },
    type: { type: 'string', description: '"string" | "number" | "bool" | "code"' },
  },
  required: ['key'],
};

// Reusable JSON-schema fragment for one item (row) in a snapshot.
const ITEM_SCHEMA = {
  type: 'object',
  properties: {
    key: { type: 'string', description: 'Stable identity, used to diff versions' },
    group: { type: 'string', description: 'Section, e.g. "Product types"' },
    label: { type: 'string' },
    attributes: {
      type: 'object',
      description: 'Fields keyed by column key, e.g. { "trigger": "assignment" }',
      additionalProperties: true,
    },
    sources: {
      type: 'array',
      items: { type: 'string' },
      description: 'Code it was derived from, e.g. ["api/internal/model/notification.go:36"]',
    },
  },
  required: ['key'],
};

// Reusable JSON-schema fragment for a snapshot's source (what produced it).
const SOURCE_SCHEMA = {
  type: 'object',
  description: 'What produced this snapshot, in the codebase.',
  properties: {
    sourcePaths: {
      type: 'array',
      items: { type: 'string' },
      description: 'Source file paths, e.g. ["api/internal/model/notification.go"]',
    },
    commitSha: { type: 'string' },
    note: { type: 'string', description: 'Short note about the change' },
  },
};

export const CATALOG_TOOLS = [
  {
    name: 'manage_catalog',
    description: 'Create, update or delete a project\'s Catalog, link it to other artifacts, or push a ' +
      'new snapshot. A Catalog is a code-derived list (kind notifications | analytics_events | db_schema ' +
      '| screens | custom) whose versions are immutable { columns, items } snapshots.\n\n' +
      'SCREENS: each project has one kind:"screens" catalog, its UI inventory keyed by source path. Do ' +
      'not snapshot it by hand: "discover_screens" lists what the Context Manifest has that the catalog ' +
      'lacks, "import_screens" adds them (linking each to featureId), and "sync_screens" reconciles the ' +
      'catalog with the manifest and re-derives navigates_to edges, never removing a hand-added screen ' +
      'or a human-confirmed edge.\n\n' +
      'CAPTURE-AT-BUILD: when you change a catalog\'s source of truth in code, call "snapshot" with the ' +
      'path/commit in `source`. Unchanged content creates no version (checksum-gated), so snapshot after ' +
      'every change.\n\n' +
      'PREFER mode:"patch": send only `upsertItems` and `removeKeys`, which the server merges onto the ' +
      'current version. A full snapshot means writing out every entry, tens of minutes on a 90-table ' +
      'db_schema. Read the keys first with get_catalog or list_catalog_items. Use mode:"replace" only ' +
      'for the first snapshot or a full re-derivation. For db_schema with shell and database access, ' +
      '`go run ./cmd/dbschema-snapshot -upload -catalog-id <id>` (in api/ of the ezmodo repo) uploads ' +
      'the schema without the model.\n\n' +
      'LINKS: "link"/"unlink" relate the catalog to a feature, flag, epic, task, document, milestone, ' +
      'goal or project. Add `itemKey` to link ONE entry instead, to targetType+targetId or to an external ' +
      'url[+label]; list_catalog_items reads entries with their links.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['create', 'update', 'delete', 'link', 'unlink', 'snapshot', 'discover_screens', 'import_screens',
            'sync_screens'],
          description: '"snapshot" pushes a new version; patch unless it is the first.',
        },
        // --- Identifiers ---
        organizationId: {
          type: 'string',
          description: 'Organization ID (required for create)',
        },
        projectId: {
          type: 'string',
          description: 'Owning project (create, update; discover/import/sync_screens). Omitted on create: ' +
            'this checkout\'s project, else the shared library (catalogs every project uses), else refused.',
        },
        catalogId: {
          type: 'string',
          description: 'Required for update, delete, link, unlink, snapshot',
        },
        // --- Screens (E-258) ---
        screens: {
          type: 'array',
          description: 'import_screens: usually from discover_screens',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              sourcePath: { type: 'string', description: 'Repo-relative file; the item key' },
              kind: { type: 'string', enum: ['screen', 'page'], description: 'Default "screen"' },
              route: { type: 'string', description: 'Web pages' },
              framework: { type: 'string', description: 'e.g. "nextjs", "flutter"' },
            },
            required: ['name', 'sourcePath'],
          },
        },
        featureId: {
          type: 'string',
          description: 'import_screens: feature to link each screen to',
        },
        // --- Create / update fields ---
        kind: {
          type: 'string',
          enum: ['db_schema', 'notifications', 'analytics_events', 'screens', 'custom'],
          description: 'Default "custom"',
        },
        name: {
          type: 'string',
          description: 'Required for create, e.g. "Notifications"',
        },
        slug: {
          type: 'string',
          description: 'Derived from name when omitted',
        },
        description: {
          type: 'string',
          description: 'Markdown',
        },
        parentCatalogId: {
          type: 'string',
          description: 'Catalog to nest under',
        },
        status: {
          type: 'string',
          enum: ['draft', 'active', 'deprecated'],
          description: 'Default "draft"',
        },
        // --- Link / unlink fields ---
        targetType: {
          type: 'string',
          enum: LINKABLE_TYPES,
        },
        targetId: {
          type: 'string',
        },
        itemKey: {
          type: 'string',
          description: 'Link one entry (by key) instead of the whole catalog: to targetType+targetId or to url',
        },
        url: {
          type: 'string',
          description: 'External http(s) URL for the entry, e.g. a Stripe dashboard. Requires itemKey.',
        },
        label: {
          type: 'string',
          description: 'Label for url',
        },
        // --- Snapshot fields ---
        mode: {
          type: 'string',
          enum: ['replace', 'patch'],
          description: 'Default "replace"; use "patch" for any incremental change',
        },
        snapshot: {
          type: 'object',
          description: 'Full contents, for "replace". In "patch" send only columns/meta here, if any: ' +
            'items here are ignored (use upsertItems).',
          properties: {
            columns: {
              type: 'array',
              description: 'Column definitions for item attributes',
              items: COLUMN_SCHEMA,
            },
            items: {
              type: 'array',
              description: 'Every entry',
              items: ITEM_SCHEMA,
            },
          },
          required: ['items'],
        },
        upsertItems: {
          type: 'array',
          description: 'Patch: entries to add or replace by key. A replaced entry is replaced WHOLE, so ' +
            'send all its attributes; unlisted entries are untouched.',
          items: ITEM_SCHEMA,
        },
        removeKeys: {
          type: 'array',
          description: 'Patch: keys to delete (absent keys are a no-op). Not also in upsertItems.',
          items: { type: 'string' },
        },
        source: SOURCE_SCHEMA,
      },
      required: ['action'],
    },
  },
  {
    name: 'get_catalog',
    description: 'Retrieve a single Catalog and, by default, its CURRENT snapshot (the live { columns, ' +
      'items } you read to understand the catalog). Pass `version` to read a specific historical ' +
      'snapshot instead, `includeVersions` to also get the version history (metadata only), or ' +
      '`metadataOnly` to skip the snapshot blob.',
    inputSchema: {
      type: 'object',
      properties: {
        catalogId: {
          type: 'string',
          description: 'Catalog ID (required)',
        },
        version: {
          type: 'number',
          description: 'Return this specific version\'s full snapshot instead of the current one',
        },
        includeVersions: {
          type: 'boolean',
          description: 'Also include the list of version metadata (history), newest first',
        },
        versionsLimit: {
          type: 'number',
          description: 'Max number of versions to include when includeVersions is set',
        },
        metadataOnly: {
          type: 'boolean',
          description: 'Return just the catalog row without fetching any snapshot blob',
        },
      },
      required: ['catalogId'],
    },
  },
  {
    name: 'list_catalogs',
    description: 'List the Catalogs in an organization (optionally filtered by project or kind), or ' +
      'the catalogs linked to a given entity. Returns catalog metadata (name, kind, current version) ' +
      '— use get_catalog to read a catalog\'s snapshot.',
    inputSchema: {
      type: 'object',
      properties: {
        organizationId: {
          type: 'string',
          description: 'Organization ID (required)',
        },
        projectId: {
          type: 'string',
          description: 'Filter to a single project\'s catalogs',
        },
        kind: {
          type: 'string',
          enum: ['db_schema', 'notifications', 'analytics_events', 'screens', 'custom'],
          description: 'Filter to a single kind',
        },
        linkedType: {
          type: 'string',
          enum: LINKABLE_TYPES,
          description: 'With linkedId, return catalogs linked (relates_to) to this entity type, e.g. "feature"',
        },
        linkedId: {
          type: 'string',
          description: 'With linkedType, the entity ID whose linked catalogs to return',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results',
        },
      },
      required: ['organizationId'],
    },
  },
  {
    name: 'get_catalog_diff',
    description: 'Diff two versions of a Catalog — returns added/removed items (by key) and, for items ' +
      'present in both, the before/after of those that changed. Use it to see how the catalog evolved ' +
      'between two snapshots.',
    inputSchema: {
      type: 'object',
      properties: {
        catalogId: {
          type: 'string',
          description: 'Catalog ID (required)',
        },
        from: {
          type: 'number',
          description: 'The earlier version number to diff from (required)',
        },
        to: {
          type: 'number',
          description: 'The later version number to diff to (required)',
        },
      },
      required: ['catalogId', 'from', 'to'],
    },
  },
  {
    name: 'list_catalog_items',
    description: 'List a Catalog\'s ENTRIES that carry item-level links (E-218) — each returned with its ' +
      'work links and external URLs attached. Only entries with at least one link are returned (unlinked ' +
      'entries already live in the snapshot from get_catalog); links are compact {entityType,entityId} ' +
      'edges and urls are {url,label}, not expanded entities. Use it to see which catalog entries are ' +
      'wired to work or to other systems.',
    inputSchema: {
      type: 'object',
      properties: {
        catalogId: {
          type: 'string',
          description: 'Catalog ID (required)',
        },
      },
      required: ['catalogId'],
    },
  },
];

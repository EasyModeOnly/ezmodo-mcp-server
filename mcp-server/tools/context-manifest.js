/**
 * Context Manifest Tools
 * MCP tools for querying the project's context manifest — a structured index
 * of all files, their roles, dependencies, and AI-useful summaries.
 *
 * `get_context` is the unified query tool replacing search_project_context,
 * get_related_files, get_project_overview, get_critical_files,
 * query_project_graph, analyze_impact, get_graph_stats, and
 * analyze_project_organization.
 */

export const CONTEXT_MANIFEST_TOOLS = [
  {
    name: 'get_context',
    description: 'Context on a project, task, epic, file or tag: `query` for keyword search, or entityType + ' +
      'entityId. `include` picks the sections.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Required',
        },
        entityType: {
          type: 'string',
          enum: ['project', 'task', 'epic', 'file', 'tag'],
          description: 'With entityId',
        },
        entityId: {
          type: 'string',
          description: 'ID or file path (unless entityType is project)',
        },
        query: {
          type: 'string',
          description: 'Keyword search (instead of entityType + entityId)',
        },
        include: {
          type: 'array',
          items: {
            type: 'string',
            enum: [
              'graph',
              'files',
              'dependencies',
              'impact',
              'overview',
              'critical_files',
              'graph_stats',
              'organization',
            ],
          },
          description: 'Default: every section relevant to entityType',
        },
        queryType: {
          type: 'string',
          enum: ['context', 'impact', 'feature', 'task_context', 'connection'],
          description: 'With include "graph"',
        },
        depth: {
          type: 'number',
          description: 'Graph depth (default 2)',
        },
        format: {
          type: 'string',
          enum: ['compact', 'detailed', 'structured'],
          description: 'File context',
        },
        limit: {
          type: 'number',
          description: 'Search results',
        },
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: 'Context search',
        },
        direction: {
          type: 'string',
          enum: ['forward', 'reverse', 'both'],
          description: 'File context',
        },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'rebuild_manifest',
    description:
      'Generate the context manifest from this checkout. "start" creates a project\'s first manifest: it scans ' +
      'the files git tracks, reads a first-pass summary from each file\'s own comments and uploads it (anyone ' +
      'who can edit the project; refused if one exists; ask your person first). "full" replaces it with a fresh ' +
      'scan, keeping summaries agents wrote (workspace admins). "incremental" refreshes a local ' +
      '.ezmodo/manifest/manifest.json only. link_commit and update_manifest_entries keep the API copy current.',
    inputSchema: {
      type: 'object',
      properties: {
        mode: {
          type: 'string',
          enum: ['start', 'incremental', 'full'],
          description:
            '"start" = first manifest, uploaded. "full" = replace it, uploaded (admin). ' +
            '"incremental" = local file, git diff-based. Default: "incremental"',
          default: 'incremental',
        },
        target_paths: {
          type: 'array',
          items: { type: 'string' },
          description: 'incremental only: re-analyze just these repo-relative files or folders',
        },
      },
    },
  },
  {
    name: 'update_manifest_entries',
    description: 'Write summaries to the project\'s context manifest: the follow-up to link_commit, for each ' +
      'path in its `manifest.needsSummary`. Missing entries are created; `deletes` removes paths.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: {
          type: 'string',
          description: 'Default: this repo\'s project; required remotely',
        },
        updates: {
          type: 'array',
          description: 'Paths not in the manifest are created',
          items: {
            type: 'object',
            properties: {
              path: {
                type: 'string',
                description: 'Relative to the project root',
              },
              summary: {
                type: 'string',
                description: 'Intent, key behaviours, integrations, gotchas; under 200 words',
              },
              criticality_score: {
                type: 'number',
                description: 'Criticality score 0-1 (optional)',
              },
              criticality_signals: {
                type: 'array',
                items: { type: 'string' },
                description: 'Criticality signals (optional)',
              },
            },
            required: ['path', 'summary'],
          },
        },
        deletes: {
          type: 'array',
          items: { type: 'string' },
          description: 'Paths to remove from the manifest (optional)',
        },
      },
    },
  },
  {
    name: 'get_manifest_schema',
    description:
      'Get the full context manifest JSON schema with documentation and examples. ' +
      'Use this when you need to generate a manifest for a language or project that ' +
      'the built-in generator doesn\'t support. The schema includes field descriptions, ' +
      'valid enum values, example entries, and a reusable prompt template for AI agents. ' +
      'Supported natively: TypeScript/JavaScript, Go, Python, Rust, Java, Kotlin, Dart, ' +
      'C#, Swift, PHP, Ruby, C/C++. For any other language, use this schema to generate ' +
      'a valid manifest yourself.',
    inputSchema: {
      type: 'object',
      properties: {
        includeExamples: {
          type: 'boolean',
          description: 'Include annotated example entries for common patterns (default: true)',
          default: true,
        },
        language: {
          type: 'string',
          description:
            'If provided, tailor examples to this language (e.g., "scala", "elixir", "haskell"). ' +
            'The schema itself is language-agnostic — this only affects examples.',
        },
      },
    },
  },
  {
    name: 'resolve_concepts',
    description:
      'Resolve user-facing product terms to code locations. Use this when a user ' +
      'refers to a feature by its product name (e.g., "dashboard", "board", "settings") ' +
      'and you need to find the corresponding code files. Returns matching concept aliases ' +
      'from the manifest, plus get_context results for broader matching.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Project ID (required)',
        },
        terms: {
          type: 'array',
          items: { type: 'string' },
          description:
            'User-facing terms to resolve (e.g., ["dashboard", "tour", "sprint board"])',
        },
      },
      required: ['projectId', 'terms'],
    },
  },
  {
    name: 'validate_manifest',
    description:
      'Validate a manifest JSON against the schema. Returns errors and warnings. ' +
      'Use this after generating a manifest to check it before uploading. ' +
      'Checks: required fields, valid enum values, dependency paths exist in manifest, ' +
      'entry count matches metadata, and common issues.',
    inputSchema: {
      type: 'object',
      properties: {
        manifest: {
          type: 'object',
          description: 'The full ContextManifest JSON object to validate',
        },
      },
      required: ['manifest'],
    },
  },
];

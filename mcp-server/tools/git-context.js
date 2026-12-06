/**
 * Git Context Tools
 * MCP tools for git repository detection and project context management
 *
 * Project-First Hierarchy: Projects are the primary container.
 * Use these tools to auto-detect which ezmodo project you're working on.
 */

export const GIT_CONTEXT_TOOLS = [
  {
    name: 'detect_git_repository',
    description: 'Detect if current directory is a git repository and match it ' +
      'against accessible ezmodo projects by git URL. Returns matching ' +
      'projects with confidence scores, and for each match the git ' +
      'repositories linked to that project — including the `repoId` that ' +
      'manage_pull_request requires. Use this to auto-suggest which ezmodo ' +
      'project corresponds to a git repo, and to get from a checkout to a ' +
      'repoId in one call.',
    inputSchema: {
      type: 'object',
      properties: {
        workingDirectory: {
          type: 'string',
          description: 'Directory to check for git repository (defaults to current directory)',
        },
      },
    },
  },
  {
    name: 'get_current_project_context',
    description: 'Read .ezmodo/config.json from this directory or a parent: the project context, or null if not ' +
      'configured. Call it BEFORE other tools. Returns projectId, tags (cached a day), `projectRef` ' +
      '(e.g. P:2601, for citing), `projectType` and `terminology`: the words this project uses for ' +
      'epics, tasks and statuses. Write what a person reads in those words (a marketing project\'s ' +
      'epic is a "Campaign") but keep field names like epicId and taskId. Null `terminology` means ' +
      'plain English.',
    inputSchema: {
      type: 'object',
      properties: {
        workingDirectory: {
          type: 'string',
          description: 'Default: the current directory',
        },
      },
    },
  },
  {
    name: 'initialize_project_context',
    description: 'Create .ezmodo/config.json for project context. Helps AI ' +
      'agents understand which ezmodo project they\'re working on. ' +
      'Supports single projects and monorepos. Usage: (1) Single ' +
      'project: provide projectId + organizationId. (2) Monorepo: ' +
      'provide organizationId + monorepoProjects array (no projectId ' +
      'needed). (3) Interactive: omit projectId to get available ' +
      'projects list.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Project ID for single-project setup. Not needed ' +
            'for monorepo setup (use monorepoProjects instead).',
        },
        organizationId: {
          type: 'string',
          description: 'Organization ID (required for both single project and monorepo setup)',
        },
        workingDirectory: {
          type: 'string',
          description: 'Directory to create .ezmodo/config.json in (defaults to current directory).',
        },
        addToGitignore: {
          type: 'boolean',
          description: 'Whether to add the config directory (.ezmodo/) to .gitignore (default: true)',
          default: true,
        },
        addClaudeMd: {
          type: 'boolean',
          description: 'Whether to generate/update CLAUDE.md with work tracking instructions (default: true)',
          default: true,
        },
        monorepoProjects: {
          type: 'array',
          description: 'For monorepos: Array of {projectId, name, path} ' +
            'objects mapping subdirectories to projects. When provided ' +
            'with organizationId (without projectId), writes monorepo ' +
            'config directly.',
          items: {
            type: 'object',
            properties: {
              projectId: { type: 'string' },
              name: { type: 'string' },
              path: { type: 'string' },
            },
            required: ['projectId', 'name', 'path'],
          },
        },
      },
    },
  },
];

/**
 * Knowledge export tools (E:363 T:4207).
 */

export const KNOWLEDGE_TOOLS = [
  {
    name: 'export_knowledge',
    description:
      'Export a project\'s knowledge graph as an Open Knowledge Format (OKF v0.2) bundle: one markdown file ' +
      'with YAML frontmatter (type, title, description, generated, verified, status, stale_after) per feature, ' +
      'decision, fact, document and "how it works" summary, with the links between them as relative markdown ' +
      'links, plus index.md (one line per concept) and log.md (what changed when). ' +
      'In a local checkout it writes the bundle to .ezmodo/knowledge/<projectSlug>/ (gitignored, opens as an ' +
      'Obsidian vault) and returns the folder and counts, not the contents: read index.md first. A re-export ' +
      'only rewrites what changed and never overwrites a file you edited since the last one (listed in ' +
      'localChanges) unless overwrite is true. Over the remote connector it returns counts and a downloadUrl ' +
      'for the zip instead. Read-only for EzModo data; importing a bundle is not supported.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Project to export. Defaults to this checkout\'s project.',
        },
        overwrite: {
          type: 'boolean',
          description: 'Replace files you edited locally since the last export with EzModo\'s version. Default false.',
        },
      },
    },
  },
];

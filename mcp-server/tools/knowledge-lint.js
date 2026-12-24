/**
 * lint_knowledge (E:363 T:4206): a project's knowledge problems, found
 * deterministically by the API, for the calling agent to fix.
 */

export const KNOWLEDGE_LINT_KINDS = [
  'unresolved_ref',
  'unlinked_document',
  'stale_fact',
  'contested_fact',
  'stale_how_it_works',
  'feature_without_paths',
  'feature_without_work',
  'superseded_decision_linked',
];

export const KNOWLEDGE_LINT_TOOLS = [
  {
    name: 'lint_knowledge',
    description: 'Lint a project\'s knowledge: list what is broken, stale or orphaned so YOU can fix it. ' +
      'Deterministic: no model runs and nothing is changed; the same data gives the same answer. Judging ' +
      'whether two pieces of knowledge contradict each other is not done here; that is your job. ' +
      'Returns, per kind, an exact `count` (unless `countIsLowerBound`), up to `limit` findings (`truncated` ' +
      'when there are more), a `fix` hint and a `note` on what was not checked. Each finding has the ' +
      'entity\'s ref, title, a one-line `reason` and a `webUrl` where the entity has a page. Kinds and fixes:\n' +
      '- unresolved_ref: a typed ref (T:42, web/E:7, DOC:slug) that names nothing, in a task, epic or ' +
      'document title, description, comment or completion notes (detail.foundIn says which). Correct or ' +
      'remove it there (completion notes: manage_task update with corrected completionNotes; only the current ' +
      'ones are checked); check with resolve_refs. Legacy #42 / E-42 refs are counted in the note, not checked.\n' +
      '- unlinked_document: a project document with no links in either direction. Link it to the feature, ' +
      'epic or task it describes (manage_link), or delete it.\n' +
      '- stale_fact: a fact past its staleAfter. manage_fact "confirm" it and "update" a new staleAfter, ' +
      '"update" its content, or "delete" it.\n' +
      '- contested_fact: a fact whose newest signal is a contradiction. Read the notes (list_facts), then ' +
      '"update", "confirm" or "delete" it.\n' +
      '- stale_how_it_works: a "how it works" summary (project, epic, task, feature, goal) whose sources ' +
      '(commits, decisions, a task\'s comments, a feature\'s code files) changed after it was written. Rewrite it: ' +
      'action "how_it_works_context" then "apply_how_it_works" on that entity\'s manage_ tool.\n' +
      '- feature_without_paths: an active feature owning no code paths. manage_feature action "paths", or ' +
      'status "proposed" if it has no code yet.\n' +
      '- feature_without_work: an active feature no epic or task links to. Link the work that built it ' +
      '(manage_link), or mark it proposed/deprecated.\n' +
      '- superseded_decision_linked: a superseded decision that work still links to. Move the links to its ' +
      'successor (detail.supersededBy) and update text citing the old DEC ref.\n' +
      'Fix the findings you are confident about; ask your person before deleting anything.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Project ID. Defaults to this checkout\'s project (.ezmodo/config.json).',
        },
        kinds: {
          type: 'array',
          items: { type: 'string', enum: KNOWLEDGE_LINT_KINDS },
          description: 'Only these kinds (default: all)',
        },
        limit: {
          type: 'number',
          description: 'Findings listed per kind (default 50, max 200). Counts are never capped.',
        },
      },
    },
  },
];

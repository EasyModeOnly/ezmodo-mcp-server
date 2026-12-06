/**
 * Judge tool (E:350 T:4147, DEC:257): `decide`, the agent door to EzModo's
 * decision layer. Typed answers from the workspace's own decided history, by
 * nearest-neighbour vote over our self-hosted embeddings. No external model,
 * no prose, nothing stored.
 */

export const JUDGE_TOOLS = [
  {
    name: 'decide',
    description: 'A quick typed question about a piece of work, answered with a probability from what this ' +
      'workspace already decided (task types, feature links, duplicate merges), by meaning. Nothing ' +
      'leaves EzModo or is stored.\n\nQUESTIONS: task_type (choice: feature | bug | chore | ' +
      'testing); feature_owner (choice: pass feature ids as options, e.g. a linkSuggestion\'s ' +
      'owners); duplicate (yes_no: pass refs as candidates, e.g. ["web/T:12"]). Other keys answer ' +
      'unsure.\n\nANSWER: `answer` (an option, "yes"/"no" or "unsure"), `probabilities`, ' +
      '`confidence`, `threshold`, `evidence` (the examples that voted, as refs). "unsure" carries a ' +
      '`reason` (e.g. too_few_close_examples, below_threshold, switched_off: duplicate is off for ' +
      'now). Unsure means decide yourself or ask your person, never "no".\n\nWHEN NOT TO USE IT: ' +
      'multi-step reasoning, reading code, exact computation, anything you can check directly. ' +
      'Advisory only: it changes, links and gates nothing.',
    inputSchema: {
      type: 'object',
      properties: {
        state: {
          description: 'A string, or an object such as {title, description}',
          oneOf: [{ type: 'string' }, { type: 'object' }],
        },
        questions: {
          type: 'array',
          minItems: 1,
          maxItems: 5,
          description: 'Answered from one embedding of the state',
          items: {
            type: 'object',
            properties: {
              key: { type: 'string', enum: ['task_type', 'feature_owner', 'duplicate'] },
              type: { type: 'string', enum: ['choice', 'yes_no', 'score'] },
              options: { type: 'array', items: { type: 'string' }, description: 'choice: the labels to pick from' },
              candidates: { type: 'array', items: { type: 'string' }, description: 'duplicate: refs to compare with' },
            },
            required: ['key'],
          },
        },
        projectId: {
          type: 'string',
          description: 'Default: this checkout\'s project',
        },
      },
      required: ['state', 'questions'],
    },
  },
];

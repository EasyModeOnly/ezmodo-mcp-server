/**
 * Judge tool (E:350 T:4147, DEC:257): `decide`, the agent door to EzModo's
 * decision layer. Typed answers from the workspace's own decided history, by
 * nearest-neighbour vote over our self-hosted embeddings. No external model,
 * no prose, nothing stored.
 */

export const JUDGE_TOOLS = [
  {
    name: 'decide',
    description:
      'Ask EzModo a quick typed question about a piece of work and get back a probability, not prose. ' +
      'Answers come from what people in this workspace already decided (their own task types, feature ' +
      'links and duplicate merges), matched by meaning on EzModo\'s own embeddings. Nothing you send ' +
      'leaves EzModo and nothing is stored.\n\n' +
      'QUESTIONS IT CAN ANSWER (any other key answers unsure / unknown_question):\n' +
      '- task_type (choice): which of feature | bug | chore | testing this work is. Options optional.\n' +
      '- feature_owner (choice): which of these features the work belongs to. Pass the feature ids as ' +
      'options, e.g. the owners of a shared path from a linkSuggestion.\n' +
      '- duplicate (yes_no): is the state a duplicate of each of these existing items. Pass refs as ' +
      'candidates (e.g. ["web/T:12"]); EzModo compares against their stored text.\n\n' +
      'READING THE ANSWER: each answer has `answer` (an option, "yes"/"no", or "unsure"), ' +
      '`probabilities` (or per-candidate `probability`), `confidence`, the `threshold` it had to clear, ' +
      '`evidence` (the decided examples that voted, as refs; null ref = an example you cannot open) and ' +
      '`examples`. "unsure" comes with a `reason`: no_examples, too_few_close_examples, below_threshold, ' +
      'not_measured (thresholds not yet measured offline), switched_off (the question is turned off ' +
      'for this workspace; duplicate is off for now), not_in_plan, unknown_question. Unsure means ' +
      'decide yourself or ask your person, never treat it as "no".\n\n' +
      'WHEN NOT TO USE IT: anything that needs multi-step reasoning, reading code, or exact ' +
      'computation; questions about a specific file\'s behaviour; anything you can check directly. It ' +
      'is advisory: it never changes, links or gates anything, and nothing should be applied just ' +
      'because it said so.',
    inputSchema: {
      type: 'object',
      properties: {
        state: {
          description:
            'What is being judged: a string, or an object such as {title, description}. Objects are ' +
            'rendered as sorted "key: value" lines.',
          oneOf: [{ type: 'string' }, { type: 'object' }],
        },
        questions: {
          type: 'array',
          minItems: 1,
          maxItems: 5,
          description: 'Up to 5 questions, answered from one embedding of the state.',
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
          description: 'The project whose workspace history answers. Defaults to this checkout\'s project.',
        },
      },
      required: ['state', 'questions'],
    },
  },
];

/**
 * Decision Tools
 * MCP tools for Decisions / ADRs (E-170).
 *
 * A Decision is a durable, org-level ADR-style record of a choice and its
 * rationale (title, context, options, decision, consequences, status). Decisions
 * live on the capability/knowledge axis: they LINK to features, epics, tasks,
 * milestones, and other artifacts via the generic link graph — they do not own
 * them.
 *
 * Decisions capture "why we built it this way" so the rationale survives the work
 * that produced it. A task's decision-type knowledge item can be elevated into a
 * durable Decision via promote_from_knowledge.
 *
 * Decisions to make (E-259): a proposed Decision asked on an epic, with a plain
 * question, options, a recommendation and the people who should weigh in. Each
 * of them, or their AI, adds a pick (add_input); the epic's owner or an editor
 * decides (decide). A decision can hold tasks back until it is decided.
 */

import { LINKABLE_TYPES } from './linkable-types.js';
import { LINKS_ARRAY_SCHEMA } from './link-params.js';

export const DECISION_TOOLS = [
  {
    name: 'manage_decision',
    description: 'Decisions: durable ADR-style records, org-level, that LINK to work rather than contain it. ' +
      'Also link/unlink, supersede, and promote a task\'s decision knowledge.\n\nA DECISION TO MAKE ' +
      'on an epic: create with epicId, question, choices, recommendation and requestedFrom ' +
      '(notified), in plain words a non-developer can answer. "add_input" records a pick (choiceId + ' +
      'one-line reason). Only the epic\'s owner or an editor may "decide"; never decide for someone ' +
      'unless asked, add a pick instead. "hold_task" blocks a task until decided; "release_task" ' +
      'undoes it.\n\nA DECISION ON A TASK: when a choice holds up your task, create with taskId ' +
      'instead (blocking:true holds it). It goes to requestedFrom\'s Inbox (default the person you ' +
      'work for); read the outcome with list_questions or get_decision. A choice the person you work ' +
      'for cannot make goes to the team whose topics match: pass topic or requestedFromTeams ' +
      '(from get_current_project_context routableTeams) and routeReason; every member may add a ' +
      'pick, and on a task any member decides. An unknown topic is refused with the valid ones.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['create', 'update', 'delete', 'link', 'unlink', 'supersede', 'promote_from_knowledge',
            'add_input', 'decide', 'hold_task', 'release_task'],
          description: '"supersede" (decisionId, supersededById). "promote_from_knowledge" (organizationId, taskId, ' +
            'knowledgeId; title and linkToType/linkToId optional). add_input, decide, hold_task and ' +
            'release_task are for decisions to make.',
        },
        // --- Decisions to make (E-259) ---
        epicId: {
          type: 'string',
          description: 'create: ask it on this epic; its owner or an editor decides',
        },
        question: {
          type: 'string',
          description: 'The question in plain words (create, update)',
        },
        recommendation: {
          type: 'string',
          description: 'The recommended answer and why (create, update)',
        },
        choices: {
          type: 'array',
          items: {
            oneOf: [
              { type: 'string' },
              {
                type: 'object',
                properties: { id: { type: 'string' }, label: { type: 'string' } },
                required: ['label'],
              },
            ],
          },
          description: 'Create: plain labels. Update: the full list as {id, label}; keep an id to keep its picks, ' +
            'omit id to add, leave an option out to remove it',
        },
        requestedFrom: {
          type: 'array',
          items: { type: 'string' },
          description: 'User ids whose view is wanted; notified (on update, only new ones)',
        },
        requestedFromTeams: {
          type: 'array',
          items: { type: 'string' },
          description: 'create: team ids to ask (E-381); their default owners are asked by name too',
        },
        topic: {
          type: 'string',
          description: 'create: a topic a team answers (name or tag id); asks that team',
        },
        routeReason: {
          type: 'string',
          description: 'create: why this team, in a sentence; shown to them',
        },
        choiceId: {
          type: 'string',
          description: 'An option id, e.g. "c2". add_input: your pick (omit for "none of these" and say why); ' +
            'decide: the chosen one',
        },
        reason: {
          type: 'string',
          description: 'add_input: why, in one line',
        },
        rejectedReasons: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'decide: {choiceId: why it was turned down}',
        },
        // --- Identifiers ---
        organizationId: {
          type: 'string',
          description: 'Required for create and promote_from_knowledge',
        },
        decisionId: {
          type: 'string',
          description: 'Required except for create and promote_from_knowledge',
        },
        supersededById: {
          type: 'string',
          description: 'supersede: the decision replacing this one',
        },
        // --- Create / update fields ---
        title: {
          type: 'string',
          description: 'Required for create, e.g. "Use PostgreSQL over Firestore"',
        },
        context: {
          type: 'string',
          description: 'Markdown: what forced the decision',
        },
        options: {
          type: 'string',
          description: 'Markdown',
        },
        decision: {
          type: 'string',
          description: 'Markdown',
        },
        consequences: {
          type: 'string',
          description: 'Markdown: the trade-offs',
        },
        status: {
          type: 'string',
          enum: ['proposed', 'accepted', 'rejected', 'superseded', 'deprecated'],
          description: 'Default "proposed". decide: "accepted" (default) or "rejected" (none of the options). A ' +
            'decision to make changes status only through decide.',
        },
        projectId: {
          type: 'string',
          description: 'Omit for org-wide',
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
        links: LINKS_ARRAY_SCHEMA,
        // --- promote_from_knowledge fields ---
        taskId: {
          type: 'string',
          description: 'promote_from_knowledge: the task holding it; hold_task/release_task: the task; create: ' +
            'ask on this task instead of an epic',
        },
        blocking: {
          type: 'boolean',
          description: 'With taskId on create: hold the task blocked until decided',
        },
        knowledgeId: {
          type: 'string',
          description: 'promote_from_knowledge: the decision-type item',
        },
        linkToType: {
          type: 'string',
          enum: LINKABLE_TYPES,
          description: 'Link the new decision to this type (create, promote_from_knowledge)',
        },
        linkToId: {
          type: 'string',
          description: 'With linkToType',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'get_decision',
    description: 'One Decision (decisionId), or a list: linked to an entity (linkedType + linkedId), to make on an ' +
      'epic (epicId; open first, with picks and held tasks), or the organization\'s (organizationId).',
    inputSchema: {
      type: 'object',
      properties: {
        decisionId: {
          type: 'string',
          description: 'Single lookup',
        },
        organizationId: {
          type: 'string',
          description: 'For the organization list',
        },
        epicId: {
          type: 'string',
          description: 'The decisions to make on this epic',
        },
        linkedType: {
          type: 'string',
          enum: LINKABLE_TYPES,
          description: 'With linkedId: decisions linked to this entity',
        },
        linkedId: {
          type: 'string',
          description: 'With linkedType',
        },
        includeLinks: {
          type: 'boolean',
          description: 'Single lookup: add linked artifacts',
        },
        // --- List filters ---
        projectId: {
          type: 'string',
          description: 'Filter to a single project\'s decisions (list mode)',
        },
        status: {
          type: 'string',
          enum: ['proposed', 'accepted', 'rejected', 'superseded', 'deprecated'],
          description: 'Filter by status (list mode)',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results (list mode)',
        },
      },
    },
  },
];

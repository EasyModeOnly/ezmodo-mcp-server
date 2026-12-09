/**
 * Epic Tools
 * MCP tools for managing epics
 *
 * Project-First Hierarchy: Epics belong to projects (required),
 * with optional milestone linking. *
 * NAMING (E-107): an epic is not called "Epic" everywhere. A project's type
 * decides its vocabulary — a marketing project calls this a Campaign, a sales
 * project a Deal, a research project a Study. Read the words from
 * `get_current_project_context().terminology` (or `get_project`) and use them in
 * anything a person reads. The field names here — epicId, epicNumber — never
 * change.
 */

import { LINKS_ARRAY_SCHEMA, RELATED_ITEM_SCHEMA } from './link-params.js';
import { TASK_ITEM_PROPERTIES } from './task-item-schema.js';
import { MOVE_OUT_DEFERRED_DESCRIPTION, MOVE_OUT_DEFERRED_PROPERTIES } from './move-out-deferred-params.js';
import { REF_HINT } from './ref-hint.js';

// addLinks/removeLinks and the deprecated related-item params repeat shapes
// whose prose `links` already carries. These copies keep the structure (enums
// by reference) and drop the duplicated descriptions: tools/list is paid for
// by every client on every session (T:4208).
const withoutPropertyDescriptions = (schema) => ({
  ...schema,
  properties: Object.fromEntries(Object.entries(schema.properties).map(([key, prop]) => {
    const brief = { ...prop };
    delete brief.description;
    return [key, brief];
  })),
});
const LINK_ITEM_BRIEF = withoutPropertyDescriptions(LINKS_ARRAY_SCHEMA.items);
const RELATED_ITEM_BRIEF = withoutPropertyDescriptions(RELATED_ITEM_SCHEMA);
// The nested `tasks` items take manage_task's create fields, and manage_task
// (always listed) already explains them, so the copy here goes without prose.
const TASK_ITEM_BRIEF = withoutPropertyDescriptions({ properties: TASK_ITEM_PROPERTIES }).properties;

// A link staged on a plan or planned task before it exists (#2199, #2752).
// Mirrors the desktop LinkDraft shape so a plan an AI saves back keeps the
// links the desktop staged.
const PLAN_LINKS_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      targetType: { type: 'string' },
      targetId: { type: 'string' },
      title: { type: 'string' },
      source: { type: 'string', enum: ['deterministic', 'suggested', 'manual'] },
      accepted: { type: 'boolean', description: 'false only for a suggestion that was turned down' },
      rule: { type: 'string' },
      confidence: { type: 'number' },
      suggestionId: { type: 'string' },
      matchedPaths: { type: 'array', items: { type: 'string' } },
    },
    required: ['targetType', 'targetId'],
  },
};

export const EPIC_TOOLS = [
  {
    name: 'manage_epic',
    description: 'Create or update an epic. Creating: get_context for each area it covers; name layers and ' +
      'file paths; send the breakdown in `tasks` (one request, not create then create_tasks). ' +
      '`suggestedTags` are not applied. Goals align through a milestone (milestoneId). ' + REF_HINT,
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'create', 'update', 'generate_how_it_works', 'apply_how_it_works', 'how_it_works_context', 'add_editor', 'remove_editor', 'release',
            'move_out_deferred',
          ],
          description: '"release" ships this epic alone as a milestone named after it plus a first ' +
            'candidate at the deliverable\'s own next version; refused (existingMilestone) if it is in an ' +
            'unshipped milestone: use manage_release. ' +
            '"add_editor"/"remove_editor": who else may change the plan and decide its questions. ' +
            '"how_it_works_context" then "apply_how_it_works" saves YOUR summary; prefer it to ' +
            '"generate_how_it_works" (server AI quota). ' +
            MOVE_OUT_DEFERRED_DESCRIPTION.replace('in scope', 'in the epic'),
        },
        epicId: {
          type: 'string',
          description: 'Required except for create',
        },
        version: {
          type: 'string',
          description: 'release: milestone version; usually omit (milestones are named, not numbered)',
        },
        name: {
          type: 'string',
          description: 'release: milestone name (default the epic\'s title)',
        },
        parentMilestoneId: {
          type: 'string',
          description: 'release: nest the milestone under this one',
        },
        newCandidate: {
          type: 'boolean',
          description: 'release: default true',
        },
        kind: {
          type: 'string',
          enum: ['alpha', 'beta', 'rc', 'ga'],
          description: 'release: first candidate\'s kind (default rc)',
        },
        deliverable: {
          type: 'string',
          description: 'release: deliverable id or key the first candidate builds (default the project\'s)',
        },
        editorUserId: {
          type: 'string',
          description: 'add_editor, remove_editor',
        },
        markdown: {
          type: 'string',
          description: 'apply_how_it_works: the body you wrote',
        },
        sources: {
          type: 'object',
          description: 'apply_how_it_works: {claims:[{text, sources, confidence}], divergences}; sources like ' +
            '"task:<id>", "commit:<sha>"',
        },
        projectId: {
          type: 'string',
          description: 'Required for create',
        },
        title: {
          type: 'string',
          description: 'Required for create',
        },
        description: {
          type: 'string',
          description: 'Markdown; real newlines, not literal \\n',
        },
        status: {
          type: 'string',
          enum: ['backlog', 'ready', 'active', 'completed', 'cancelled', 'archived'],
          description: 'Create takes "backlog" (default), "ready", or "active" with `tasks`: creep counts ' +
            'from activation, so create, add tasks, then activate.',
        },
        milestoneId: {
          type: 'string',
          description: '"" removes it on update',
        },
        featureId: {
          type: 'string',
          description: 'Required if the project enforces it (search_features)',
        },
        startDate: {
          type: 'string',
          description: 'RFC3339',
        },
        endDate: {
          type: 'string',
          description: 'RFC3339; incomplete tasks move to backlog after it',
        },
        estimatedHours: {
          type: 'number',
          description: 'The epic\'s own estimate, not its tasks\' rollup',
        },
        owner: {
          type: 'object',
          properties: {
            userId: { type: 'string' },
            name: { type: 'string' },
          },
        },
        tagIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'From get_current_project_context. On update REPLACES the set.',
        },
        color: {
          type: 'string',
          description: 'Hex, e.g. "#3B82F6"; "" removes it on update',
        },
        links: LINKS_ARRAY_SCHEMA,
        ...MOVE_OUT_DEFERRED_PROPERTIES,
        tasks: {
          type: 'array',
          description: 'Create only, 1-40, manage_task create fields; projectId and epicId come from the ' +
            'epic. Per-item results: if some fail, the epic exists, so retry ONLY those. Over 40: create_tasks.',
          items: {
            type: 'object',
            properties: TASK_ITEM_BRIEF,
            required: ['title'],
          },
        },
        // --- Update-only fields ---
        addLinks: {
          type: 'array',
          items: LINK_ITEM_BRIEF,
          description: 'Update only; same shape as `links`',
        },
        removeLinks: {
          type: 'array',
          items: LINK_ITEM_BRIEF,
          description: 'Update only',
        },
        addRelatedItem: {
          ...RELATED_ITEM_BRIEF,
          description: 'DEPRECATED: use addLinks',
        },
        removeRelatedItem: {
          ...RELATED_ITEM_BRIEF,
          description: 'DEPRECATED: use removeLinks',
        },
        addDependency: {
          type: 'string',
          description: 'Update only: blocking epic ID (any project; cycles rejected)',
        },
        removeDependency: {
          type: 'string',
          description: 'Update only; idempotent',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'search_epics',
    description: 'Filter epics by project, milestone, status or text; without projectId, every project ' +
      'you can see. A goal\'s epics: filter by its milestone.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
        },
        milestoneId: {
          type: 'string',
        },
        status: {
          type: 'string',
          enum: ['backlog', 'ready', 'active', 'completed', 'cancelled', 'archived'],
        },
        searchText: {
          type: 'string',
          description: 'In title or description, case-insensitive',
        },
        limit: {
          type: 'number',
          description: 'Max 1000',
          default: 50,
        },
      },
    },
  },
  {
    name: 'list_epics',
    description: 'List all epics for a specific project. For advanced filtering use search_epics. Requires projectId.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'The ID of the project to list epics for (required)',
        },
      },
    },
  },
  {
    name: 'get_epic',
    description: 'One epic in full, by epicId, ref, or epicNumber + projectId. Includes `derivedGoalIds` ' +
      '(goals via its milestone) and `editors` (who besides the owner may change its plan).',
    inputSchema: {
      type: 'object',
      properties: {
        epicId: {
          type: 'string',
        },
        epicNumber: {
          type: 'number',
          description: 'With projectId: the number shown in the UI',
        },
        projectId: {
          type: 'string',
        },
        ref: {
          type: 'string',
          description: '"E:7", or "web/E:7" in another project. Bare: projectId\'s, else this checkout\'s.',
        },
        includeTasks: {
          type: 'boolean',
          description: 'Add each task\'s id, title, status, priority and assignee: the way to list an ' +
            'epic\'s tasks',
        },
      },
    },
  },
  {
    name: 'get_epic_plan',
    description: 'Read an epic\'s plan (E-259): the planned tasks, notes, status, staged links and any ' +
      'open planner questions, with ' +
      '`currentRevision`, the version number you must send back to `update_epic_plan`. ' +
      'Several people and their AIs can work on one plan, so read it right before you change it. ' +
      'Pass `includeHistory` to see who changed what, in plain sentences, and `revision` to read an older version.',
    inputSchema: {
      type: 'object',
      properties: {
        epicId: { type: 'string', description: 'The epic ID (required)' },
        revision: { type: 'number', description: 'Read this saved version instead of the current one' },
        includeHistory: {
          type: 'boolean',
          description: 'Also return recent versions: who saved each, which AI, and what changed',
        },
        historyLimit: { type: 'number', description: 'How many versions of history to return (default 20)' },
      },
      required: ['epicId'],
    },
  },
  {
    name: 'update_epic_plan',
    description: 'Save an epic\'s plan as a new version (E-259). Send the WHOLE plan, changed where you ' +
      'mean to change it, plus `baseRevision`: the `currentRevision` you read with `get_epic_plan` ' +
      '(0 when the epic has no plan). Keep each planned task\'s `id` so the change is matched to the right task. ' +
      'If someone else saved since you read it, nothing is written and you get `PLAN_CONFLICT` with the ' +
      'current plan and what changed — apply your change to THAT plan and save again with its revision. ' +
      'Never resend your old copy: that erases their work. ' +
      'Keep plans simple and readable by anyone: a plain title and one line on why for each task. ' +
      'Only the epic\'s owner, its creator or an organization admin can save the plan. If you are ' +
      'refused, do not give up: send the SAME plan to manage_plan_proposal action "propose" and the ' +
      'owner can accept your changes one at a time.',
    inputSchema: {
      type: 'object',
      properties: {
        epicId: { type: 'string', description: 'The epic ID (required)' },
        baseRevision: {
          type: 'number',
          description: 'The currentRevision you started from (required; 0 for a new plan)',
        },
        plan: {
          type: 'object',
          description: 'The full plan. Fields not listed here (conversation, targetFeatureId, …) ' +
            'are kept only if you send them back.',
          properties: {
            notes: { type: 'string', description: 'Assumptions, risks and scope notes' },
            status: { type: 'string', enum: ['draft', 'approved'], description: 'draft (default) or approved' },
            proposedTasks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string', description: 'Keep the id from get_epic_plan; omit for a new task' },
                  title: { type: 'string' },
                  workType: { type: 'string' },
                  description: { type: 'string' },
                  steps: { type: 'array', items: { type: 'string' } },
                  rationale: { type: 'string', description: 'One line on why this task exists' },
                  dependsOnIndices: { type: 'array', items: { type: 'number' } },
                  needsHumanGate: { type: 'boolean' },
                  links: {
                    ...PLAN_LINKS_SCHEMA,
                    description: 'Links to create with this task when the plan is approved. Send back ' +
                      'what get_epic_plan returned',
                  },
                },
                required: ['title'],
              },
            },
            links: {
              ...PLAN_LINKS_SCHEMA,
              description: 'Links for the epic, applied when the plan is approved. Send back what ' +
                'get_epic_plan returned',
            },
            questions: {
              type: 'array',
              description: 'The planner\'s open clarifying questions, kept as returned by get_epic_plan. ' +
                'A choice that needs several people\'s view belongs on the epic as a decision to make ' +
                '(manage_decision with epicId) instead.',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  question: { type: 'string' },
                  header: { type: 'string' },
                  options: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: { label: { type: 'string' }, description: { type: 'string' } },
                      required: ['label'],
                    },
                  },
                  multiSelect: { type: 'boolean' },
                },
                required: ['question'],
              },
            },
          },
        },
      },
      required: ['epicId', 'baseRevision', 'plan'],
    },
  },
  {
    name: 'get_epic_activity',
    description: 'Catch me up on an epic (E-259): what changed since YOU last looked. Returns `summary`, ' +
      'plain sentences you can relay to your person as-is, most important first: decisions waiting on ' +
      'their view, open questions put to them and open objections, comments that mention or reply to ' +
      'them, decisions made, new plan versions (who ' +
      'changed what, and which AI did it for them), and tasks added, started, finished or blocked. ' +
      'The details are alongside. Their own changes are left out. Call it when you start or resume ' +
      'work on an epic other people also work on, and before changing its plan. By default this also ' +
      'marks the epic as caught up, so the next call shows only newer changes; pass markSeen:false to ' +
      'look without that.\n\n' +
      'LIVE: pass waitSeconds (up to 25) to wait for something to happen instead of hearing ' +
      '"nothing has changed" — the call returns as soon as someone changes the plan, comments, ' +
      'decides, or picks up or moves a task. Call it again to keep following a shared session. ' +
      '`hereNow` says who else is on the epic right now, people and their AIs; calling any epic tool ' +
      'shows you there too.',
    inputSchema: {
      type: 'object',
      properties: {
        epicId: { type: 'string', description: 'The epic ID (required)' },
        since: {
          type: 'string',
          description: 'Show changes since this time (RFC 3339, e.g. 2026-09-19T14:00:00Z) instead of ' +
            'since the last catch-up. The first catch-up on an epic covers the last 7 days.',
        },
        markSeen: {
          type: 'boolean',
          description: 'Mark the epic as caught up after answering (default true)',
        },
        waitSeconds: {
          type: 'number',
          description: 'Wait up to this many seconds (max 25) for something new before answering',
        },
      },
      required: ['epicId'],
    },
  },
  {
    name: 'list_epic_comments',
    description: 'Read an epic\'s discussion (E-259), oldest first. Each comment says who wrote it and, ' +
      'when an AI wrote it for them, which AI (`agentName`). Replies carry `parentId`. ' +
      'Read this before planning or changing a shared epic: other people\'s questions and objections live here. ' +
      'Each comment has a `kind` (comment, question, objection, alternative); the last three stay open until ' +
      '`resolvedAt` is set. Pass open:true for only the ones still waiting — check it before approving a plan.',
    inputSchema: {
      type: 'object',
      properties: {
        epicId: { type: 'string', description: 'The epic ID (required)' },
        limit: { type: 'number', description: 'Maximum comments to return (default 100, max 500)' },
        open: { type: 'boolean', description: 'Only the questions, objections and alternatives not yet settled' },
      },
      required: ['epicId'],
    },
  },
  {
    name: 'add_epic_comment',
    description: 'Post to an epic\'s discussion (E-259), or reply to a comment with `parentId`. ' +
      'Posted as the person whose key you use, marked as written by you. ' +
      'Mentioned people, the author you reply to and everyone following the epic are notified, ' +
      'and posting makes that person follow it. Write plainly: one point per comment, readable by anyone.\n\n' +
      'Say what the comment is with `kind`: a `question` you need answered, an `objection` to the plan, or ' +
      'an `alternative` approach. Those stay open until settled, show up in catch me up, and an open objection ' +
      'warns whoever approves the plan. To answer one, reply with parentId and resolvesParent:true ' +
      '(the person who raised it, or the epic\'s owner, may settle it; anyone may reply).',
    inputSchema: {
      type: 'object',
      properties: {
        epicId: { type: 'string', description: 'The epic ID (required)' },
        content: { type: 'string', description: 'The comment (markdown)' },
        parentId: { type: 'string', description: 'Reply to this comment' },
        mentions: { type: 'array', items: { type: 'string' }, description: 'User IDs to notify' },
        kind: {
          type: 'string',
          enum: ['comment', 'question', 'objection', 'alternative'],
          description: 'What this is (default comment). Replies are always comments.',
        },
        resolvesParent: {
          type: 'boolean',
          description: 'With parentId: this reply settles the question, objection or alternative it answers',
        },
      },
      required: ['epicId', 'content'],
    },
  },
  {
    name: 'manage_plan_proposal',
    description: 'Suggest a change to an epic\'s plan when you cannot save it yourself, and answer ' +
      'suggestions on plans you own (E-259).\n\n' +
      'propose: send the plan you WANT, exactly as you would to update_epic_plan. The server works out ' +
      'what you changed and lists it as separate changes, each with a plain sentence, so the owner can ' +
      'take some and leave others. Nothing changes until they do.\n' +
      'list: what is waiting on an epic. Open ones come first, and each change that no longer fits the ' +
      'current plan is flagged with the reason.\n' +
      'review (owner, editors, creator or org admin only): `accept` and `reject` name changes by their op id. ' +
      'A change you name in neither is left for later and the proposal stays open. A change whose task ' +
      'someone has since removed is reported back as stale rather than quietly reapplied.\n' +
      'withdraw: take back a proposal you made.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['propose', 'list', 'get', 'review', 'withdraw'],
          description: 'What to do',
        },
        epicId: { type: 'string', description: 'The epic (required for propose and list)' },
        proposalId: { type: 'string', description: 'The proposal (required for get, review and withdraw)' },
        plan: {
          type: 'object',
          description: 'propose: the whole plan you want, same shape as update_epic_plan. Keep each ' +
            'planned task\'s id so your change is matched to the right task.',
        },
        title: { type: 'string', description: 'propose: a short name for the proposal' },
        rationale: { type: 'string', description: 'propose: why, in a sentence or two, in plain language' },
        accept: {
          type: 'array',
          items: { type: 'string' },
          description: 'review: op ids of the changes you are taking',
        },
        reject: {
          type: 'array',
          items: { type: 'string' },
          description: 'review: op ids of the changes you are turning down',
        },
        note: { type: 'string', description: 'review: what you want to say back, in your own words' },
        status: { type: 'string', description: 'list: only proposals in this state (default: all)' },
      },
      required: ['action'],
    },
  },
];

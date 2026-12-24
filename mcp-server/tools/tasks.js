/**
 * Task Tools
 * MCP tools for managing tasks
 *
 * Project-First Hierarchy: Tasks belong to projects (required), with optional
 * epic grouping. Code links are derived from the files a task touches, which
 * resolve to the features that own them (E-258).
 *
 * NAMING (E-107): a project's type renames a task and its statuses — a sales
 * project calls a task an "Activity" and calls `in_review` "Awaiting Approval".
 * Read the words from `get_current_project_context().terminology` and use them
 * in anything a person reads. The status VALUES sent to the API never change.
 */

import { LINKS_ARRAY_SCHEMA, RELATED_ITEM_SCHEMA } from './link-params.js';
import { TASK_ITEM_PROPERTIES } from './task-item-schema.js';
import { TASK_TYPE_PROPERTY } from './task-type.js';
import { HOW_IT_WORKS_HINT, REF_HINT } from './ref-hint.js';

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

export const TASK_TOOLS = [
  {
    name: 'manage_task',
    description: 'Tasks: create, update, link commits. Creating: get_context (keyword query) first; say ' +
      'WHY, WHERE (files/endpoints) and HOW; steps name files; link the feature it advances (links, from ' +
      'search_features); pass changedFiles. link_commit: summarize each `manifest.needsSummary` path with ' +
      'update_manifest_entries. `possibleDuplicates` on create: if one is the same work, tell ' +
      'your person. Create only: reviewers, knowledge, steps, linkedFiles, assignee*; status, add*/remove*/' +
      'toggle* are update only. ' + REF_HINT,
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'create', 'update', 'complete', 'defer', 'link_commit', 'unlink_commit', 'get_commits',
            'generate_how_it_works', 'apply_how_it_works', 'how_it_works_context', 'claim', 'release',
            'list_suggested_edits', 'answer_suggested_edit', 'reminders',
          ],
          description: '"claim" before starting on a shared epic so other AIs pick other work (2h, renewed ' +
            'by updates); if someone else holds it, pick another task. "release" gives it back. On someone ' +
            'else\'s claimed task, edits become suggestions; status/assignee/step changes are refused. ' +
            '"answer_suggested_edit": claimer or epic runner accepts/rejects, author withdraws. "reminders": ' +
            'one-off, only you (repeating: manage_recurring_task). ' + HOW_IT_WORKS_HINT,
        },
        editId: {
          type: 'string',
          description: 'answer_suggested_edit: the edit to answer',
        },
        answer: {
          type: 'string',
          enum: ['accept', 'reject', 'withdraw'],
          description: 'answer_suggested_edit',
        },
        note: {
          type: 'string',
          description: 'answer_suggested_edit: optional reply',
        },
        reminders: {
          type: 'object',
          description: 'Your own one-off reminders; times without offset are in your timezone',
          properties: {
            add: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  remindAt: {
                    type: 'string',
                    description: 'Local "2026-10-02T09:00" or ISO',
                  },
                  relativeToDue: {
                    type: 'string',
                    description: 'Or before the due date: "1d", "2h"',
                  },
                  timezone: { type: 'string', description: 'IANA zone for a local remindAt' },
                  note: { type: 'string' },
                },
              },
            },
            update: {
              type: 'array',
              description: 'Edit in place: a new time re-arms it; a note alone keeps it where it is',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string', description: 'Reminder ID' },
                  remindAt: { type: 'string' },
                  relativeToDue: { type: 'string' },
                  timezone: { type: 'string' },
                  note: { type: 'string', description: '"" clears it' },
                },
                required: ['id'],
              },
            },
            remove: {
              type: 'array',
              items: { type: 'string' },
              description: 'Reminder IDs',
            },
            done: {
              type: 'array',
              items: { type: 'string' },
              description: 'IDs of fired reminders you handled; clears them from the Inbox. No taskId needed',
            },
          },
        },
        claimNote: {
          type: 'string',
          description: 'claim: what you are about to do (shown to others)',
        },
        taskId: {
          type: 'string',
          description: 'Required except for create (optional for reminders)',
        },
        markdown: {
          type: 'string',
          description: 'apply_how_it_works: the body you wrote',
        },
        sources: {
          type: 'object',
          description: 'apply_how_it_works: {claims:[{text, sources, confidence}], divergences}',
        },
        projectId: {
          type: 'string',
          description: 'Required for create; link_commit defaults to this repo\'s',
        },
        title: {
          type: 'string',
          description: 'Required for create',
        },
        description: {
          type: 'string',
          description: 'Markdown; real newlines, not literal \\n',
        },
        epicId: {
          type: 'string',
          description: '"" removes it on update',
        },
        priority: {
          type: 'string',
          enum: ['low', 'medium', 'high', 'urgent'],
        },
        // A shorter local wording of TASK_TYPE_PROPERTY.description (manage_task
        // always overrode it). History moved out of the schema in T:4208: this
        // tool could not set taskType until #2545, and the server dropped it on
        // update until #2544.
        taskType: {
          ...TASK_TYPE_PROPERTY,
          description: 'Not cosmetic: "bug" feeds open-bug counts and freeze gates; estimation weights by ' +
            'kind. Default "feature". "testing" verifies another task (set parentTaskId). For create and update; ' +
            '"" on update clears it.',
        },
        parentTaskId: {
          type: 'string',
          description: 'Create only. Expected on a testing task: the task it verifies.',
        },
        estimatedHours: { type: 'number' },
        tagIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'From get_current_project_context. On update REPLACES the set.',
        },
        assigneeType: {
          type: 'string',
          enum: ['human', 'ai'],
        },
        assigneeId: {
          type: 'string',
          description: 'User ID or AI agent identifier',
        },
        assigneeName: { type: 'string' },
        reviewers: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: ['code', 'test'] },
              id: { type: 'string', description: 'User ID' },
              name: { type: 'string' },
            },
            required: ['type', 'id', 'name'],
          },
        },
        knowledge: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: ['fact', 'decision', 'context', 'reference'] },
              content: { oneOf: [{ type: 'string' }, { type: 'object' }] },
              tags: { type: 'array', items: { type: 'string' } },
            },
            required: ['type', 'content'],
          },
          description: 'Create only; on update use addKnowledge',
        },
        steps: {
          type: 'array',
          items: { type: 'string' },
        },
        aiWork: {
          type: 'boolean',
          description: 'AI agent queue; default true, false keeps agents off it',
        },
        origin: {
          type: 'string',
          enum: ['planned', 'discovered', 'scope-creep', 'rework', 'untracked'],
          description: 'For drift classification',
        },
        discoveredDuringTaskId: {
          type: 'string',
          description: 'The task being worked on when this was found',
        },
        linkedFiles: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              path: { type: 'string', description: 'Relative to the project root' },
              source: { type: 'string', enum: ['manual', 'commit', 'mcp'], description: 'Default "mcp"' },
            },
            required: ['path'],
          },
          description: 'Create only; changedFiles is simpler',
        },
        changedFiles: {
          type: 'array',
          items: { type: 'string' },
          description: 'Repo-relative paths you touched; links the owning features. Shared or uncertain ' +
            'ones come back in linkSuggestions.',
        },
        autolink: {
          type: 'boolean',
          description: 'Default true: with no files, links code matching the task\'s words',
        },
        // --- Update-only fields below unless noted ---
        status: {
          type: 'string',
          enum: ['backlog', 'todo', 'in_progress', 'in_review', 'blocked', 'completed', 'cancelled', 'deferred'],
          description: '"deferred" needs deferReason, keeps the epic, drops out of milestone scope and ' +
            'progress; leaves only to backlog or todo.',
        },
        deferReason: {
          type: 'string',
          description: 'Required with status:"deferred"',
        },
        addReviewer: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: ['code', 'test'] },
            id: { type: 'string' },
            name: { type: 'string' },
          },
          required: ['type', 'id', 'name'],
        },
        removeReviewer: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: ['code', 'test'] },
            id: { type: 'string' },
          },
          required: ['type', 'id'],
        },
        addKnowledge: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              type: {
                type: 'string',
                enum: ['fact', 'decision', 'context', 'reference'],
              },
              content: {
                oneOf: [
                  { type: 'string' },
                  { type: 'object' },
                ],
              },
              tags: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['type', 'content'],
          },
        },
        addStep: { type: 'string' },
        toggleSteps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              stepId: { type: 'string' },
              completed: { type: 'boolean' },
            },
            required: ['stepId', 'completed'],
          },
          description: 'Preferred over toggleStep',
        },
        toggleStep: {
          type: 'object',
          properties: {
            stepId: { type: 'string' },
            completed: { type: 'boolean' },
          },
        },
        updateStepContent: {
          type: 'object',
          properties: {
            stepId: { type: 'string' },
            content: { type: 'string' },
          },
        },
        deleteStep: {
          type: 'string',
          description: 'Step ID',
        },
        sprintStartDate: {
          type: 'string',
          description: 'ISO 8601 date for sprint assignment',
        },
        aiAgentName: {
          type: 'string',
          description: 'AI agent that worked on the task',
        },
        addDependency: {
          type: 'string',
          description: 'Blocking task ID; auto-blocks until it completes',
        },
        removeDependency: {
          type: 'string',
          description: 'Auto-unblocks if it was the last blocker',
        },
        addRelatedTask: {
          type: 'string',
          description: 'Task ID for a two-way, non-blocking link',
        },
        removeRelatedTask: { type: 'string' },
        links: LINKS_ARRAY_SCHEMA,
        addLinks: {
          type: 'array',
          items: LINK_ITEM_BRIEF,
          description: 'Same shape as `links`',
        },
        removeLinks: {
          type: 'array',
          items: LINK_ITEM_BRIEF,
        },
        addRelatedItem: {
          ...RELATED_ITEM_BRIEF,
          description: 'DEPRECATED: use addLinks',
        },
        removeRelatedItem: {
          ...RELATED_ITEM_BRIEF,
          description: 'DEPRECATED: use removeLinks',
        },
        addLinkedFile: {
          type: 'object',
          description: 'Enables file-based dependency inference',
          properties: {
            path: { type: 'string', description: 'Relative to the project root' },
            source: { type: 'string', enum: ['manual', 'commit', 'mcp'], description: 'Default "mcp"' },
          },
          required: ['path'],
        },
        removeLinkedFile: {
          type: 'string',
          description: 'Path',
        },
        isBacklogged: { type: 'boolean' },
        backlogPriority: { type: 'number' },
        completionNotes: {
          type: 'string',
          description: 'What you did and did NOT do, and why. Send with update status:"in_review" (a ' +
            'person completes it); the reviewer reads it. On a task in_review or completed, sent alone they ' +
            'replace its notes, if you wrote them, are its assignee, run its epic or administer the project ' +
            '(else 403); other statuses ignore them.',
        },
        reason: {
          type: 'string',
          description: 'Required for defer (keeps its epic)',
        },
        stepId: {
          type: 'string',
          description: 'defer: promote this step to a new deferred task instead (idempotent)',
        },
        unblockedBy: {
          type: 'string',
          description: 'Deferred work: what would unblock it',
        },
        sha: {
          type: 'string',
          description: 'link_commit: full 40-char hash (git rev-parse HEAD); short ones are rejected',
        },
        message: {
          type: 'string',
          description: 'link_commit: first line',
        },
        author: { type: 'string' },
        email: { type: 'string' },
        timestamp: { type: 'string', description: 'link_commit: ISO 8601' },
        url: { type: 'string' },
        branch: { type: 'string' },
        authorType: {
          type: 'string',
          enum: ['human', 'ai_agent'],
        },
        files: {
          type: 'array',
          items: { type: 'string' },
          description: 'link_commit: omit to derive from git',
        },
        updateManifest: {
          type: 'boolean',
          description: 'link_commit: default true',
        },
        commitId: {
          type: 'string',
          description: 'unlink_commit: the linked commit\'s ID, not its SHA',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'create_tasks',
    description: 'Create MANY tasks in ONE call. Use this instead of repeated ' +
      'manage_task action:"create" whenever you are creating more than two tasks at ' +
      'once — breaking an epic into tasks is the case it exists for. One call does ' +
      'the authentication, plan check, rate-limit accounting and database connection ' +
      'setup once instead of per task; a burst of individual creates is what made the ' +
      'app unresponsive for 45 minutes on 2026-07-28. ' +
      'Put shared values (projectId, epicId) at the TOP LEVEL and let the ' +
      'items inherit them — only override per item where a task genuinely differs. ' +
      'Each item accepts the same fields as manage_task action:"create". ' +
      'Returns a per-item result array: on partial failure retry ONLY the items marked ' +
      'failed, since the successful ones already exist and re-sending the whole batch ' +
      'would duplicate them. ' +
      'Limited to 40 tasks per call — split anything larger. ' +
      'For a single task, keep using manage_task action:"create", which also resolves ' +
      'code context and applies links. ' + REF_HINT,
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Project every task belongs to (required). All tasks in one ' +
            'call must share it. Items may omit projectId and inherit this.',
        },
        epicId: {
          type: 'string',
          description: 'Epic applied to every item that does not set its own. The ' +
            'usual case for a breakdown: one epic for the whole batch.',
        },
        tasks: {
          type: 'array',
          description: 'The tasks to create (1-40). Each item takes the same fields ' +
            'as manage_task action:"create" (both draw on the shared item schema, so ' +
            'the two cannot drift); only title is required once the shared projectId ' +
            'is set.',
          items: {
            type: 'object',
            properties: {
              ...TASK_ITEM_PROPERTIES,
              projectId: { type: 'string', description: 'Overrides the shared projectId — must match it' },
              epicId: { type: 'string', description: 'Overrides the shared epicId' },
            },
            required: ['title'],
          },
        },
      },
      required: ['projectId', 'tasks'],
    },
  },
  {
    name: 'search_tasks',
    description: 'Filter tasks, or search them by meaning with searchText (text match if semantic ' +
      'search is unavailable). For all of an epic\'s tasks prefer get_epic includeTasks.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
        },
        epicId: {
          type: 'string',
        },
        status: {
          type: 'string',
          enum: ['backlog', 'todo', 'in_progress', 'in_review', 'blocked', 'completed', 'cancelled', 'deferred'],
        },
        priority: {
          type: 'string',
          enum: ['low', 'medium', 'high', 'urgent'],
        },
        assignedToAI: {
          type: 'boolean',
        },
        isBacklogged: {
          type: 'boolean',
        },
        searchText: {
          type: 'string',
          description: 'Natural language, e.g. "fix login errors"',
        },
        minSimilarity: {
          type: 'number',
          description: 'Semantic search, 0-1 (default 0.3)',
        },
        limit: {
          type: 'number',
          description: 'Default 10 semantic, 50 otherwise',
          default: 50,
        },
      },
    },
  },
  {
    name: 'report_untracked_work',
    description: 'Capture work already done WITHOUT a task, the moment you notice (a quick fix, work ' +
      'found along the way). Creates the task with `origin` (default "untracked"), records branch and ' +
      'changed files as evidence, and starts it in_progress as your active task. Never continue untracked.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
        },
        title: {
          type: 'string',
        },
        description: {
          type: 'string',
          description: 'What was done and why; branch and changed files are appended for you',
        },
        origin: {
          type: 'string',
          enum: ['discovered', 'scope-creep', 'rework', 'untracked'],
          description: '"discovered" while on another task, "scope-creep" beyond the active task, ' +
            '"rework" redoing prior work; default "untracked"',
        },
        discoveredDuringTaskId: {
          type: 'string',
          description: 'The task you were on, for "discovered" or "scope-creep"',
        },
        branch: {
          type: 'string',
        },
        changedFiles: {
          type: 'array',
          items: { type: 'string' },
          description: 'Repo-relative paths changed; linked to the task',
        },
        epicId: {
          type: 'string',
          description: 'The epic it advanced, if known',
        },
        featureId: {
          type: 'string',
          description: 'The feature it advanced (linked relates_to)',
        },
        links: LINKS_ARRAY_SCHEMA,
      },
      required: ['projectId', 'title'],
    },
  },
  {
    name: 'get_task',
    description: 'One task in full, by taskId, ref, or taskNumber + projectId (all of an epic\'s tasks: ' +
      'get_epic includeTasks). `reviewFeedback` on a task sent back from review: address it first. ' +
      '`answeredWhileAway` (each shown once): a person answered questions or decisions on the task; act ' +
      'on those before continuing. `completionNotes`: its current ones.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: {
          type: 'string',
        },
        taskNumber: {
          type: 'number',
          description: 'With projectId: the number shown in the UI',
        },
        projectId: {
          type: 'string',
        },
        ref: {
          type: 'string',
          description: '"T:42", or "web/T:42" in another project. Bare: projectId\'s, else this checkout\'s.',
        },
      },
    },
  },
];

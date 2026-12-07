/**
 * Milestone Tools
 * MCP tools for managing project milestones (version releases and initiatives)
 *
 * Milestones are project-scoped containers for tracking:
 * - Version releases (e.g., v1.2.0, v2.0.0-beta)
 * - Initiatives (e.g., Q1 2025, Sprint 5)
 *
 * Epics can be linked to milestones to track which features/work
 * will be included in a release or initiative.
 */

import { LINKS_ARRAY_SCHEMA } from './link-params.js';
import { MOVE_OUT_DEFERRED_DESCRIPTION, MOVE_OUT_DEFERRED_PROPERTIES } from './move-out-deferred-params.js';

export const MILESTONE_TOOLS = [
  {
    name: 'manage_milestone',
    description: 'Create, update or delete milestones (version releases or initiatives); link epics and ' +
      'test suites; generate the changelog. "draft_whats_new" drafts app-store "What\'s new" copy (within ' +
      'Google Play\'s 500 characters) from the epics WITHOUT saving it: save with update whatsNew. ' +
      '"release" releases to an environment; with release gates it needs a candidate (candidateId, else ' +
      'the newest active) and is REFUSED while a required gate fails (get_release_readiness, ' +
      'manage_release). "freeze"/"unfreeze" set what may still start in the milestone. ' +
      MOVE_OUT_DEFERRED_DESCRIPTION,
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'create', 'update', 'delete',
            'link_epic', 'unlink_epic',
            'generate_changelog', 'draft_whats_new', 'reorder_epics',
            'link_suite', 'unlink_suite',
            'release', 'freeze', 'unfreeze', 'move_out_deferred',
          ],
        },
        // --- Identifiers (used by most actions) ---
        projectId: {
          type: 'string',
        },
        milestoneId: {
          type: 'string',
          description: 'Required for every action but create (or milestoneSlug)',
        },
        milestoneSlug: {
          type: 'string',
          description: 'Alternative to milestoneId',
        },
        // --- Create fields ---
        name: {
          type: 'string',
          description: 'Required for create, e.g. "v1.2.0", "Q1 Launch"',
        },
        type: {
          type: 'string',
          enum: ['version', 'initiative'],
          description: 'Required for create',
        },
        description: {
          type: 'string',
          description: 'Markdown; stays plain text (no backing document)',
        },
        version: {
          type: 'string',
          description: 'Optional semver for type "version", e.g. "2.0.0-beta". Leave empty for a named ' +
            'milestone: each deliverable keeps its own version, set by a release run',
        },
        targetDate: {
          type: 'string',
          description: 'RFC3339, e.g. 2026-03-31T00:00:00Z',
        },
        startDate: {
          type: 'string',
          description: 'RFC3339, not after targetDate; "" or null clears it on update. Unset, reads derive ' +
            'effectiveStartDate from its epics and nested milestones',
        },
        clearStartDate: {
          type: 'boolean',
          description: 'Update: clear the start date; wins over startDate',
        },
        parentMilestoneId: {
          type: 'string',
          description: 'Parent milestone in the same project (max depth 3). Omitted = top-level on create, ' +
            'unchanged on update; "" on update makes it top-level',
        },
        status: {
          type: 'string',
          enum: ['planned', 'in_progress', 'released', 'archived'],
          description: 'Default "planned"',
        },
        links: LINKS_ARRAY_SCHEMA,
        items: {
          type: 'array',
          description: 'Epics, in display order. On update it REPLACES the list ([] empties it; omit to ' +
            'leave it). An epic in another open milestone is refused. For one epic use link_epic/unlink_epic',
          items: {
            type: 'object',
            properties: {
              entityId: { type: 'string' },
              entityType: { type: 'string', enum: ['epic'], default: 'epic' },
              priority: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] },
              order: { type: 'number' },
            },
            required: ['entityId'],
          },
        },
        changelog: {
          type: 'string',
          description: 'Markdown, for type "version"',
        },
        whatsNew: {
          type: 'string',
          description: 'App-store "What\'s new" text, separate from the changelog. Max 4000 (App Store); ' +
            'keep within 500 for Google Play. "" clears it',
        },
        // --- Update-only fields ---
        releasedDate: {
          type: 'string',
          description: 'Update: RFC3339, usually with status "released"',
        },
        // --- link_epic / unlink_epic fields ---
        epicId: {
          type: 'string',
          description: 'unlink_epic; link_epic takes epicId OR epicIds',
        },
        epicIds: {
          type: 'array',
          items: { type: 'string' },
          maxItems: 100,
          description: 'link_epic: several in one transaction. One result each: linked | moved | ' +
            'already_here | refused (names its milestone) | not_found; a refusal does not stop the rest',
        },
        move: {
          type: 'boolean',
          description: 'link_epic: move an epic out of another milestone instead of refusing (movedFrom ' +
            'names it). A moved epic keeps its status; only a first milestone promotes backlog to ready',
        },
        confirmReleased: {
          type: 'boolean',
          description: 'link_epic with move: allow moving to or from a released/archived milestone, which ' +
            'rewrites what shipped. Only when the user confirmed',
        },
        entityType: {
          type: 'string',
          enum: ['epic'],
          default: 'epic',
        },
        priority: {
          type: 'string',
          enum: ['critical', 'high', 'medium', 'low'],
          description: 'link_epic, link_suite; default "medium"',
        },
        // --- reorder_epics fields ---
        itemIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'reorder_epics: the linked item IDs, all of them, in the new order',
        },
        // --- link_suite / unlink_suite fields ---
        suiteId: {
          type: 'string',
          description: 'link_suite, unlink_suite',
        },
        // --- release fields ---
        environment: {
          type: 'string',
          description: 'release: id, key or alias',
        },
        candidateId: {
          type: 'string',
          description: 'release: candidate id or version label; default the newest active',
        },
        notes: {
          type: 'string',
          description: 'release',
        },
        // --- freeze fields ---
        freezeType: {
          type: 'string',
          enum: ['milestone-freeze', 'testing-only', 'stabilization', 'full-freeze'],
          description: 'freeze: what may still start. stabilization = bugs and testing; testing-only; ' +
            'full-freeze = nothing',
        },
        reason: {
          type: 'string',
          description: 'freeze',
        },
        // --- move_out_deferred fields ---
        ...MOVE_OUT_DEFERRED_PROPERTIES,
      },
      required: ['action', 'projectId'],
    },
  },
  {
    name: 'get_milestone',
    description: 'Retrieve a single milestone by ID, or list all milestones for a project. ' +
      'Provide milestoneId (or milestoneSlug) for single lookup, or just projectId to list all. ' +
      'Optionally include progress data, or (includeNestedReleases) what its sub-milestones released. ' +
      'Responses include `descriptionDocumentId` — the id of the backing rich-description Document ' +
      'when the description has been promoted to one (E-189), otherwise omitted. ' +
      '`startDate` is the milestone\'s own start, if set. `effectiveStartDate` is when it actually starts: ' +
      '`startDate` if set, else the earliest start of its epics or of its nested milestones; ' +
      '`effectiveStartSource` says which ("milestone" | "epics" | "children"). ' +
      'Both are omitted when nothing is dated. ' +
      'A single lookup also returns `freezeHistory`: the last 5 changes of the milestone\'s freeze, newest first, ' +
      'each {state, freezeType, previousState, previousType, actorType, actorName, at, onRelease}. ' +
      'Read it to answer who set or lifted a freeze, and when; `onRelease` means releasing the milestone lifted it.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'The project ID (required)',
        },
        milestoneId: {
          type: 'string',
          description: 'Milestone ID for single lookup',
        },
        milestoneSlug: {
          type: 'string',
          description: 'Milestone slug for single lookup (alternative to milestoneId)',
        },
        includeProgress: {
          type: 'boolean',
          description: 'If true, include progress data (overall percentage, epic breakdown) and the forecast ' +
            '(E-309): forecast {expectedDate, earliest, latest, ratePerWeek, remaining, addedPerWeek, creepDate, basis}, ' +
            'onTrack (on_track|at_risk|off_track|unknown), state, stalled, lowData, a plain-language reason (say it ' +
            'as given), and for a parent milestone children[] / ownEpics. The forecast counts tasks first reaching ' +
            'in review or completed in the last 14 days; with too little history (under 2 days, or under 5 ' +
            'finished) it gives counts only, no date. A young milestone (under 14 days) may take its optimistic ' +
            'date from the project\'s last-7-day pace (basis.optimisticFrom "project_pace", basis.projectPacePerWeek); ' +
            'the expected date stays on its own pace, so that lifts Off track to At risk at most. ' +
            'progress.children[] (a parent only) is each direct sub-milestone in display order (target date, then ' +
            'version, then creation) with {id, name, slug, status, version, targetDate, targetDateDerived, ' +
            'effectiveStartDate, childCount, epicCount, completedEpics, taskCount, tasksResolved, deferredCount, ' +
            'percentage} over its subtree; each progress.epics[] row says milestoneId (the milestone holding it) and ' +
            'childMilestoneId (the sub-milestone it groups under; absent for the milestone\'s own epics), with its ' +
            'startDate/endDate',
        },
        includeNestedReleases: {
          type: 'boolean',
          description: 'Single lookup only. If true, also return `nestedReleases`: what the milestone\'s direct ' +
            'sub-milestones released, for a parent such as 1.7.0 whose own releases are empty. ' +
            '{milestoneId, evaluatedAt, total (direct sub-milestones), releases[], notListed[]}. releases[] are the ' +
            'released and releasing children, releasing first, then newest released first; each is {milestoneId, ' +
            'name, slug, version, status, state (released|releasing), releasedAt, releasedAtSource ' +
            '(released_date|deployment), run (a release run going, if any), summary, deliverables[] (per-deliverable ' +
            'release status)}. notListed[] are the children with nothing released and nothing on its way. ' +
            'Grandchildren are left to their own parent.',
        },
        // --- List filters (used when no milestoneId/milestoneSlug) ---
        type: {
          type: 'string',
          enum: ['version', 'initiative'],
          description: 'Filter by milestone type (list mode only)',
        },
        status: {
          type: 'string',
          enum: ['planned', 'in_progress', 'released', 'archived'],
          description: 'Filter by milestone status (list mode only)',
        },
      },
      required: ['projectId'],
    },
  },
];

/**
 * Testing Tools
 * MCP tools for managing test cases, test suites, and test runs
 *
 * Consolidated:
 * - manage_test_case (create/update/delete/record_run)
 * - manage_test_suite (create/update/delete/add_cases/remove_cases)
 * - list_test_cases (get single or list with filters)
 * - list_test_suites (get single or list with filters)
 * - get_testing_summary (unchanged)
 */

import { LINKS_ARRAY_SCHEMA } from './link-params.js';

export const TESTING_TOOLS = [
  {
    name: 'manage_test_case',
    description: 'Create, update, delete test cases, or record a test run. ' +
      'Test cases belong to projects and define verification criteria with optional structured steps. ' +
      'action "bulk" applies one bulkAction to many cases (caseIds or a filter, max 500); dryRun first.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['create', 'update', 'delete', 'record_run', 'bulk'],
          description: 'Action to perform',
        },
        // --- Identifiers ---
        projectId: {
          type: 'string',
          description: 'Project ID (required for all actions)',
        },
        caseId: {
          type: 'string',
          description: 'Test case ID (required for update, delete, record_run)',
        },
        // --- Create/update fields ---
        title: {
          type: 'string',
          description: 'Test case title (required for create, optional for update)',
        },
        description: {
          type: 'string',
          description: 'Description of what this test case verifies. Used by create and update.',
        },
        preconditions: {
          type: 'string',
          description: 'Preconditions before executing the test. Used by create and update.',
        },
        steps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              instruction: {
                type: 'string',
                description: 'The step instruction to execute',
              },
              expectedResult: {
                type: 'string',
                description: 'The expected result after executing the step',
              },
            },
          },
          description: 'Ordered list of test steps. Used by create and update.',
        },
        priority: {
          type: 'string',
          enum: ['critical', 'high', 'medium', 'low'],
          description: 'Priority level. Used by create and update.',
        },
        category: {
          type: 'string',
          enum: ['functional', 'regression', 'edge_case', 'error_handling', 'performance', 'security', 'accessibility'],
          description: 'Test category. Used by create, update and bulk set_category. Spelling variants such as ' +
            '"Edge-case" are folded; anything else is rejected.',
        },
        links: LINKS_ARRAY_SCHEMA,
        environments: {
          type: 'array',
          items: { type: 'string' },
          description: 'Target environments (e.g., ["staging", "production"]). Used by create and update.',
        },
        lifecycleStatus: {
          type: 'string',
          enum: ['active', 'needs_review', 'stale', 'deprecated'],
          description: 'Lifecycle status. Used by create and update.',
        },
        retention: {
          type: 'string',
          enum: ['transient', 'persistent'],
          description: 'Retention type: transient (auto-cleaned) or persistent. Used by create and update.',
        },
        externalKey: {
          type: 'string',
          description: 'The id a test runner reports for this case (JUnit classname.name), which CI results ' +
            'match on; unique per project. Used by create and update; on update "" clears it.',
        },
        // --- Create-only fields ---
        originTaskId: {
          type: 'string',
          description: 'Origin task ID that generated this test case (create only)',
        },
        taskId: {
          type: 'string',
          description: 'Deprecated: use originTaskId instead (create only)',
        },
        linkedTaskIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Array of task IDs this test case is linked to (create only)',
        },
        epicId: {
          type: 'string',
          description: 'Optional epic ID for context (create only)',
        },
        userName: {
          type: 'string',
          description: 'Name of the user creating the test case. Used by create and record_run.',
        },
        // --- Record run fields ---
        overallStatus: {
          type: 'string',
          enum: ['pass', 'fail', 'skip', 'blocked'],
          description: 'Overall result of the test run (required for record_run)',
        },
        stepResults: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              stepId: {
                type: 'string',
                description: 'The ID of the step',
              },
              status: {
                type: 'string',
                description: 'Result status for this step (pass/fail/skip/blocked)',
              },
              actualResult: {
                type: 'string',
                description: 'What actually happened when the step was executed',
              },
            },
          },
          description: 'Per-step execution results (record_run only)',
        },
        notes: {
          type: 'string',
          description: 'Additional notes about the test run (record_run only)',
        },
        environment: {
          type: 'string',
          description: 'Environment where the test was executed e.g. "staging" (record_run only)',
        },
        duration: {
          type: 'number',
          description: 'Duration of the test run in milliseconds (record_run only)',
        },
        releaseCandidateId: {
          type: 'string',
          description: 'Release candidate that was tested, so readiness can count it (record_run only)',
        },
        commitSha: {
          type: 'string',
          description: 'Commit that was tested (record_run only)',
        },
        // --- bulk ---
        bulkAction: {
          type: 'string',
          enum: ['set_priority', 'set_category', 'set_lifecycle', 'add_to_suite', 'delete'],
          description: 'bulk: what to do to every target case. Reads priority, category, lifecycleStatus or suiteId.',
        },
        caseIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'bulk: the cases to act on (max 500). Or give filter instead.',
        },
        filter: {
          type: 'object',
          description: 'bulk: act on every case matching this Cases-list filter: search, statuses, priorities, ' +
            'categories, lifecycleStatuses, retentions, suiteIds, notInSuiteId. Refused if more than 500 match.',
        },
        dryRun: {
          type: 'boolean',
          description: 'bulk: only report how many cases match; change nothing. Use it before a delete.',
        },
        suiteId: {
          type: 'string',
          description: 'bulk add_to_suite: the suite to add the cases to',
        },
      },
      required: ['action', 'projectId'],
    },
  },
  {
    name: 'manage_test_suite',
    description: 'Manage test suites (project-level groupings of cases: regression, smoke…) and their runs. ' +
      'create/update/delete; add_cases/remove_cases (suiteId, cases); reorder_cases (suiteId, ' +
      'cases:[{caseId, position, section?}]; unlisted cases keep their place). update also takes milestoneId + ' +
      'milestonePriority to gate the suite on a milestone ("" clears). ' +
      'Dynamic suites: membershipRule (create/update; conditions AND, values within one OR) keeps matching cases ' +
      'as members; {} clears it, hand-added cases stay. preview_rule (rule, suiteId?) shows matches and what ' +
      'saving would change. ' +
      'Runs: start_run with suiteId, suiteIds (a plan run; a case in two suites runs once), caseIds or filter (ad ' +
      'hoc, no suite), plus environment, releaseCandidateId? (lets release gates read the run) and assignments; ' +
      'then record_result (runId, caseId, overallStatus) per case and complete_run (runId); neither needs ' +
      'suiteId. List runs with list_test_suites runs:true. ' +
      'import_results records a CI results file (JUnit XML, xUnit v2 XML, or JSON ' +
      '{durationMs?,results:[{key,name,status,durationMs,message}]}; top-level durationMs is the run\'s ' +
      'wall-clock time) as one completed run with trigger "ci": filePath or ' +
      'content, plus suite?, environment, commitSha. A result matches the case whose externalKey equals JUnit ' +
      'classname.name (set with manage_test_case). Re-importing the same file for the same suite, commit and ' +
      'environment returns the first import (duplicate:true). With runId it records into that open run instead ' +
      '(its environment, commit and candidate; matched cases not in the run come back in skipped). Unmatched ' +
      'results are returned and kept 30 days: map_unmatched (key, caseId) sets that case\'s externalKey and ' +
      'records the kept results on it; create_case_from_unmatched (key, name?, caseTitle?, casePriority?, ' +
      'caseCategory?, suiteId?) creates a persistent case for the key instead, adds it to suiteId (id or slug) and ' +
      'maps it.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'create', 'update', 'delete', 'add_cases', 'remove_cases',
            'start_run', 'record_result', 'complete_run', 'import_results', 'map_unmatched',
            'create_case_from_unmatched', 'preview_rule', 'reorder_cases',
          ],
          description: 'Action to perform',
        },
        // --- Identifiers ---
        projectId: {
          type: 'string',
        },
        suiteId: {
          type: 'string',
          description: 'Test suite ID',
        },
        // --- Create/update fields ---
        title: {
          type: 'string',
          description: 'Suite title (required for create)',
        },
        description: {
          type: 'string',
          description: 'Suite description (create_case_from_unmatched: the case\'s)',
        },
        category: {
          type: 'string',
          enum: ['regression', 'smoke', 'acceptance', 'integration', 'custom'],
          description: 'Default "custom"',
        },
        links: LINKS_ARRAY_SCHEMA,
        // --- Create-only fields ---
        organizationId: {
          type: 'string',
          description: 'create: resolved from the API key if omitted',
        },
        userName: {
          type: 'string',
          description: 'create: the creator\'s name',
        },
        // --- Add/remove cases fields ---
        cases: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              caseId: {
                type: 'string',
              },
              taskId: {
                type: 'string',
                description: 'Task the case is linked to',
              },
              position: {
                type: 'number',
                description: 'reorder_cases: 0-based',
              },
              section: {
                type: 'string',
                description: 'reorder_cases: section heading ("" for none)',
              },
            },
            required: ['caseId'],
          },
        },
        // --- Dynamic suites and gating (E-278 #3038, #3037; MCP #3060) ---
        membershipRule: {
          type: 'object',
          properties: {
            search: { type: 'string', description: 'Substring of title or category' },
            priorities: { type: 'array', items: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] } },
            categories: { type: 'array', items: { type: 'string' } },
            lifecycleStatuses: {
              type: 'array', items: { type: 'string', enum: ['active', 'needs_review', 'stale', 'deprecated'] },
            },
            retentions: { type: 'array', items: { type: 'string', enum: ['transient', 'persistent'] } },
            excludeCaseIds: {
              type: 'array', items: { type: 'string' }, description: 'Keep these out even when they match',
            },
          },
          description: 'Membership rule; {} on update clears it',
        },
        rule: {
          type: 'object',
          description: 'Same shape as membershipRule',
        },
        previewLimit: {
          type: 'number',
          description: 'Default 10, max 50',
        },
        milestoneId: {
          type: 'string',
          description: 'update: gate on this milestone ("" clears)',
        },
        milestonePriority: {
          type: 'string',
          enum: ['critical', 'high', 'medium', 'low', ''],
          description: 'How much it gates ("" clears)',
        },
        // --- Suite run fields (start_run, record_result, complete_run) ---
        suiteIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Max 20. start_run takes one of suiteId, suiteIds, caseIds, filter',
        },
        caseIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Max 500',
        },
        filter: {
          type: 'object',
          description: 'Cases-list filter (search, statuses, priorities, categories, lifecycleStatuses, ' +
            'retentions, suiteIds, notInSuiteId); refused over 500 matches',
        },
        runTitle: {
          type: 'string',
          description: 'Name for a plan or ad-hoc run',
        },
        assignments: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              assigneeId: { type: 'string', description: 'User id, or an AI agent id such as "claude"' },
              suiteId: { type: 'string', description: 'Its cases in the run' },
              caseIds: { type: 'array', items: { type: 'string' }, description: 'These cases' },
            },
            required: ['assigneeId'],
          },
          description: 'suiteId or caseIds per entry; case-level wins; unassigned cases are open to anyone',
        },
        assigneeId: {
          type: 'string',
          description: 'Run owner (default you)',
        },
        runId: {
          type: 'string',
        },
        environment: {
          type: 'string',
          description: 'e.g. "staging"',
        },
        environmentId: {
          type: 'string',
          description: 'Instead of environment',
        },
        releaseCandidateId: {
          type: 'string',
          description: 'Its commit is recorded too',
        },
        commitSha: {
          type: 'string',
          description: 'When there is no candidate',
        },
        deliverable: {
          type: 'string',
          description: 'import_results: the tested deliverable\'s key, so a commit shared by several counts for ' +
            'this one\'s candidate',
        },
        notes: {
          type: 'string',
          description: 'start_run, record_result',
        },
        caseId: {
          type: 'string',
        },
        key: {
          type: 'string',
          description: 'Unmatched result key (classname.name)',
        },
        // --- create_case_from_unmatched (E-278 #3062) ---
        name: {
          type: 'string',
          description: 'Test name from the results',
        },
        caseTitle: {
          type: 'string',
          description: 'Default: from name or key',
        },
        casePriority: {
          type: 'string',
          enum: ['critical', 'high', 'medium', 'low'],
          description: 'Default medium',
        },
        caseCategory: {
          type: 'string',
          enum: ['functional', 'regression', 'edge_case', 'error_handling', 'performance', 'security', 'accessibility'],
          description: 'Default regression',
        },
        overallStatus: {
          type: 'string',
          enum: ['pass', 'fail', 'skip', 'blocked'],
          description: 'record_result',
        },
        duration: {
          type: 'number',
          description: 'ms',
        },
        status: {
          type: 'string',
          enum: ['completed', 'cancelled', 'in_progress'],
          description: 'complete_run: default completed',
        },
        skipRemaining: {
          type: 'boolean',
          description: 'complete_run: skip cases with no result; without it, unrun cases refuse completion',
        },
        // --- import_results (E-278 #3043) ---
        filePath: {
          type: 'string',
          description: 'Local results file (max 10 MB)',
        },
        content: {
          type: 'string',
          description: 'File content, instead of filePath',
        },
        format: {
          type: 'string',
          enum: ['junit', 'xunit', 'json'],
          description: 'Detected if omitted',
        },
        suite: {
          type: 'string',
          description: 'import_results: suite id or slug',
        },
        fileName: {
          type: 'string',
          description: 'Upload name (default the file\'s)',
        },
        unmatched: {
          type: 'string',
          enum: ['all', 'failures'],
          description: 'Unmatched results to keep (default all; failures = fail/blocked)',
        },
      },
      required: ['action', 'projectId'],
    },
  },
  {
    name: 'list_test_cases',
    description: 'List test cases or get a single test case. ' +
      'Provide testCaseId (+ projectId) for single lookup, or projectId with optional filters for listing. ' +
      'With testCaseId and fixPrompt:true, get the prompt for fixing that case\'s failure. ' +
      'A list response includes `total` (every case matching the filters) — read it before concluding a case ' +
      'does not exist, since one page holds at most 200.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Project ID (required)',
        },
        // --- Single lookup ---
        testCaseId: {
          type: 'string',
          description: 'Test case ID for single lookup',
        },
        runHistory: {
          type: 'boolean',
          description: 'With testCaseId: return that case\'s run history instead, newest first, with suite and ' +
            'release candidate per run. Pages with limit and before (the previous page\'s nextCursor).',
        },
        before: {
          type: 'string',
          description: 'runHistory paging: nextCursor from the previous page',
        },
        fixPrompt: {
          type: 'boolean',
          description: 'With testCaseId: return a ready-to-use prompt for fixing a FAILED run of that case — ' +
            'the repro ' +
            '(steps through the first failure, expected vs actual, screenshots, environment, release candidate, ' +
            'commit), the task and features it belongs to, any fix task already filed, and the EzModo calls that ' +
            'record the fix. Describes the newest failed run unless runId, testRunId or environment narrows it. ' +
            'Errors when the case has no failed run.',
        },
        runId: {
          type: 'string',
          description: 'fixPrompt: the case\'s failed result in this suite/project run',
        },
        testRunId: {
          type: 'string',
          description: 'fixPrompt: this specific test run (from runHistory)',
        },
        environment: {
          type: 'string',
          description: 'fixPrompt: the newest failed run in this environment',
        },
        // --- List filters ---
        originTaskId: {
          type: 'string',
          description: 'Filter by origin task ID',
        },
        taskId: {
          type: 'string',
          description: 'Deprecated: use originTaskId instead',
        },
        category: {
          type: 'string',
          description: 'Filter by test category (e.g., "functional", "regression")',
        },
        priority: {
          type: 'string',
          enum: ['critical', 'high', 'medium', 'low'],
          description: 'Filter by priority level',
        },
        status: {
          type: 'string',
          enum: ['not_run', 'pass', 'fail', 'skip', 'blocked'],
          description: 'Filter by latest run status',
        },
        epicId: {
          type: 'string',
          description: 'Filter by epic ID',
        },
        lifecycleStatus: {
          type: 'string',
          enum: ['active', 'needs_review', 'stale', 'deprecated'],
          description: 'Filter by lifecycle status',
        },
        retention: {
          type: 'string',
          enum: ['transient', 'persistent'],
          description: 'Filter by retention type',
        },
        suiteId: {
          type: 'string',
          description: 'Filter to cases in this suite',
        },
        notInSuiteId: {
          type: 'string',
          description: 'Exclude cases already in this suite (e.g. to find cases to add to it)',
        },
        countBy: {
          type: 'string',
          enum: ['suite', 'category', 'priority', 'status'],
          description: 'Return per-group counts (total and pass/fail/skip/blocked/not run) under the same filters ' +
            'instead of cases. A case in two suites counts in both suite groups; key "" is the none group.',
        },
        search: {
          type: 'string',
          description: 'Case-insensitive substring of the title or category',
        },
        sortBy: {
          type: 'string',
          enum: ['createdAt', 'title', 'priority', 'lastRun'],
          description: 'Sort column (offset paging only; lastRun puts never-run cases last)',
        },
        sortDir: {
          type: 'string',
          enum: ['asc', 'desc'],
          description: 'Sort direction (default asc)',
        },
        limit: {
          type: 'number',
          description: 'Max results per page (default 50, max 200)',
        },
        offset: {
          type: 'number',
          description: 'Skip this many matching cases (offset paging). Cannot be combined with cursor.',
        },
        cursor: {
          type: 'string',
          description: 'Pagination cursor from a previous response (created-at order; cannot be combined with sortBy)',
        },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'list_test_suites',
    description: 'List test suites or get a single test suite. ' +
      'Provide testSuiteId (+ projectId) for single lookup, or projectId with optional filters for listing. ' +
      'With runs:true, list test runs across the project instead — every suite, plan and ad-hoc run, newest ' +
      'first — filtered by runStatus, suiteId, environment, releaseCandidateId, assigneeId and trigger; the ' +
      'response has `total`. With runs:true and runId, get one run with its cases, assignees and results. ' +
      'With testSuiteId and caseOrder:true, get the suite\'s cases in order with sections and source ' +
      '(manual or rule). ' +
      'With testSuiteId and matrix:true, get each case\'s result in the suite\'s latest matrixRuns runs (default 10).',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Project ID (required)',
        },
        // --- Single lookup ---
        testSuiteId: {
          type: 'string',
          description: 'Test suite ID for single lookup',
        },
        // --- List filters ---
        category: {
          type: 'string',
          enum: ['regression', 'smoke', 'acceptance', 'integration', 'custom'],
          description: 'Filter by suite category',
        },
        limit: {
          type: 'number',
          description: 'Max results per page (default 50, max 200)',
        },
        cursor: {
          type: 'string',
          description: 'Pagination cursor from a previous response',
        },
        // --- One suite's order and matrix (E-278 #3037, MCP #3060) ---
        caseOrder: {
          type: 'boolean',
          description: 'With testSuiteId: the suite\'s case order, sections and membership source',
        },
        matrix: {
          type: 'boolean',
          description: 'With testSuiteId: the case × run results matrix of the suite\'s latest runs',
        },
        matrixRuns: {
          type: 'number',
          description: 'matrix:true — how many latest runs (1-20, default 10)',
        },
        // --- Runs (runs:true) ---
        runs: {
          type: 'boolean',
          description: 'List test runs across the project instead of suites',
        },
        runId: {
          type: 'string',
          description: 'runs:true — get this one run in full',
        },
        runStatus: {
          type: 'string',
          description: 'runs:true — active (pending + in_progress), pending, in_progress, completed or cancelled; ' +
            'comma-separate several',
        },
        suiteId: {
          type: 'string',
          description: 'runs:true — runs of this suite, including plan runs that took cases from it',
        },
        environment: {
          type: 'string',
          description: 'runs:true — environment name or registry id',
        },
        releaseCandidateId: {
          type: 'string',
          description: 'runs:true — runs of this build',
        },
        assigneeId: {
          type: 'string',
          description: 'runs:true — runs this person owns or has cases assigned in',
        },
        trigger: {
          type: 'string',
          enum: ['manual', 'release', 'ci'],
          description: 'runs:true — what started the run (ci = a results import)',
        },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'get_testing_summary',
    description: 'Get aggregate test statistics for a project (or a specific task) ' +
      'including pass/fail counts, coverage, recent run history, and ' +
      'per-environment breakdowns. The project summary also has caseCount (real cases; ' +
      'totalCases counts case x environment), flakyCount/flakyCases and medianRunAgeDays. ' +
      'view "confidence" returns shipping confidence for a release candidate per environment ' +
      '(pass rate, suites run and not run, suite_pass_rate gate status); view "trend" returns ' +
      'daily pass/fail/skip/blocked counts. view "health" answers whether testing itself is healthy ' +
      'over days (vs the days before): suite run time (median, p90, change), slowest cases, flaky cases ' +
      '(pass and fail on one commit, scored flips/runs, each with its linked tasks), new vs ongoing ' +
      'failures, manual run time and wait with recent runs, and release wait per candidate (with its releaseId); ' +
      'filter with environmentId, suiteId, kind.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Project ID (required)',
        },
        taskId: {
          type: 'string',
          description: 'Optional: filter summary to a specific task (view "summary" only)',
        },
        view: {
          type: 'string',
          enum: ['summary', 'confidence', 'trend', 'health'],
          description: 'What to return (default "summary")',
        },
        candidateId: {
          type: 'string',
          description: 'view "confidence": release candidate id; default the newest active candidate',
        },
        days: {
          type: 'number',
          description: 'view "trend" or "health": days of history, 1-90 (default 30)',
        },
        environmentId: {
          type: 'string',
          description: 'view "health": only this environment',
        },
        suiteId: {
          type: 'string',
          description: 'view "health": only this suite\'s runs',
        },
        kind: {
          type: 'string',
          enum: ['ci', 'regression', 'smoke', 'manual'],
          description: 'view "health": only runs of this kind. A suite whose category is regression or smoke is that kind; ' +
            'otherwise a CI upload is ci and anything else (a person, a release, results recorded outside a run) is manual',
        },
      },
      required: ['projectId'],
    },
  },
];

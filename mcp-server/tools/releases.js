/**
 * Release Readiness tool definitions (E-262).
 *
 * The model: a MILESTONE is the release target (v1.4.0). A release CANDIDATE is
 * one build of it (1.4.0-rc.2), promoted through the project's environments.
 * The CHECKLIST is the human steps; GATES are the machine checks per
 * environment; READINESS combines them into go / no_go / go_with_waivers with a
 * reason on every row. A WAIVER is how a release goes out incomplete on purpose.
 *
 * E-280: a RELEASE is a DELIVERABLE (api, web, desktop — what the project
 * ships on its own version line) at a version. Candidates are builds of a
 * release. A milestone is optional planning the release can point at. Every
 * project has a default deliverable, so the milestone-first actions keep
 * working. Deliverables are a release axis only: work is never linked to them.
 *
 * Nothing here assumes a CI provider: pipelines report checks and deployments
 * with manage_release report_check / report_deployment (or `ezmodo release
 * report`), and GitHub data is read automatically when a candidate has a SHA.
 */

export const RELEASE_TOOLS = [
  {
    name: 'get_release_readiness',
    description: 'Answer "what is blocking this release?". Modes: ' +
      '(1) candidateId + environment → the go/no-go for that candidate in that environment: verdict ' +
      '(go | go_with_waivers | no_go), every gate with status and reason, the checklist, waivers, and nextAction ' +
      '(the single next step). Blocking rows carry howToWaive. ' +
      '(2) candidateId alone → the readiness matrix: the same for every environment on its deliverable\'s route. ' +
      'Instead of candidateId, name the build as deliverable + version (+ candidate label): the release\'s newest ' +
      'candidate that was not rejected, or the one with that label (deliverable omitted = the project\'s default; ' +
      'projectId defaults to .ezmodo/config.json). ' +
      '(3) releaseId → the release page: route environments, candidates, checklist, contents and effective gates. ' +
      '(4) milestoneId (+ deliverable?) → the milestone\'s release overview: environments, candidates with their ' +
      'promotions, the checklist and the gates. ' +
      '(5) milestoneId + view: "status" → "where is this release?": one row per deliverable with its build, stage, ' +
      'the environment it is in, what it is waiting on and who (waitingOn), and nextAction, plus a one-line summary. ' +
      'Start here when asked what is next for a release or who it is waiting on. ' +
      'Set listGateTypes to get the gate types and their params instead. ' +
      'Environment accepts an id, key or alias ("prod", "stage"). In modes 3 and 4 the per-candidate steps appear ' +
      'once per build (candidateId set, with that build\'s state); the template they are copied from comes back ' +
      'separately as perBuildTemplate (rows the API marks template: true). The template is never open work: ' +
      'nothing can finish it, so do not report it as unfinished — read each build\'s copies instead.',
    inputSchema: {
      type: 'object',
      properties: {
        candidateId: { type: 'string', description: 'Release candidate id (modes 1 and 2)' },
        environment: { type: 'string', description: 'Environment id, key or alias (mode 1)' },
        deliverable: {
          type: 'string', description: 'Deliverable key or id (modes 1, 2 and 4); omitted = the project\'s default',
        },
        version: {
          type: 'string', description: 'Release version, e.g. "0.23.0" — with deliverable, names the build (modes 1 and 2)',
        },
        candidate: {
          type: 'string', description: 'Candidate label or id within that release (default: its newest active one)',
        },
        projectId: {
          type: 'string', description: 'Project id for the deliverable + version lookup (default: .ezmodo/config.json)',
        },
        releaseId: { type: 'string', description: 'Release id (mode 3)' },
        milestoneId: { type: 'string', description: 'Milestone id (modes 4 and 5)' },
        view: {
          type: 'string', enum: ['overview', 'status'],
          description: 'With milestoneId: "overview" (default, mode 4) or "status" (mode 5)',
        },
        listGateTypes: { type: 'boolean', description: 'Return the available gate types and their params' },
      },
    },
  },
  {
    name: 'manage_release',
    // Maintainer notes kept out of the schema: approve exists for deploys where EzModo is the approver (ezmodo's
    // own Forgejo deploys). Response shapes (run_status states, live_now cells, preview_run checks, problems) are
    // described by the responses themselves, so the schema only says what each action is for.
    description: 'Release work: candidates, promotion, checklist, waivers, gates, and check/deployment ' +
      'reports from any pipeline. A release is a deliverable (see manage_deliverable) at a ' +
      'version, named by releaseId or deliverable + version; projectId defaults to .ezmodo/config.json, an ' +
      'omitted deliverable means the project\'s default. Promote is REFUSED while a required or reject gate fails ' +
      '(the error says how to waive each); there is no force: fix it or waive it with a reason. A rejected ' +
      'candidate cannot be promoted. USER-ONLY actions run only on the user\'s explicit instruction. Actions: ' +
      'create_candidate (releaseId; or version + deliverable?, starting the release if new, label defaulting to ' +
      'the version; or milestoneId + versionLabel + deliverable?; kind?, commitSha?, notes?); ' +
      'update_candidate (candidateId, notes?, commitSha?, status: active|rejected|shipped, rejectionReason?; ' +
      'active clears a rejection; versionLabel? renames the build, refused if taken in the release or the build ' +
      'was rejected); ' +
      'release_wait (candidateId, or deliverable + version + candidate?: how long the build has waited in each ' +
      'environment it reached, beside the usual median); ' +
      'promote (candidateId, environment, notes?); sign_off (candidateId, environment, note?); ' +
      'approve (USER-ONLY, their sign-off, never yours; candidateId, environment, note?: a person approves the ' +
      'build where EzModo is the approver. Nothing ships on approval; the deploy workflow starts with the ' +
      'approval\'s id. Supersedes live approvals of older builds there. A CI key cannot approve); ' +
      'cancel_approval (candidateId, environment, reason?: a deploy not yet past the gate is then held); ' +
      'release_to_dev (projectId?, deliverable?, epicId?, milestoneId?, commitSha?: records a release to dev and ' +
      'starts the dev deploy workflow, or waits for the next merge if it can\'t. 409 when devDeploys is ' +
      'on_merge); ' +
      'list_dev_releases (the same filters, limit?, offset?: "is my epic on dev yet?"). ' +
      'RELEASE RUNS ("release 1.6.0", "try this epic on dev"): preview_run (milestoneId, or epicId + projectId?; ' +
      'target?, deliverables? (default: those changed since their last release or already planned), freeze?): ' +
      'the dry run, with the plan and checks; canStart is false while a check is an error. Show the user the plan ' +
      'and checks before start; ' +
      'start (USER-ONLY, same arguments): bumps and deploys per the plan (an epic run releases to dev as main ' +
      'is, no version). A run never promotes or approves: gates and approvals still apply. One running run per ' +
      'milestone (409); ' +
      'run_status (runId, or milestoneId / epicId for its current run: "how is the release going?"); ' +
      'stop_run (runId, reason?: cancels unstarted steps; merged bumps and running deploys stay). ' +
      'BLOCKED RELEASES: problems (the release\'s reported problems and what each holds); ' +
      'report_problem (title, description?, environment? (stop it was found on, default the furthest reached), ' +
      'candidateId?, priority?, holdAll?: files a release-blocking bug and holds the later stops until fixed or ' +
      'waived. Before Production the fix is the next build of the SAME version (+build.N). On a shipped release ' +
      'it holds nothing: offer hotfix or rollback); ' +
      'hold_all (blockerId, holdAll?: pause or resume the milestone\'s other deliverables); ' +
      'waive_problem (blockerId, reason: go on; the bug stays open); ' +
      'drop (milestoneId? or next: true: move the deliverable to another milestone, or none); ' +
      'retry_deploy (environment?: rerun the current build\'s FAILED deploy, or one the release gate HELD); ' +
      'hotfix (shipped release: the next version in its scheme; pass its run to preview_run); ' +
      'rollback (USER-ONLY; environment? default production: dispatches the deliverable\'s rollback workflow to ' +
      'the previous release). ' +
      'CHECKLIST: waive (candidateId, environment, targetType, targetId, reason, evidenceType?, evidence?; ' +
      'feature_flag evidence holds only while the flag is served OFF there); revoke_waiver (waiverId); ' +
      'apply_checklist (milestoneId, templateId?, sync?: adds only missing steps; sync also aligns OPEN steps ' +
      'with the template, never removes any); ' +
      'add_checklist_item (milestoneId, title, phase, ownerId?, ownerName?, notes?, runbookUrl?, autoCheck?); ' +
      'assign_steps (milestoneId or releaseId, assigneeId, phase?, deliverable?: every OPEN step, or one ' +
      'phase\'s, to one member); ' +
      'set_item_state (itemId, state, note? (required for waived), candidateId?; failed = done but did not pass, ' +
      'which fails its phase gate and, with reject enforcement, rejects the candidate); ' +
      'update_checklist_item (itemId, add_checklist_item\'s fields but phase, position?, clearAutoCheck?; state ' +
      'goes through set_item_state, the project\'s process through save_template); ' +
      'delete_checklist_item (itemId; needs the delete permission a default plugin sign-in lacks: otherwise ' +
      'set_item_state n_a with a note); ' +
      'item_to_task (itemId: completing the task ticks the item). ' +
      'GATES AND SETTINGS: add_gate (projectId, environment, type, name?, params?, enforcement?); ' +
      'update_gate (gateId, name?, params?, enforcement?, enabled?); delete_gate (gateId); ' +
      'add_recommended_gates (projectId); list_gates (projectId, environment?; a checklist_phase gate with ' +
      'params.phase makes that phase\'s steps block promotion); ' +
      'list_templates (projectId; the project\'s isDefault one is its release process); ' +
      'save_template (projectId, name, items, templateId? to replace, isDefault?, orgWide?); ' +
      'get_settings / save_settings (projectId, completeTasksOn?, holdDeploys?, devDeploys?, autoReleaseDev?, ' +
      'deployWorkflow?, rollbackWorkflow?, clear*Workflow?; omitted fields are unchanged). ' +
      'REPORTS (idempotent: the same report again updates it; both take candidate?, commitSha?, url?, source?, ' +
      'externalId?, and deliverable + version to name the build, candidate? then a label within it): ' +
      'report_check (projectId, name, status: pending|running|success|failure|cancelled|skipped, environment?); ' +
      'report_deployment (projectId, environment, status: pending|waiting|in_progress|success|failure|cancelled, ' +
      'awaiting?, note?, deployedAt?). ' +
      'RELEASES: list_releases (projectId?, deliverable?, milestoneId?, limit?); ' +
      'live_now (projectId?: what each environment runs, per deliverable: "what\'s on staging?"); ' +
      'stale (projectId?: releases needing attention, with reasons); ' +
      'not_on_milestone (milestoneId: releases built from its commits but not on it, each with a reason; ' +
      'like the milestone read, it attaches a release that only this open milestone was built from); ' +
      'abandon_stale (releaseIds, projectId?: show the user stale\'s list and abandon only those they pick); ' +
      'create_release (version, deliverable?, milestoneId?, notes?; idempotent per version); ' +
      'get_release (the release page; perBuildTemplate is a template, not open work); ' +
      'update_release (status?: planned|in_progress|shipped|abandoned, milestoneId? ("" detaches), notes?); ' +
      'get_contents / derive_contents (tasks and epics shipped, from the newest candidate\'s commits; derive ' +
      'keeps manual edits. Paged: each section returns 50 with totals and page.hasMore; get_contents takes ' +
      'section?, limit?, offset?); ' +
      'add_content / remove_content (entityType, entityId; removed stays out on re-derive); ' +
      'release_changelog; task_shipping (taskId, projectId?: which deliverables shipped a task); ' +
      'task_deployments (taskId, projectId?: deployments CI reported for builds containing the task, ' +
      'latest per build and environment, newest first, max 200). ' +
      'apply_checklist, add_checklist_item and assign_steps take releaseId instead of milestoneId; add_gate, ' +
      'list_gates, get_settings, save_settings and save_template take deliverable for its own (save_settings: ' +
      'completeTasksOn "" or inherit*: true reverts to the project\'s).',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'create_candidate', 'update_candidate', 'release_wait', 'promote', 'sign_off', 'approve', 'cancel_approval',
            'release_to_dev',
            'list_dev_releases', 'preview_run', 'start', 'run_status', 'stop_run',
            'problems', 'report_problem', 'hold_all', 'waive_problem', 'drop', 'retry_deploy', 'hotfix', 'rollback',
            'waive', 'revoke_waiver',
            'apply_checklist', 'add_checklist_item', 'assign_steps', 'set_item_state', 'update_checklist_item',
            'delete_checklist_item', 'item_to_task',
            'add_gate', 'update_gate', 'delete_gate', 'add_recommended_gates', 'list_gates',
            'list_templates', 'save_template', 'get_settings', 'save_settings',
            'report_check', 'report_deployment',
            'list_releases', 'live_now', 'stale', 'not_on_milestone', 'abandon_stale',
            'create_release', 'get_release', 'update_release',
            'get_contents',
            'derive_contents',
            'add_content', 'remove_content', 'release_changelog', 'task_shipping', 'task_deployments',
          ],
          description: 'Action to perform',
        },
        projectId: {
          type: 'string',
          description: 'Project id (default .ezmodo/config.json)',
        },
        milestoneId: {
          type: 'string',
          description: 'Milestone id',
        },
        sync: {
          type: 'boolean',
          description: 'apply_checklist: also align OPEN steps with the template',
        },
        candidateId: { type: 'string', description: 'Release candidate id' },
        candidate: {
          type: 'string', description: 'report_*, release_wait: candidate id or version label',
        },
        environment: { type: 'string', description: 'Environment id, key or alias' },
        versionLabel: {
          type: 'string', description: 'e.g. "1.4.0-rc.2"',
        },
        kind: { type: 'string', enum: ['alpha', 'beta', 'rc', 'ga'], description: 'Inferred from the label when omitted' },
        commitSha: { type: 'string', description: 'Commit built from (optional)' },
        notes: { type: 'string' },
        note: {
          type: 'string',
          description: 'sign_off/approve note; set_item_state waived/n_a reason; ' +
            'report_deployment waiting: who acts and how',
        },
        status: { type: 'string', description: 'See the action' },
        rejectionReason: { type: 'string', description: 'Why it will not ship (reason also works)' },
        targetType: { type: 'string', enum: ['gate', 'checklist_item', 'epic'] },
        targetId: { type: 'string' },
        reason: {
          type: 'string', description: 'waive: why it goes out anyway (shown on the release and changelog); else why',
        },
        evidenceType: { type: 'string', enum: ['none', 'link', 'note', 'feature_flag'] },
        evidence: {
          type: 'object',
          description: 'link {url}, note {text}, feature_flag {flagKey} or {flagId}',
          properties: {
            url: { type: 'string' }, text: { type: 'string' }, flagKey: { type: 'string' }, flagId: { type: 'string' },
          },
        },
        waiverId: { type: 'string' },
        templateId: { type: 'string' },
        itemId: { type: 'string' },
        title: { type: 'string' },
        phase: { type: 'string', enum: ['planning', 'freeze', 'per-candidate', 'pre-prod', 'post-release'] },
        ownerId: { type: 'string' },
        ownerName: { type: 'string' },
        assigneeId: { type: 'string', description: 'Organization member' },
        runbookUrl: { type: 'string' },
        autoCheck: { type: 'object', description: 'Gate expression {type, params}; done while it passes' },
        clearAutoCheck: { type: 'boolean', description: 'Remove the auto-check' },
        position: { type: 'number', description: 'Sort position, lower first' },
        state: { type: 'string', enum: ['open', 'done', 'failed', 'waived', 'n_a'] },
        gateId: { type: 'string' },
        type: { type: 'string', description: 'Gate type (get_release_readiness listGateTypes)' },
        name: { type: 'string', description: 'Gate / template / check name' },
        params: { type: 'object', description: 'Gate params' },
        enforcement: {
          type: 'string',
          enum: ['required', 'advisory', 'reject'],
          description: 'required blocks; advisory warns; reject blocks and a definite failure rejects the ' +
            'candidate (gate types with canReject)',
        },
        enabled: { type: 'boolean' },
        completeTasksOn: {
          type: 'string',
          enum: ['last_environment', 'milestone_released', 'any_environment'],
          description: 'When a release completes the in-review tasks it ships',
        },
        holdDeploys: {
          type: 'boolean',
          description: 'true: a CI release-gate no-go holds the deploy (default false: warn only)',
        },
        inheritHoldDeploys: {
          type: 'boolean',
          description: 'Deliverable: use the project\'s',
        },
        devDeploys: {
          type: 'string',
          enum: ['on_merge', 'on_release'],
          description: 'on_merge (default): every merge deploys dev; on_release: only release_to_dev',
        },
        inheritDevDeploys: {
          type: 'boolean',
          description: 'Deliverable: use the project\'s',
        },
        autoReleaseDev: {
          type: 'boolean',
          description: 'Release an epic to dev once its work is in review and PRs merged (inert with on_merge)',
        },
        inheritAutoReleaseDev: {
          type: 'boolean',
          description: 'Deliverable: use the project\'s',
        },
        deployWorkflow: {
          type: 'object',
          description: 'Deliverable only, not inherited: the workflow deploying it to dev',
          properties: {
            provider: { type: 'string', enum: ['github', 'forgejo'] },
            repo: { type: 'string', description: 'owner/name' },
            workflow: { type: 'string', description: 'Workflow file name, e.g. api-deploy.yml' },
            ref: { type: 'string', description: 'Branch to dispatch on (default main)' },
          },
          required: ['provider', 'repo', 'workflow'],
        },
        clearDeployWorkflow: {
          type: 'boolean',
          description: 'Remove deployWorkflow',
        },
        rollbackWorkflow: {
          type: 'object',
          description: 'Deliverable only, not inherited: the workflow rollback dispatches (inputs environment, ' +
            'version, commit)',
          properties: {
            provider: { type: 'string', enum: ['github', 'forgejo'] },
            repo: { type: 'string', description: 'owner/name' },
            workflow: { type: 'string', description: 'Workflow file name, e.g. rollback.yml' },
            ref: { type: 'string', description: 'Branch to dispatch on (default main)' },
          },
          required: ['provider', 'repo', 'workflow'],
        },
        clearRollbackWorkflow: {
          type: 'boolean',
          description: 'Remove rollbackWorkflow',
        },
        blockerId: { type: 'string', description: 'A reported problem (from problems)' },
        holdAll: {
          type: 'boolean',
          description: 'report_problem: also hold the milestone\'s other deliverables. hold_all: default true',
        },
        next: { type: 'boolean', description: 'drop: to the next open milestone' },
        items: { type: 'array', items: { type: 'object' }, description: '[{key?, title, phase, ownerId?, notes?, runbookUrl?, autoCheck?}]' },
        isDefault: { type: 'boolean' },
        orgWide: { type: 'boolean' },
        description: { type: 'string' },
        url: { type: 'string' },
        awaiting: {
          type: 'string',
          enum: ['approval', 'npm', 'store'],
          description: 'report_deployment waiting: what holds it',
        },
        source: { type: 'string', description: 'Reporter: github, cli, manual…' },
        externalId: { type: 'string', description: 'Pipeline\'s id; repeats update one row' },
        summary: { type: 'string' },
        deliverable: {
          type: 'string',
          description: 'Deliverable key or id',
        },
        version: { type: 'string', description: 'e.g. "0.23.0"' },
        releaseId: { type: 'string', description: 'Release id' },
        releaseIds: {
          type: 'array', items: { type: 'string' }, description: 'From stale, max 100',
        },
        deployedAt: {
          type: 'string',
          description: 'RFC 3339, for a deploy recorded after the fact: not future, within 90 days; not with a ' +
            'write:releases-only key',
        },
        epicId: {
          type: 'string',
          description: 'The epic released or tried on dev',
        },
        runId: { type: 'string', description: 'Release run' },
        priority: {
          type: 'string',
          enum: ['low', 'medium', 'high', 'urgent'],
          description: 'Default high',
        },
        target: {
          type: 'string',
          enum: ['first_stop', 'staging', 'all'],
          description: 'How far to take each deliverable (default first_stop)',
        },
        freeze: { type: 'boolean', description: 'Freeze the milestone on start' },
        deliverables: {
          type: 'array',
          items: {
            oneOf: [
              { type: 'string' },
              {
                type: 'object',
                properties: { deliverable: { type: 'string' }, version: { type: 'string' } },
                required: ['deliverable'],
              },
            ],
          },
          description: 'Keys, or {deliverable, version}',
        },
        limit: {
          type: 'number',
          description: 'list_dev_releases: default 20, max 100; get_contents: per section, default 50, max 200',
        },
        offset: { type: 'number', description: 'Rows to skip' },
        section: {
          type: 'string',
          enum: ['tasks', 'epics', 'excluded'],
          description: 'Page only this section',
        },
        entityType: { type: 'string', enum: ['task', 'epic'], description: 'Content item type' },
        entityId: { type: 'string', description: 'Task or epic id' },
        taskId: { type: 'string', description: 'Task id' },
      },
      required: ['action'],
    },
  },
  {
    name: 'manage_deliverable',
    description: 'Deliverables: what a project ships on its own version line (api, web, desktop). A release ' +
      'is a deliverable at a version (manage_release). HARD RULE: a release axis only. Work is NEVER linked to ' +
      'a deliverable and it has no progress figure: work reaches one only through a release\'s contents. To ' +
      'say what work advances, link a feature. Every project has a ' +
      'default deliverable, and deliverable-specific UI stays hidden while it is the only one (multi: false). ' +
      'Name one by key or id. Actions: list; create; update; ' +
      'paths (folders whose commits belong to it, deriving a release\'s contents; the default with no paths ' +
      'is the whole repo); route (environments it is promoted through); delete (refused for the default and ' +
      'for one with releases); ' +
      'versions (last shipped, suggested next and hotfix versions, open releases holding one, and whether ' +
      '`check` is valid and newer); version_on_main (each version file on the connected repo\'s base ' +
      'branch); next_version (RESERVES the version a build should carry, held by its release until it ' +
      'ships, plus the next build label); ' +
      'bump (on a connected repo, one PR with a commit per deliverable, or its bump workflow dispatched; ' +
      'NEVER merges. A tags-versioned deliverable gets its tag pushed instead, on the base branch head or ' +
      '`commit`. With no connected repo, edit versioning.files or push the tag yourself and open the PR, ' +
      'then report_bump); report_bump (records your bump PR, "opened" until reported again as "merged", or ' +
      'a commit on main; shown on the release, and version_on_main answers from it without a repo).\n\n' +
      'VERSIONING (create, update; sent whole, it replaces the settings): {scheme: semver|date|number|' +
      'custom, pattern (date: YYYY.MM.DD, YYYY.MM.MICRO, YY.WW; custom: r{n}, {yyyy}-Q{q}.{n}), source: ' +
      'files|tags|ezmodo|unknown (where the version lives; unknown, the default = CI reports it), files: ' +
      '[{path, format, key, pattern}] (format guessed from the path: package_json, json, pubspec, cargo_toml, ' +
      'pyproject_toml, gradle, info_plist, csproj, version_file, go_const, or pattern, a line containing ' +
      '{version}; deliverables sharing a file bump together), tagPattern ("cli-v{version}"), buildLabel: ' +
      'build (+build.N) | rc (-rc.N, for npm) | store, repo: {provider, repo, branch}, bumpWorkflow: ' +
      '{provider, repo, workflow, ref}, bumpGroup (deliverables sharing it bump together, in one PR or ' +
      'workflow run, e.g. "cli" for cli, mcp-server and the plugin)}.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'list', 'create', 'update', 'paths', 'route', 'delete',
            'versions', 'version_on_main', 'next_version', 'bump', 'report_bump',
          ],
        },
        projectId: { type: 'string', description: 'Default: .ezmodo/config.json' },
        deliverable: { type: 'string', description: 'Key or id; every action but list and create' },
        key: { type: 'string', description: 'The name CI uses, e.g. "api"; ^[a-z0-9][a-z0-9._-]{0,62}$' },
        name: { type: 'string', description: 'Display name; required for create' },
        position: { type: 'number', description: 'update: sort position' },
        makeDefault: { type: 'boolean', description: 'update: make this the project\'s default deliverable' },
        route: {
          type: 'array',
          items: { type: 'string' },
          description: 'Environment ids or keys; [] = every environment',
        },
        paths: {
          type: 'array',
          items: { type: 'string' },
          description: 'Repo-relative folders whose commits belong to it',
        },
        mode: {
          type: 'string', enum: ['add', 'remove', 'replace'], description: 'paths: default replace',
        },
        versioning: {
          type: 'object',
          description: 'See VERSIONING above',
          properties: {
            scheme: { type: 'string', enum: ['semver', 'date', 'number', 'custom'] },
            pattern: { type: 'string' },
            source: { type: 'string', enum: ['files', 'tags', 'ezmodo', 'unknown'] },
            files: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  path: { type: 'string' },
                  format: { type: 'string' },
                  key: { type: 'string' },
                  pattern: { type: 'string' },
                },
                required: ['path'],
              },
            },
            tagPattern: { type: 'string' },
            buildLabel: { type: 'string', enum: ['build', 'rc', 'store'] },
            repo: {
              type: 'object',
              properties: { provider: { type: 'string' }, repo: { type: 'string' }, branch: { type: 'string' } },
            },
            bumpWorkflow: {
              type: 'object',
              properties: {
                provider: { type: 'string' },
                repo: { type: 'string' },
                workflow: { type: 'string' },
                ref: { type: 'string' },
              },
            },
            bumpGroup: { type: 'string' },
          },
        },
        check: {
          type: 'string', description: 'versions: a version to validate',
        },
        bump: {
          type: 'string', enum: ['patch', 'minor', 'major'], description: 'next_version: default patch',
        },
        releaseId: { type: 'string', description: 'next_version: answer for this open release' },
        milestoneId: { type: 'string', description: 'next_version: attach a release it starts to this milestone' },
        version: { type: 'string', description: 'bump: the version for deliverable' },
        items: {
          type: 'array',
          description: 'bump, several at once; commit = full SHA for a tags-versioned one\'s tag',
          items: {
            type: 'object',
            properties: { deliverable: { type: 'string' }, version: { type: 'string' }, commit: { type: 'string' } },
            required: ['deliverable', 'version'],
          },
        },
        release: { type: 'string', description: 'bump: the release, named in the PR title' },
        number: { type: 'number', description: 'report_bump: PR number' },
        url: { type: 'string', description: 'report_bump: PR URL' },
        branch: { type: 'string', description: 'report_bump' },
        repo: { type: 'string', description: 'report_bump: owner/name' },
        commitSha: { type: 'string', description: 'report_bump' },
        state: {
          type: 'string', enum: ['opened', 'merged'],
          description: 'report_bump: default opened with a PR, merged without',
        },
        source: { type: 'string', description: 'report_bump: e.g. agent (default) or cli' },
      },
      required: ['action'],
    },
  },
];

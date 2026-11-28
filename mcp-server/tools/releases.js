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
    description: 'Work a release through: create release candidates, promote them, tick the checklist, waive, ' +
      'sign off, configure gates, and report checks/deployments from any pipeline. Promote is REFUSED while a required ' +
      'or reject gate fails (the error lists each blocking gate and how to waive it); there is no force — fix it or ' +
      'waive it with a reason. Enforcement: required blocks promotion; advisory only warns; reject is like required, ' +
      'and a definite failure (never pending) rejects the candidate; only gate types with canReject (suite_pass_rate, ' +
      'external_check, deployed_to_previous, checklist_phase) accept it. A rejected candidate cannot be promoted. Actions: ' +
      'create_candidate (releaseId, or version + deliverable? — the release is started if new and the label ' +
      'defaults to the version — or milestoneId + versionLabel + deliverable?; kind?, commitSha?, notes?); ' +
      'update_candidate (candidateId, notes?, commitSha?, status: active|rejected|shipped, rejectionReason? — ' +
      'recorded with a rejection; setting active again clears the rejection; versionLabel? renames the build, which ' +
      'keeps its promotions and steps — refused if another build of the release has that label, or the build was ' +
      'rejected); ' +
      'promote (candidateId, environment, notes?); ' +
      'sign_off (candidateId, environment, note?); ' +
      'approve (candidateId, environment, note? — a PERSON approves this build for that environment, ' +
      'where EzModo is the approver (ezmodo\'s own Forgejo deploys, E-307): nothing ships on approval; ' +
      'the deploy workflow is started with the approval\'s id, and the release gate holds a deploy whose ' +
      'approval does not match its build. Approving a build cancels live approvals of the deliverable\'s ' +
      'older builds there; approving again returns the one that stands. Only ever on the user\'s explicit ' +
      'instruction: it is their sign-off, not yours. A CI key cannot approve); ' +
      'cancel_approval (candidateId, environment, reason? — withdraws the live approval; a deploy not yet ' +
      'past the gate is then held); ' +
      'release_to_dev (projectId?, deliverable?, epicId?, milestoneId?, commitSha? — deploy a deliverable to dev ' +
      'now: EzModo records it and starts the deliverable\'s deploy workflow for dev. If it can\'t start it ' +
      '(no deploy workflow, the host refused) the release waits and the next merge deploys it; the answer says ' +
      'which. For a deliverable whose devDeploys is on_release this is how dev gets deployed. Refused (409) when ' +
      'the deliverable\'s effective devDeploys is on_merge: every merge already deploys dev); ' +
      'list_dev_releases (projectId?, deliverable?, epicId?, milestoneId?, limit?, offset? — releases to dev, newest ' +
      'first, each with runStatus, runUrl and state: waiting (no workflow started yet) | started (no run matched) | ' +
      'running | deployed | failed | cancelled; milestoneId includes its epics\' releases; hasMore pages them. Use it to ' +
      'answer "is my epic on dev yet?"); ' +
      'RELEASE RUNS (E-331) — "release 1.6.0", "try this epic on dev": ' +
      'preview_run (milestoneId, or epicId + projectId?; target?: first_stop (default)|staging|all; deliverables?: ' +
      '["api", {deliverable: "web", version: "1.6.0"}] — omitted, the ones changed since their last release or already ' +
      'planned (an epic: the ones its work touched); freeze? — the dry run: per deliverable its last release, changes, ' +
      'suggested version, versionOnMain and bump (none|pr), the ordered plan, and checks (severity ok|info|warn|error; ' +
      'canStart is false while any is an error: no deploy workflow on a deliverable nothing bumps (one that needs a ' +
      'bump only warns: its own CI deploys it when the bump merges), a version that already reached production, nothing ' +
      'picked, a run already going). Show the user the plan and checks before start); ' +
      'start (same arguments — starts it: a milestone run attaches a release at each version to the milestone, starts ' +
      'the deploy of deliverables main already has at that version, and bumps the rest one at a time (one bump per commit); ' +
      'an epic run releases each deliverable to dev as main is, no version. Gates and approvals still apply at every ' +
      'stop: a run never promotes or approves anything. One running run per milestone (409). Only on the user\'s ' +
      'explicit instruction); ' +
      'run_status (runId, or milestoneId / epicId for its current run — each deliverable\'s state: queued|waiting|' +
      'running|blocked|done|cancelled|skipped, currentStep: bump|build|deploy|approval|done, waitingOn: merge|manual_bump|' +
      'previous_bump|ci|approval|gate|checklist|suite|external, detail in words, link, plus a one-line summary. Use it ' +
      'to answer "how is the release going?"); ' +
      'stop_run (runId, reason? — cancels every step that hasn\'t started; merged bumps and running deploys aren\'t ' +
      'undone, and notes say what to close by hand). ' +
      'BLOCKED RELEASES (E-331 #3805) — a release is named by releaseId, or deliverable + version: ' +
      'problems (the release\'s reported problems with state open|fix_in_review|closed|waived|after_release and the ' +
      'stop each holds, heldBy: other deliverables\' problems that hold everything, blocked, and once shipped ' +
      'afterRelease: {hotfix, rollback}); ' +
      'report_problem (title, description?, environment? — the stop it was found on, default the furthest the build ' +
      'reached; candidateId?, priority? (default high), holdAll? — files a release-blocking bug linked to the ' +
      'release and holds the stops after that one until the bug is fixed or the problem waived. Before Production ' +
      'the fix is the next build of the SAME version (+build.N), which starts from the first stop again; a bug in ' +
      'review holds only the build it was found on. On a shipped release it holds nothing: offer hotfix or ' +
      'rollback); ' +
      'hold_all (blockerId, holdAll? default true — pause every other deliverable of the milestone until it is ' +
      'fixed; false resumes them); ' +
      'waive_problem (blockerId, reason — go on despite it; the bug stays open); ' +
      'drop (milestoneId? or next: true — take the deliverable out of its milestone, to that milestone, the next ' +
      'open one, or none; a running run stops waiting for it. A milestone completes when every deliverable shipped ' +
      'or was dropped); ' +
      'retry_deploy (environment? — start the deploy workflow again for the current build\'s FAILED deploy); ' +
      'hotfix (the Release wizard\'s request for a shipped release: this deliverable at the next version in its ' +
      'scheme — pass its run to preview_run); ' +
      'rollback (environment? default production — dispatches the deliverable\'s rollback workflow to the release ' +
      'before this one; only when it has one, and only on the user\'s explicit instruction). ' +
      'waive (candidateId, environment, targetType: gate|checklist_item|epic, targetId, reason, ' +
      'evidenceType?: none|link|note|feature_flag, evidence?: {url}|{text}|{flagKey}) — feature_flag evidence is ' +
      'verified: the flag must be served OFF in that environment, or the waiver does not hold; ' +
      'revoke_waiver (waiverId); ' +
      'apply_checklist (milestoneId, templateId? — default: the deliverable\'s default, else the project\'s, else the ' +
      'built-in one; adds only missing steps. A new release already starts with it. sync: true also brings OPEN steps ' +
      'in line with the template (title, notes, order), leaves done/failed/waived/N/A steps as recorded, and lists ' +
      'steps the template lacks in notInTemplate without removing them); ' +
      'add_checklist_item (milestoneId, title, phase, ownerId?, ownerName?, notes?, runbookUrl?, autoCheck?); ' +
      'assign_steps (milestoneId or releaseId, assigneeId, phase?, deliverable? — gives every OPEN step of the ' +
      'release, or of one phase, to one organization member, with one notification; steps already done, failed, ' +
      'waived or N/A, and closed builds\' copies, keep their owner. Returns assigned, skipped and the checklist); ' +
      'set_item_state (itemId, state: open|done|failed|waived|n_a, note? — required for waived, candidateId? — ' +
      'failed means the step was done and did not pass: it fails its phase gate, and when that phase is set to ' +
      'reject it rejects the candidate (a per-candidate step\'s own, else candidateId, else every active candidate ' +
      'of the milestone)); ' +
      'update_checklist_item (itemId, title?, notes?, ownerId?, ownerName?, runbookUrl?, position?, autoCheck?, ' +
      'clearAutoCheck? — edits one milestone\'s step; its state goes through set_item_state. The project\'s ' +
      'process lives in its template, so change that with save_template); ' +
      'delete_checklist_item (itemId — removes a step from the milestone; a per-candidate step takes its ' +
      'candidates\' copies with it. Needs the delete permission, which a default plugin sign-in lacks; to retire a ' +
      'step without it, set_item_state n_a with a note, or apply_checklist sync for template changes); ' +
      'item_to_task (itemId — turns a checklist item into a task; completing the task ticks it); ' +
      'add_gate (projectId, environment, type, name?, params?, enforcement?: required|advisory|reject); ' +
      'update_gate (gateId, name?, params?, enforcement?, enabled?); delete_gate (gateId); ' +
      'add_recommended_gates (projectId — adds the recommended checks each environment after the first is ' +
      'missing; existing gates are left alone); ' +
      'list_gates (projectId, environment? — every automatic check, with ids for update_gate/delete_gate; a ' +
      'checklist_phase gate with params.phase is what makes that phase of steps block promotion); ' +
      'list_templates (projectId — step templates: built-in, organization and project; the project\'s isDefault ' +
      'one is its release process); ' +
      'get_settings / save_settings (projectId, completeTasksOn?: last_environment|milestone_released|' +
      'any_environment — when a release completes the in-review tasks it ships; holdDeploys?: whether a no-go ' +
      'from the CI release gate (POST /api/v1/releases/gate) holds the deploy, off by default so CI only warns; ' +
      'devDeploys?: on_merge (default: every merge deploys dev)|on_release (dev only on a release to dev from EzModo); ' +
      'autoReleaseDev?: EzModo releases an epic to dev once its work is in review and its PRs are merged, off by default ' +
      '(inert while devDeploys is on_merge); ' +
      'deployWorkflow?: {provider: github|forgejo, repo: owner/name, workflow: file name e.g. api-deploy.yml, ref?: ' +
      'branch, default main} — the CI workflow that deploys this deliverable to dev, deliverable only and never ' +
      'inherited, clearDeployWorkflow: true removes it; ' +
      'rollbackWorkflow?: same shape — the workflow rollback dispatches (inputs environment, version, commit), ' +
      'deliverable only, clearRollbackWorkflow: true removes it; ' +
      'a field left out is unchanged); ' +
      'save_template (projectId, name, items[], templateId? to replace, isDefault?, orgWide?); ' +
      'report_check (projectId, name, status: pending|running|success|failure|cancelled|skipped, ' +
      'candidate? (id or version label), commitSha?, environment?, url?, source?, externalId?); ' +
      'report_deployment (projectId, environment, status: pending|waiting|in_progress|success|failure|cancelled, ' +
      'candidate?, commitSha?, url?, source?, externalId?, awaiting?: approval|npm|store and note? with status waiting ' +
      '— what holds a deploy that left CI but is not out, and who acts; deployedAt? (RFC 3339) for a person ' +
      'recording a deploy after the fact, not in the future nor over 90 days ago; a write:releases-only key ' +
      'may not send it). ' +
      'Reports are idempotent: sending the same one again ' +
      'updates it. Both reports also take deliverable + version to name the build (with candidate? as a label ' +
      'within that release). ' +
      'RELEASES (E-280) — a release is a deliverable (see manage_deliverable) at a version; projectId defaults to ' +
      '.ezmodo/config.json, and deliverable omitted means the project\'s default one. A release is named by ' +
      'releaseId or by deliverable + version: ' +
      'list_releases (projectId?, deliverable?, milestoneId?, limit? — each with its candidates and the furthest ' +
      'environment it reached); ' +
      'live_now (projectId? — what each environment runs now, per deliverable: one cell per environment with ' +
      'state deployed|none (on the route, never deployed)|off_route, the build (version, versionLabel e.g. ' +
      '1.5.0+build.3, candidateStatus, commitSha, url, deployedAt) and ahead (newer than the next environment). ' +
      'Answers "what\'s on staging?". Dev deploys without a version bump are not reported, so dev can run ' +
      'newer code); ' +
      'stale (projectId? — Needs attention: planned or in-progress releases that are superseded by a higher ' +
      'version in production, whose milestone shipped without them, or idle 30+ days with no milestone, each with ' +
      'its reason and counts per reason); ' +
      'abandon_stale (releaseIds[], projectId? — abandons each named planned or in-progress release, as ' +
      'update_release status:abandoned would one at a time, and returns {abandoned, skipped[{releaseId, reason}]}; ' +
      'at most 100. Show the user stale\'s list and abandon only the ones they pick; builds and history stay); ' +
      'create_release (version, deliverable?, milestoneId?, notes? — returns the existing release at that version ' +
      'if there is one); ' +
      'get_release (the release page: route environments, candidates, checklist, contents, effective gates; the ' +
      'per-candidate template is split out as perBuildTemplate and is not open work); ' +
      'update_release (status?: planned|in_progress|shipped|abandoned, milestoneId? ("" detaches), notes?); ' +
      'get_contents / derive_contents (the tasks and epics this release ships, derived from the newest candidate\'s ' +
      'commits; derive keeps manual edits. Paged: each section — tasks, epics, excluded — returns its first 50, ' +
      'with totals (the true counts) and page.hasMore; get_contents takes section? + limit? (max 200) + offset? to ' +
      'read further); add_content / remove_content (entityType: task|epic, entityId — a ' +
      'removed item stays out on re-derive); release_changelog (markdown); ' +
      'task_shipping (taskId, projectId? — which deliverables have shipped the task: "API shipped, Web pending"). ' +
      'apply_checklist, add_checklist_item and assign_steps also take releaseId instead of milestoneId; ' +
      'add_gate, list_gates, ' +
      'get_settings, save_settings and save_template take deliverable for that deliverable\'s own gates, settings ' +
      'and templates (save_settings with deliverable: completeTasksOn "", inheritHoldDeploys, inheritDevDeploys or ' +
      'inheritAutoReleaseDev: true go back to the project\'s).',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'create_candidate', 'update_candidate', 'promote', 'sign_off', 'approve', 'cancel_approval', 'release_to_dev',
            'list_dev_releases', 'preview_run', 'start', 'run_status', 'stop_run',
            'problems', 'report_problem', 'hold_all', 'waive_problem', 'drop', 'retry_deploy', 'hotfix', 'rollback',
            'waive', 'revoke_waiver',
            'apply_checklist', 'add_checklist_item', 'assign_steps', 'set_item_state', 'update_checklist_item',
            'delete_checklist_item', 'item_to_task',
            'add_gate', 'update_gate', 'delete_gate', 'add_recommended_gates', 'list_gates',
            'list_templates', 'save_template', 'get_settings', 'save_settings',
            'report_check', 'report_deployment',
            'list_releases', 'live_now', 'stale', 'abandon_stale', 'create_release', 'get_release', 'update_release',
            'get_contents',
            'derive_contents',
            'add_content', 'remove_content', 'release_changelog', 'task_shipping',
          ],
          description: 'Action to perform',
        },
        projectId: {
          type: 'string',
          description: 'Project id (add_gate, add_recommended_gates, list_gates, list_templates, save_template, ' +
            'get_settings, save_settings, report_*)',
        },
        milestoneId: {
          type: 'string',
          description: 'Milestone id (create_candidate, apply_checklist, add_checklist_item, assign_steps)',
        },
        sync: {
          type: 'boolean',
          description: 'apply_checklist: also update OPEN steps to match the template; never removes a step',
        },
        candidateId: { type: 'string', description: 'Release candidate id' },
        candidate: { type: 'string', description: 'Candidate id OR version label (report_check, report_deployment)' },
        environment: { type: 'string', description: 'Environment id, key or alias' },
        versionLabel: {
          type: 'string', description: 'e.g. "1.4.0-rc.2" (create_candidate; update_candidate renames the build)',
        },
        kind: { type: 'string', enum: ['alpha', 'beta', 'rc', 'ga'], description: 'Inferred from the label when omitted' },
        commitSha: { type: 'string', description: 'Commit the candidate was built from. Optional: projects with no git still ship.' },
        notes: { type: 'string' },
        note: {
          type: 'string',
          description: 'sign_off and approve note; the reason when set_item_state waives or marks n_a; report_deployment with status waiting: who acts and how, in one sentence',
        },
        status: { type: 'string', description: 'update_candidate / report_check / report_deployment status' },
        rejectionReason: { type: 'string', description: 'update_candidate with status rejected: why it will not ship (reason also works)' },
        targetType: { type: 'string', enum: ['gate', 'checklist_item', 'epic'] },
        targetId: { type: 'string' },
        reason: { type: 'string', description: 'Why this is going out anyway (waive). Shown on the release record and changelog. cancel_approval: why it was withdrawn. stop_run: why the run was stopped.' },
        evidenceType: { type: 'string', enum: ['none', 'link', 'note', 'feature_flag'] },
        evidence: {
          type: 'object',
          description: '{url} for link, {text} for note, {flagKey} (or {flagId}) for feature_flag',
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
        assigneeId: { type: 'string', description: 'assign_steps: the organization member to give the steps to' },
        runbookUrl: { type: 'string' },
        autoCheck: { type: 'object', description: 'A gate expression {type, params}: the item counts as done while it passes' },
        clearAutoCheck: { type: 'boolean', description: 'update_checklist_item: remove the step\'s auto-check' },
        position: { type: 'number', description: 'update_checklist_item: sort position on the milestone\'s checklist (lower comes first)' },
        state: { type: 'string', enum: ['open', 'done', 'failed', 'waived', 'n_a'] },
        gateId: { type: 'string' },
        type: { type: 'string', description: 'Gate type (add_gate); see get_release_readiness listGateTypes' },
        name: { type: 'string', description: 'Gate / template / check name' },
        params: { type: 'object', description: 'Gate params' },
        enforcement: {
          type: 'string',
          enum: ['required', 'advisory', 'reject'],
          description: 'required blocks; advisory warns; reject: like required, and a definite failure rejects the candidate (only gate types with canReject)',
        },
        enabled: { type: 'boolean' },
        completeTasksOn: {
          type: 'string',
          enum: ['last_environment', 'milestone_released', 'any_environment'],
          description: 'save_settings: when a release completes the in-review tasks it ships',
        },
        holdDeploys: {
          type: 'boolean',
          description: 'save_settings: true = a no-go from the CI release gate holds the deploy; false = CI reports it and deploys anyway (the default)',
        },
        inheritHoldDeploys: {
          type: 'boolean',
          description: 'save_settings with deliverable: drop its own holdDeploys and use the project\'s',
        },
        devDeploys: {
          type: 'string',
          enum: ['on_merge', 'on_release'],
          description: 'save_settings: when dev deploys. on_merge = every merge (the default); on_release = only on a release to dev from EzModo',
        },
        inheritDevDeploys: {
          type: 'boolean',
          description: 'save_settings with deliverable: drop its own devDeploys and use the project\'s',
        },
        autoReleaseDev: {
          type: 'boolean',
          description: 'save_settings: true = EzModo releases an epic to dev once its work is in review and its PRs are merged; off by default',
        },
        inheritAutoReleaseDev: {
          type: 'boolean',
          description: 'save_settings with deliverable: drop its own autoReleaseDev and use the project\'s',
        },
        deployWorkflow: {
          type: 'object',
          description: 'save_settings with deliverable: the CI workflow that deploys it to dev. Not inherited',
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
          description: 'save_settings with deliverable: remove its deploy workflow',
        },
        rollbackWorkflow: {
          type: 'object',
          description: 'save_settings with deliverable: the CI workflow rollback dispatches (inputs environment, ' +
            'version, commit). Not inherited',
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
          description: 'save_settings with deliverable: remove its rollback workflow',
        },
        blockerId: { type: 'string', description: 'hold_all / waive_problem: the reported problem (from problems)' },
        holdAll: {
          type: 'boolean',
          description: 'report_problem: also hold every deliverable of the milestone. hold_all: on (default) or off',
        },
        next: { type: 'boolean', description: 'drop: move it to the project\'s next open milestone' },
        items: { type: 'array', items: { type: 'object' }, description: 'save_template items: [{key?, title, phase, ownerId?, notes?, runbookUrl?, autoCheck?}]' },
        isDefault: { type: 'boolean' },
        orgWide: { type: 'boolean' },
        description: { type: 'string' },
        url: { type: 'string' },
        awaiting: {
          type: 'string',
          enum: ['approval', 'npm', 'store'],
          description: 'report_deployment with status waiting: what holds the deploy (an approval, a staged npm release, a store review)',
        },
        source: { type: 'string', description: 'Who is reporting: github, gitlab, jenkins, cli, manual… (report_*)' },
        externalId: { type: 'string', description: 'The pipeline\'s own id for this check/deployment; makes repeat reports update one row' },
        summary: { type: 'string' },
        deliverable: {
          type: 'string',
          description: 'Deliverable key or id (E-280). Omitted = the project\'s default deliverable',
        },
        version: { type: 'string', description: 'Release version, e.g. "0.23.0": with deliverable, names a release' },
        releaseId: { type: 'string', description: 'Release id (a deliverable at a version)' },
        releaseIds: {
          type: 'array', items: { type: 'string' }, description: 'abandon_stale: the releases to abandon (from stale)',
        },
        deployedAt: {
          type: 'string',
          description: 'report_deployment: when it was deployed (RFC 3339), if not now; for a person recording a ' +
            'deploy after the fact',
        },
        epicId: {
          type: 'string',
          description: 'release_to_dev: the epic the release is for (optional). preview_run / start / run_status: the epic to try on Development',
        },
        runId: { type: 'string', description: 'run_status / stop_run: the release run' },
        priority: {
          type: 'string',
          enum: ['low', 'medium', 'high', 'urgent'],
          description: 'report_problem: the bug\'s priority (default high)',
        },
        target: {
          type: 'string',
          enum: ['first_stop', 'staging', 'all'],
          description: 'preview_run / start: how far to take each deliverable now (default first_stop)',
        },
        freeze: { type: 'boolean', description: 'preview_run / start: freeze the milestone when the run starts' },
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
          description: 'preview_run / start: deliverable keys, or {deliverable, version} to pick a version',
        },
        limit: { type: 'number', description: 'list_releases: how many. list_dev_releases: how many (default 20, max 100). get_contents: page size per section (default 50, max 200)' },
        offset: { type: 'number', description: 'list_dev_releases: rows to skip. get_contents: rows to skip in the section' },
        section: {
          type: 'string',
          enum: ['tasks', 'epics', 'excluded'],
          description: 'get_contents: page only this section (omitted = the first page of each)',
        },
        entityType: { type: 'string', enum: ['task', 'epic'], description: 'add_content / remove_content' },
        entityId: { type: 'string', description: 'add_content / remove_content: the task or epic id' },
        taskId: { type: 'string', description: 'task_shipping: the task' },
      },
      required: ['action'],
    },
  },
  {
    name: 'manage_deliverable',
    description: 'Deliverables (E-280): what a project ships on its own version line — api, web, desktop. A ' +
      'release is a deliverable at a version (manage_release create_release / list_releases). HARD RULE: ' +
      'deliverables are a release axis only. Work is NEVER linked to a deliverable and a deliverable has no ' +
      'progress figure; work reaches a deliverable only through a release\'s contents. To say what a task or epic ' +
      'advances, link a feature instead. Every project has one default deliverable (created automatically), and ' +
      'everything deliverable-specific stays hidden while it is the only one (multi: false). ' +
      'projectId defaults to .ezmodo/config.json. A deliverable is named by key or id. Actions: ' +
      'list (→ {deliverables, multi}); ' +
      'create (name, key? — the name CI uses, ^[a-z0-9][a-z0-9._-]{0,62}$, route?, paths?); ' +
      'update (deliverable, name?, key?, position?, makeDefault?, route?, paths?); ' +
      'paths (deliverable, paths: repo-relative folders whose commits belong to it, mode?: add|remove|replace ' +
      '(default replace)) — used to derive a release\'s contents; the default deliverable with no paths is the ' +
      'whole repo; ' +
      'route (deliverable, route: environment ids or keys it is promoted through; [] = every environment); ' +
      'delete (deliverable — refused for the default and for any deliverable with releases). ' +
      'VERSIONING (E-331): create and update take versioning — {scheme: semver|date|number|custom, pattern? ' +
      '(date: YYYY.MM.DD, YYYY.MM.MICRO, YY.WW; custom: r{n}, {yyyy}-Q{q}.{n}), source: files|tags|ezmodo|unknown ' +
      '(where the version lives; unknown = CI reports it, the default), files?: [{path, format?, key?, pattern?}] ' +
      '(format guessed from the path: package_json, json, pubspec, cargo_toml, pyproject_toml, gradle, info_plist, ' +
      'csproj, version_file, go_const, or pattern with a line containing {version}; deliverables listing the same ' +
      'file bump together), tagPattern? ("cli-v{version}"), buildLabel: build (+build.N) | rc (-rc.N, for npm) | ' +
      'store (a store build number), repo?: {provider, repo, branch?}, bumpWorkflow?: {provider, repo, workflow, ' +
      'ref?}, bumpGroup? (a name: deliverables with the same one are bumped together, in one PR or one run of a ' +
      'member\'s bump workflow, e.g. "cli" for cli, mcp-server and the plugin)} — sent whole, it replaces the ' +
      'settings. ' +
      'versions (deliverable, check? — last shipped, suggested next versions and hotfix in its scheme, open ' +
      'releases holding a version, and whether check is valid and newer); ' +
      'version_on_main (deliverable — what each version file holds on the connected repo\'s base branch); ' +
      'next_version (deliverable, bump?: patch|minor|major, releaseId?, milestoneId? — RESERVES: the version a ' +
      'build should carry when EzModo assigns it, held by its release until it ships, plus the next build label); ' +
      'bump (items: [{deliverable, version, commit?}] or deliverable + version, release? — on a connected repo ' +
      'EzModo opens one PR with one commit per deliverable, or dispatches the deliverable\'s bump workflow; it ' +
      'never merges. A deliverable versioned by tags has its tag (tagPattern) pushed instead, on the base ' +
      'branch\'s head or on commit (a full SHA): no PR, no merge. Without a connected repo, edit the files ' +
      'yourself from versioning.files (or push the tag) and open the PR, then report_bump); ' +
      'report_bump (deliverable, version, number?, url?, branch?, repo?, commitSha?, state?: opened|merged, ' +
      'source? — records a bump you made: the PR you opened (opened until you report it again with state merged), ' +
      'or a commit straight on main (merged). The release page and the release run show it, and with no ' +
      'connected repo version_on_main answers from the last merged one).',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'list', 'create', 'update', 'paths', 'route', 'delete',
            'versions', 'version_on_main', 'next_version', 'bump', 'report_bump',
          ],
          description: 'Action to perform',
        },
        projectId: { type: 'string', description: 'Project id (default: .ezmodo/config.json)' },
        deliverable: { type: 'string', description: 'Deliverable key or id (update, paths, route, delete)' },
        key: { type: 'string', description: 'The name CI uses, e.g. "api" (create, update)' },
        name: { type: 'string', description: 'Display name, e.g. "API" (create, update)' },
        position: { type: 'number', description: 'update: sort position' },
        makeDefault: { type: 'boolean', description: 'update: make this the project\'s default deliverable' },
        route: {
          type: 'array',
          items: { type: 'string' },
          description: 'Environment ids or keys it is promoted through; [] = every environment (create, update, route)',
        },
        paths: {
          type: 'array',
          items: { type: 'string' },
          description: 'Repo-relative folders whose commits belong to it (create, update, paths)',
        },
        mode: {
          type: 'string', enum: ['add', 'remove', 'replace'], description: 'paths: how to apply them (default replace)',
        },
        versioning: {
          type: 'object',
          description: 'create, update: the versioning settings, whole (see the description)',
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
            bumpGroup: { type: 'string', description: 'Deliverables with the same bumpGroup are bumped together' },
          },
        },
        check: {
          type: 'string', description: 'versions: a version to check against the scheme and the last shipped',
        },
        bump: {
          type: 'string', enum: ['patch', 'minor', 'major'], description: 'next_version: semver bump (default patch)',
        },
        releaseId: { type: 'string', description: 'next_version: answer for this open release' },
        milestoneId: { type: 'string', description: 'next_version: attach a release it starts to this milestone' },
        version: { type: 'string', description: 'bump: the version for deliverable' },
        items: {
          type: 'array',
          description: 'bump: [{deliverable, version, commit?}] — commit: the full SHA a tags-versioned deliverable\'s tag goes on',
          items: {
            type: 'object',
            properties: { deliverable: { type: 'string' }, version: { type: 'string' }, commit: { type: 'string' } },
            required: ['deliverable', 'version'],
          },
        },
        release: { type: 'string', description: 'bump: the release this is for, named in the PR title' },
        number: { type: 'number', description: 'report_bump: the bump PR\'s number' },
        url: { type: 'string', description: 'report_bump: the bump PR\'s address' },
        branch: { type: 'string', description: 'report_bump: the bump branch, e.g. release/api-v1.6.0' },
        repo: { type: 'string', description: 'report_bump: owner/name' },
        commitSha: { type: 'string', description: 'report_bump: the bump commit' },
        state: {
          type: 'string', enum: ['opened', 'merged'],
          description: 'report_bump: default opened with a PR, merged without one',
        },
        source: { type: 'string', description: 'report_bump: who made it, e.g. agent or cli (default agent)' },
      },
      required: ['action'],
    },
  },
];

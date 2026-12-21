/**
 * Release Readiness handlers (E-262). Thin: every action is one API call, and
 * the API does the validation and says why when it refuses.
 */

import { callEzmodoAPI } from '../lib/http-client.js';
import { projectIdFor } from './deliverables.js';

/** Keep only the keys that were given, so the API sees omitted as omitted. */
function pick(args, keys) {
  const out = {};
  for (const k of keys) {
    if (args[k] !== undefined && args[k] !== null) out[k] = args[k];
  }
  return out;
}

function need(args, keys, action) {
  const missing = keys.filter((k) => args[k] === undefined || args[k] === null || args[k] === '');
  if (missing.length) {
    throw new Error(`${action} needs ${missing.join(', ')}.`);
  }
}

/**
 * Whether save_settings was given any setting to change. The inherit and clear
 * flags only mean something on a deliverable, so they count only with one.
 */
function sendsASetting(args) {
  const isBool = (v) => typeof v === 'boolean';
  const forDeliverable = !!args.deliverable;
  const mode = forDeliverable ? args.completeTasksOn != null : !!args.completeTasksOn;
  const resets = forDeliverable && ['inheritHoldDeploys', 'inheritDevDeploys', 'inheritAutoReleaseDev',
    'clearDeployWorkflow', 'clearRollbackWorkflow'].some((k) => args[k] === true);
  const isObject = (v) => v != null && typeof v === 'object';
  return mode || resets || isBool(args.holdDeploys) || isBool(args.autoReleaseDev) || !!args.devDeploys ||
    isObject(args.deployWorkflow) || isObject(args.rollbackWorkflow);
}

/**
 * The candidate a deliverable + version names (E-280): that release's newest
 * candidate that was not rejected, or the one labelled `candidate` within it.
 * deliverable may be omitted: the API then uses the project's default one.
 */
async function lookupCandidate(args, action) {
  return callEzmodoAPI('mcpLookupReleaseCandidate', {
    projectId: await projectIdFor(args, action),
    version: args.version,
    ...pick(args, ['deliverable', 'candidate']),
  });
}

const TEMPLATE_NOTE = 'Copied onto every new build of this release. Not work: nothing finishes these rows. ' +
  'Each build\'s own copies (candidateId set) carry the state; a new build after a rejection starts them over.';

/**
 * Move the per-candidate template rows (`template: true`, #3218) out of a
 * response's checklist into perBuildTemplate, without their state. Left in,
 * they read as open steps next to the build's done copies, and agents
 * reported them as unfinished work.
 */
export function splitTemplateRows(resp) {
  if (!resp || !Array.isArray(resp.checklist)) return resp;
  const template = resp.checklist.filter((it) => it?.template);
  if (!template.length) return resp;
  return {
    ...resp,
    checklist: resp.checklist.filter((it) => !it?.template),
    perBuildTemplate: {
      note: TEMPLATE_NOTE,
      steps: template.map((it) => pick(it, ['id', 'key', 'title', 'phase', 'position', 'ownerId', 'ownerName',
        'notes', 'runbookUrl', 'autoCheck'])),
    },
  };
}

/** A release's id: releaseId, else the release at deliverable + version. */
async function releaseIdFor(args, action) {
  if (args.releaseId) return args.releaseId;
  if (!args.version) throw new Error(`${action} needs releaseId, or version (+ deliverable).`);
  const found = await callEzmodoAPI('mcpLookupRelease', {
    projectId: await projectIdFor(args, action), version: args.version, ...pick(args, ['deliverable']),
  });
  const id = found?.release?.id;
  if (!id) throw new Error(`No release ${args.deliverable ? `${args.deliverable} ` : ''}${args.version}.`);
  return id;
}

export async function getReleaseReadiness(args = {}) {
  if (args.listGateTypes) {
    return callEzmodoAPI('mcpReleaseGateTypes', {});
  }
  let candidateId = args.candidateId;
  if (!candidateId && args.version) {
    // deliverable + version (E-280): resolve the candidate the same way
    // `ezmodo release check --deliverable --version` does.
    candidateId = (await lookupCandidate(args, 'get_release_readiness'))?.id;
    if (!candidateId) {
      throw new Error(`No candidate found for ${args.deliverable ? `${args.deliverable} ` : ''}${args.version}.`);
    }
  }
  if (candidateId) {
    const params = { id: candidateId };
    if (args.environment) params.environment = args.environment;
    return callEzmodoAPI('mcpReleaseReadiness', params);
  }
  if (args.releaseId) {
    return splitTemplateRows(await callEzmodoAPI('mcpGetRelease', { id: args.releaseId }));
  }
  if (args.milestoneId && args.view === 'status') {
    // Where every deliverable's build is, what it waits on and who (#3295).
    return callEzmodoAPI('mcpMilestoneReleaseStatus', { milestoneId: args.milestoneId });
  }
  if (args.milestoneId) {
    return splitTemplateRows(
      await callEzmodoAPI('mcpMilestoneRelease', { milestoneId: args.milestoneId, ...pick(args, ['deliverable']) }));
  }
  throw new Error('Give candidateId (+ environment), or deliverable + version (+ environment), or releaseId, ' +
    'or milestoneId, or listGateTypes: true.');
}

/**
 * The body of a release run's preview or start (E-331 #3804). deliverables
 * takes keys ("api") or {deliverable, version} objects; omitted, the API
 * picks the default selection.
 */
async function runBody(args, action) {
  if (!args.milestoneId && !args.epicId) {
    throw new Error(`${action} needs milestoneId (release a milestone) or epicId (try an epic on Development).`);
  }
  const body = pick(args, ['milestoneId', 'epicId', 'target', 'freeze']);
  if (args.epicId) body.projectId = await projectIdFor(args, action);
  else if (args.projectId) body.projectId = args.projectId;
  if (Array.isArray(args.deliverables)) {
    body.deliverables = args.deliverables.map((d) => (typeof d === 'string' ? { deliverable: d } : d));
  }
  return body;
}

export async function manageRelease(args = {}) {
  const { action } = args;
  switch (action) {
  case 'create_candidate': {
    const fields = pick(args, ['versionLabel', 'kind', 'commitSha', 'notes']);
    if (args.milestoneId) {
      need(args, ['versionLabel'], action);
      return callEzmodoAPI('mcpCreateReleaseCandidate', {
        milestoneId: args.milestoneId, ...fields, ...pick(args, ['deliverable']),
      });
    }
    // A release is a deliverable at a version (E-280): name it by id, or by
    // deliverable + version (started if new). The label defaults to the version.
    let releaseId = args.releaseId;
    if (!releaseId) {
      if (!args.version) {
        throw new Error('create_candidate needs releaseId, or version (+ deliverable), or milestoneId + versionLabel.');
      }
      const rel = await callEzmodoAPI('mcpCreateRelease', {
        projectId: await projectIdFor(args, action), version: args.version, ...pick(args, ['deliverable']),
      });
      releaseId = rel?.id;
    }
    return callEzmodoAPI('mcpCreateReleaseCandidateForRelease', { id: releaseId, ...fields });
  }
  case 'update_candidate': {
    need(args, ['candidateId'], action);
    // versionLabel renames the build (#3292); the API refuses a label another
    // build of the release has, and renaming a rejected build.
    const body = {
      id: args.candidateId, ...pick(args, ['notes', 'commitSha', 'status', 'rejectionReason', 'versionLabel']),
    };
    // Agents reach for `reason` (it is waive's word); take it as the
    // rejection's reason when rejecting (#2916).
    if (body.rejectionReason === undefined && args.status === 'rejected' && args.reason !== undefined) {
      body.rejectionReason = args.reason;
    }
    return callEzmodoAPI('mcpUpdateReleaseCandidate', body);
  }
  case 'release_wait': {
    // How long the build has waited per environment, beside the usual
    // median (T:4538). Named like get_release_readiness names a build.
    let candidateId = args.candidateId;
    if (!candidateId && args.version) {
      candidateId = (await lookupCandidate(args, action))?.id;
      if (!candidateId) {
        throw new Error(`No candidate found for ${args.deliverable ? `${args.deliverable} ` : ''}${args.version}.`);
      }
    }
    if (!candidateId) throw new Error('release_wait needs candidateId, or deliverable + version.');
    return callEzmodoAPI('mcpCandidateReleaseWait', { id: candidateId });
  }
  case 'promote':
    need(args, ['candidateId', 'environment'], action);
    return callEzmodoAPI('mcpPromoteReleaseCandidate', { id: args.candidateId, ...pick(args, ['environment', 'notes']), source: 'api' });
  case 'sign_off':
    need(args, ['candidateId', 'environment'], action);
    return callEzmodoAPI('mcpSignOffReleaseCandidate', { id: args.candidateId, environment: args.environment, ...pick(args, ['note']) });
  case 'approve':
    // E-307 #3465. The API takes write:projects only: a CI key never approves.
    need(args, ['candidateId', 'environment'], action);
    return callEzmodoAPI('mcpApproveReleaseCandidate', {
      id: args.candidateId, environment: args.environment, ...pick(args, ['note']),
    });
  case 'cancel_approval':
    need(args, ['candidateId', 'environment'], action);
    return callEzmodoAPI('mcpCancelReleaseApproval', {
      id: args.candidateId, environment: args.environment, ...pick(args, ['reason']),
    });
  case 'release_to_dev':
    return callEzmodoAPI('mcpReleaseToDev', {
      projectId: await projectIdFor(args, action), ...pick(args, ['deliverable', 'epicId', 'milestoneId', 'commitSha']),
    });
  case 'preview_run':
  case 'start':
    return callEzmodoAPI(action === 'start' ? 'mcpStartReleaseRun' : 'mcpPreviewReleaseRun',
      await runBody(args, action));
  case 'run_status':
    if (args.runId) return callEzmodoAPI('mcpGetReleaseRun', { id: args.runId });
    if (args.milestoneId) return callEzmodoAPI('mcpCurrentReleaseRun', { milestoneId: args.milestoneId });
    if (args.epicId) {
      return callEzmodoAPI('mcpCurrentReleaseRun', {
        projectId: await projectIdFor(args, action), epicId: args.epicId,
      });
    }
    throw new Error('run_status needs runId, milestoneId or epicId.');
  case 'stop_run':
    need(args, ['runId'], action);
    return callEzmodoAPI('mcpStopReleaseRun', { id: args.runId, ...pick(args, ['reason']) });
  // Release blockers (E-331 #3805).
  case 'problems':
    return callEzmodoAPI('mcpReleaseProblems', { id: await releaseIdFor(args, action) });
  case 'report_problem':
    need(args, ['title'], action);
    return callEzmodoAPI('mcpReportReleaseProblem', {
      id: await releaseIdFor(args, action),
      ...pick(args, ['title', 'description', 'environment', 'candidateId', 'priority', 'holdAll']),
    });
  case 'hold_all':
    need(args, ['blockerId'], action);
    return callEzmodoAPI('mcpUpdateReleaseBlocker', { id: args.blockerId, holdAll: args.holdAll !== false });
  case 'waive_problem':
    need(args, ['blockerId', 'reason'], action);
    return callEzmodoAPI('mcpWaiveReleaseBlocker', { id: args.blockerId, reason: args.reason });
  case 'drop':
    return callEzmodoAPI('mcpDropRelease', {
      id: await releaseIdFor(args, action), ...pick(args, ['milestoneId', 'next', 'reason']),
    });
  case 'retry_deploy':
    return callEzmodoAPI('mcpRetryReleaseDeploy', {
      id: await releaseIdFor(args, action), ...pick(args, ['environment']),
    });
  case 'hotfix':
    return callEzmodoAPI('mcpReleaseHotfix', { id: await releaseIdFor(args, action) });
  case 'rollback':
    return callEzmodoAPI('mcpRollbackRelease', {
      id: await releaseIdFor(args, action), ...pick(args, ['environment']),
    });
  case 'list_dev_releases':
    return callEzmodoAPI('mcpListDevReleases', {
      projectId: await projectIdFor(args, action),
      ...pick(args, ['deliverable', 'epicId', 'milestoneId', 'limit', 'offset']),
    });
  case 'waive':
    need(args, ['candidateId', 'environment', 'targetType', 'targetId', 'reason'], action);
    return callEzmodoAPI('mcpCreateReleaseWaiver',
      pick(args, ['candidateId', 'environment', 'targetType', 'targetId', 'reason', 'evidenceType', 'evidence']));
  case 'revoke_waiver':
    need(args, ['waiverId'], action);
    return callEzmodoAPI('mcpRevokeReleaseWaiver', { id: args.waiverId });
  case 'apply_checklist':
    if (args.releaseId) {
      return splitTemplateRows(await callEzmodoAPI('mcpApplyReleaseChecklistForRelease',
        { id: args.releaseId, ...pick(args, ['templateId', 'sync']) }));
    }
    need(args, ['milestoneId'], action);
    return splitTemplateRows(await callEzmodoAPI('mcpApplyReleaseChecklist', {
      milestoneId: args.milestoneId, ...pick(args, ['templateId', 'deliverable', 'sync']),
    }));
  case 'add_checklist_item': {
    const item = pick(args, ['title', 'phase', 'ownerId', 'ownerName', 'notes', 'runbookUrl', 'autoCheck']);
    if (args.releaseId) {
      need(args, ['title', 'phase'], action);
      return callEzmodoAPI('mcpAddReleaseChecklistItemForRelease', { id: args.releaseId, ...item });
    }
    need(args, ['milestoneId', 'title', 'phase'], action);
    return callEzmodoAPI('mcpAddReleaseChecklistItem', {
      milestoneId: args.milestoneId, ...item, ...pick(args, ['deliverable']),
    });
  }
  case 'assign_steps': {
    // "Assign all" (#3215): every open step of the release, or of one phase.
    need(args, ['assigneeId'], action);
    const body = pick(args, ['assigneeId', 'phase']);
    if (args.releaseId) {
      return splitTemplateRows(await callEzmodoAPI('mcpAssignReleaseChecklistForRelease',
        { id: args.releaseId, ...body }));
    }
    need(args, ['milestoneId'], action);
    return splitTemplateRows(await callEzmodoAPI('mcpAssignReleaseChecklist', {
      milestoneId: args.milestoneId, ...body, ...pick(args, ['deliverable']),
    }));
  }
  case 'set_item_state': {
    need(args, ['itemId', 'state'], action);
    const body = { id: args.itemId, state: args.state };
    if (args.note !== undefined) body.stateNote = args.note;
    // The candidate being worked on: a failed step whose phase is set to
    // reject rejects it (#2916).
    if (args.candidateId !== undefined) body.candidateId = args.candidateId;
    return callEzmodoAPI('mcpUpdateReleaseChecklistItem', body);
  }
  case 'update_checklist_item': {
    // Edits the step itself; its state goes through set_item_state, so a
    // waiver can't skip the reason that action asks for (#3080).
    need(args, ['itemId'], action);
    const body = {
      id: args.itemId,
      ...pick(args, ['title', 'notes', 'ownerId', 'ownerName', 'runbookUrl', 'position', 'autoCheck']),
    };
    if (args.clearAutoCheck) body.clearAutoCheck = true;
    if (Object.keys(body).length === 1) {
      throw new Error('update_checklist_item needs at least one of title, notes, ownerId, ownerName, runbookUrl, position, autoCheck, clearAutoCheck.');
    }
    return callEzmodoAPI('mcpUpdateReleaseChecklistItem', body);
  }
  case 'delete_checklist_item':
    need(args, ['itemId'], action);
    return callEzmodoAPI('mcpDeleteReleaseChecklistItem', { id: args.itemId });
  case 'item_to_task':
    need(args, ['itemId'], action);
    return callEzmodoAPI('mcpReleaseChecklistItemToTask', { id: args.itemId });
  case 'add_gate':
    need(args, ['projectId', 'environment', 'type'], action);
    return callEzmodoAPI('mcpCreateReleaseGate',
      pick(args, ['projectId', 'environment', 'type', 'name', 'params', 'enforcement', 'deliverable']));
  case 'update_gate':
    need(args, ['gateId'], action);
    return callEzmodoAPI('mcpUpdateReleaseGate', { id: args.gateId, ...pick(args, ['name', 'params', 'enforcement', 'enabled']) });
  case 'delete_gate':
    need(args, ['gateId'], action);
    return callEzmodoAPI('mcpDeleteReleaseGate', { id: args.gateId });
  case 'add_recommended_gates':
    need(args, ['projectId'], action);
    return callEzmodoAPI('mcpAddRecommendedReleaseGates', { projectId: args.projectId });
  case 'list_gates':
    need(args, ['projectId'], action);
    return callEzmodoAPI('mcpListReleaseGates', pick(args, ['projectId', 'environment', 'deliverable']));
  case 'list_templates':
    need(args, ['projectId'], action);
    return callEzmodoAPI('mcpListReleaseTemplates', { projectId: args.projectId });
  case 'get_settings':
    need(args, ['projectId'], action);
    return callEzmodoAPI('mcpGetReleaseSettings', pick(args, ['projectId', 'deliverable']));
  case 'save_settings': {
    // A field left out is unchanged. For a deliverable, completeTasksOn "",
    // inheritHoldDeploys, inheritDevDeploys and inheritAutoReleaseDev go back
    // to the project's (E-280 #3084, #3091; E-299 #3362).
    need(args, ['projectId'], action);
    if (!sendsASetting(args)) {
      throw new Error(`${action} needs completeTasksOn, holdDeploys, devDeploys, autoReleaseDev, deployWorkflow ` +
        'or rollbackWorkflow.');
    }
    return callEzmodoAPI('mcpSaveReleaseSettings', pick(args, [
      'projectId', 'completeTasksOn', 'holdDeploys', 'inheritHoldDeploys', 'devDeploys', 'inheritDevDeploys',
      'autoReleaseDev', 'inheritAutoReleaseDev', 'deployWorkflow', 'clearDeployWorkflow', 'rollbackWorkflow',
      'clearRollbackWorkflow', 'deliverable',
    ]));
  }
  case 'save_template':
    need(args, ['projectId', 'name', 'items'], action);
    return callEzmodoAPI('mcpSaveReleaseTemplate',
      pick(args, ['projectId', 'templateId', 'name', 'description', 'items', 'isDefault', 'orgWide', 'deliverable']));
  case 'report_check':
    need(args, ['projectId', 'name', 'status'], action);
    return callEzmodoAPI('mcpReportReleaseCheck', {
      source: 'mcp',
      ...pick(args, [
        'projectId', 'name', 'status', 'deliverable', 'version', 'candidate', 'commitSha', 'environment', 'url',
        'summary', 'source', 'externalId',
      ]),
    });
  case 'report_deployment':
    need(args, ['projectId', 'environment', 'status'], action);
    return callEzmodoAPI('mcpReportReleaseDeployment', {
      source: 'mcp',
      ...pick(args, [
        'projectId', 'environment', 'status', 'deliverable', 'version', 'candidate', 'commitSha', 'url', 'source',
        'externalId', 'awaiting', 'note', 'deployedAt',
      ]),
    });

  // ── Releases: a deliverable at a version (E-280) ──────────────────────────
  case 'list_releases':
    return callEzmodoAPI('mcpListReleases', {
      projectId: await projectIdFor(args, action), ...pick(args, ['deliverable', 'milestoneId', 'limit']),
    });
  case 'live_now':
    // What each environment runs, per deliverable (#3794): "what's on staging?"
    return callEzmodoAPI('mcpLiveNow', { projectId: await projectIdFor(args, action) });
  case 'stale':
    // Needs attention (#3795): open releases that are superseded, whose
    // milestone shipped without them, or idle with no milestone.
    return callEzmodoAPI('mcpStaleReleases', { projectId: await projectIdFor(args, action) });
  case 'not_on_milestone':
    // Releases built from the milestone's commits that aren't on it (T:4418).
    // The read can write: it attaches the plain case by T:3272's rule.
    need(args, ['milestoneId'], action);
    return callEzmodoAPI('mcpMilestoneNotOnMilestone', { milestoneId: args.milestoneId });
  case 'abandon_stale': {
    // Bulk abandon (#3840): only the releases named, never "everything stale",
    // so the agent shows the list from stale and the user picks.
    if (!Array.isArray(args.releaseIds) || args.releaseIds.length === 0) {
      throw new Error('abandon_stale needs releaseIds (from stale): name the releases to abandon.');
    }
    return callEzmodoAPI('mcpAbandonReleases', {
      projectId: await projectIdFor(args, action), releaseIds: args.releaseIds,
    });
  }
  case 'create_release':
    need(args, ['version'], action);
    return callEzmodoAPI('mcpCreateRelease', {
      projectId: await projectIdFor(args, action), ...pick(args, ['deliverable', 'version', 'milestoneId', 'notes']),
    });
  case 'get_release':
    if (args.releaseId) return splitTemplateRows(await callEzmodoAPI('mcpGetRelease', { id: args.releaseId }));
    need(args, ['version'], action);
    return splitTemplateRows(await callEzmodoAPI('mcpLookupRelease', {
      projectId: await projectIdFor(args, action), version: args.version, ...pick(args, ['deliverable']),
    }));
  case 'update_release': {
    // milestoneId "" detaches the milestone, so it is sent when given at all.
    const body = pick(args, ['status', 'milestoneId', 'notes']);
    if (Object.keys(body).length === 0) {
      throw new Error('update_release needs at least one of status, milestoneId, notes.');
    }
    return callEzmodoAPI('mcpUpdateRelease', { id: await releaseIdFor(args, action), ...body });
  }
  case 'get_contents':
    // Paged per section (#3196): without section, the first page of each;
    // totals and page.hasMore say what was left out.
    return callEzmodoAPI('mcpGetReleaseContents', {
      id: await releaseIdFor(args, action), ...pick(args, ['section', 'limit', 'offset']),
    });
  case 'derive_contents':
    return callEzmodoAPI('mcpDeriveReleaseContents', { id: await releaseIdFor(args, action) });
  case 'add_content':
  case 'remove_content': {
    need(args, ['entityType', 'entityId'], action);
    const id = await releaseIdFor(args, action);
    return callEzmodoAPI(action === 'add_content' ? 'mcpAddReleaseContent' : 'mcpRemoveReleaseContent',
      { id, entityType: args.entityType, entityId: args.entityId });
  }
  case 'release_changelog':
    return callEzmodoAPI('mcpReleaseChangelog', { id: await releaseIdFor(args, action) });
  case 'task_shipping':
    need(args, ['taskId'], action);
    return callEzmodoAPI('mcpReleaseTaskShipping', {
      taskId: args.taskId, projectId: await projectIdFor(args, action),
    });
  case 'task_deployments':
    // T:5009: the task's release deployments (latest per build and environment).
    need(args, ['taskId'], action);
    return callEzmodoAPI('mcpReleaseTaskDeployments', {
      taskId: args.taskId, projectId: await projectIdFor(args, action),
    });
  default:
    throw new Error(`Unknown action: ${action}`);
  }
}

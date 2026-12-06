import { jest } from '@jest/globals';

const mockCallEzmodoAPI = jest.fn();
jest.unstable_mockModule('../lib/http-client.js', () => ({
  callEzmodoAPI: mockCallEzmodoAPI,
}));

const { getReleaseReadiness, manageRelease, splitTemplateRows } = await import('../handlers/releases.js');
const { manageMilestone } = await import('../handlers/milestones.js');
const { manageTestSuite } = await import('../handlers/testing.js');
const { ENDPOINT_MAP } = await import('../config/endpoint-map.js');
const { TOOLS } = await import('../tools/index.js');

describe('Release Readiness tools (E-262)', () => {
  afterEach(() => jest.clearAllMocks());

  it('registers get_release_readiness and manage_release', () => {
    const names = TOOLS.map((t) => t.name);
    expect(names).toContain('get_release_readiness');
    expect(names).toContain('manage_release');
  });

  it('every endpoint the release handlers call is mapped', () => {
    const used = [
      'mcpReleaseGateTypes', 'mcpMilestoneRelease', 'mcpCreateReleaseCandidate', 'mcpAddReleaseChecklistItem',
      'mcpApplyReleaseChecklist', 'mcpUpdateReleaseChecklistItem', 'mcpDeleteReleaseChecklistItem', 'mcpReleaseChecklistItemToTask',
      'mcpCreateReleaseGate', 'mcpAddRecommendedReleaseGates', 'mcpUpdateReleaseGate', 'mcpDeleteReleaseGate',
      'mcpSaveReleaseTemplate', 'mcpCreateReleaseWaiver', 'mcpRevokeReleaseWaiver', 'mcpReportReleaseCheck',
      'mcpReportReleaseDeployment', 'mcpUpdateReleaseCandidate', 'mcpReleaseReadiness', 'mcpPromoteReleaseCandidate',
      'mcpSignOffReleaseCandidate', 'mcpReleaseMilestone', 'mcpStartSuiteRun', 'mcpRecordSuiteRunResult',
      'mcpUpdateSuiteRunStatus', 'mcpListReleaseGates', 'mcpListReleaseTemplates', 'mcpGetReleaseSettings',
      'mcpSaveReleaseSettings', 'mcpAssignReleaseChecklist', 'mcpAssignReleaseChecklistForRelease',
      'mcpMilestoneReleaseStatus',
    ];
    expect(used.filter((e) => !ENDPOINT_MAP[e])).toEqual([]);
  });

  it('assign_steps gives a release\'s or a phase\'s steps to one person (#3215)', async () => {
    mockCallEzmodoAPI.mockResolvedValue({
      assigned: 2,
      skipped: 1,
      checklist: [{ id: 'a' }, { id: 'tmpl', template: true, phase: 'per-candidate' }],
    });
    const r = await manageRelease({
      action: 'assign_steps', milestoneId: 'm1', assigneeId: 'u1', phase: 'freeze', deliverable: 'api',
    });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpAssignReleaseChecklist', {
      milestoneId: 'm1', assigneeId: 'u1', phase: 'freeze', deliverable: 'api',
    });
    expect(r.assigned).toBe(2);
    expect(r.checklist.map((it) => it.id)).toEqual(['a']);
    await manageRelease({ action: 'assign_steps', releaseId: 'r1', assigneeId: 'u1' });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpAssignReleaseChecklistForRelease', {
      id: 'r1', assigneeId: 'u1',
    });
    await expect(manageRelease({ action: 'assign_steps', milestoneId: 'm1' })).rejects.toThrow(/assigneeId/);
    await expect(manageRelease({ action: 'assign_steps', assigneeId: 'u1' })).rejects.toThrow(/milestoneId/);
  });

  it('report_deployment passes what a waiting deploy is held on (#3295)', async () => {
    mockCallEzmodoAPI.mockResolvedValueOnce({});
    await manageRelease({
      action: 'report_deployment', projectId: 'p', environment: 'production', status: 'waiting',
      deliverable: 'mcp-server', version: '1.1.0', awaiting: 'npm', note: 'Approve it with the script.',
    });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpReportReleaseDeployment', expect.objectContaining({
      status: 'waiting', awaiting: 'npm', note: 'Approve it with the script.',
    }));
  });

  describe('get_release_readiness', () => {
    it('one candidate in one environment', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ verdict: 'no_go' });
      const r = await getReleaseReadiness({ candidateId: 'c1', environment: 'prod' });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpReleaseReadiness', { id: 'c1', environment: 'prod' });
      expect(r.verdict).toBe('no_go');
    });

    it('the matrix when no environment is given', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ environments: [] });
      await getReleaseReadiness({ candidateId: 'c1' });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpReleaseReadiness', { id: 'c1' });
    });

    it('the milestone overview, and gate types', async () => {
      mockCallEzmodoAPI.mockResolvedValue({});
      await getReleaseReadiness({ milestoneId: 'm1' });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpMilestoneRelease', { milestoneId: 'm1' });
      await getReleaseReadiness({ listGateTypes: true });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpReleaseGateTypes', {});
    });

    it('the milestone status with view: "status" (#3295)', async () => {
      const status = { summary: '1 of 2 live in Production', deliverables: [{ key: 'api', stage: 'post_release' }] };
      mockCallEzmodoAPI.mockResolvedValueOnce(status);
      const r = await getReleaseReadiness({ milestoneId: 'm1', view: 'status', deliverable: 'api' });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpMilestoneReleaseStatus', { milestoneId: 'm1' });
      expect(r).toEqual(status);
      mockCallEzmodoAPI.mockResolvedValueOnce({});
      await getReleaseReadiness({ milestoneId: 'm1', view: 'overview' });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpMilestoneRelease', { milestoneId: 'm1' });
    });

    it('says what it needs when given nothing', async () => {
      await expect(getReleaseReadiness({})).rejects.toThrow(/candidateId/);
    });

    it('splits the per-candidate template out of the checklist (#3218)', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({
        checklist: [
          { id: 'plan', phase: 'planning', state: 'done' },
          { id: 'tmpl', key: 'signoff', title: 'Sign off the build', phase: 'per-candidate', state: 'open', template: true },
          { id: 'copy', key: 'signoff', phase: 'per-candidate', candidateId: 'c1', state: 'done' },
        ],
      });
      const r = await getReleaseReadiness({ releaseId: 'r1' });
      expect(r.checklist.map((it) => it.id)).toEqual(['plan', 'copy']);
      expect(r.perBuildTemplate.steps).toEqual([
        { id: 'tmpl', key: 'signoff', title: 'Sign off the build', phase: 'per-candidate' },
      ]);
      expect(r.perBuildTemplate.note).toMatch(/Not work/);
    });
  });

  describe('splitTemplateRows', () => {
    it('leaves a response with no template rows, or no checklist, alone', () => {
      const plain = { checklist: [{ id: 'a', state: 'open' }] };
      expect(splitTemplateRows(plain)).toBe(plain);
      expect(splitTemplateRows({ verdict: 'go' })).toEqual({ verdict: 'go' });
      expect(splitTemplateRows(null)).toBeNull();
    });

    it('applies to get_release and the milestone overview too', async () => {
      const resp = () => ({ checklist: [{ id: 't', phase: 'per-candidate', state: 'open', template: true }] });
      mockCallEzmodoAPI.mockResolvedValueOnce(resp());
      expect((await manageRelease({ action: 'get_release', releaseId: 'r1' })).checklist).toEqual([]);
      mockCallEzmodoAPI.mockResolvedValueOnce(resp());
      expect((await getReleaseReadiness({ milestoneId: 'm1' })).perBuildTemplate.steps).toHaveLength(1);
    });
  });

  describe('manage_release', () => {
    it('create_candidate sends only what was given', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ id: 'c1' });
      await manageRelease({ action: 'create_candidate', milestoneId: 'm1', versionLabel: '1.4.0-rc.1' });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpCreateReleaseCandidate', { milestoneId: 'm1', versionLabel: '1.4.0-rc.1' });
    });

    it('promote goes through the API as source api', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({});
      await manageRelease({ action: 'promote', candidateId: 'c1', environment: 'staging' });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpPromoteReleaseCandidate', { id: 'c1', environment: 'staging', source: 'api' });
    });

    it('a refused promote surfaces the API error untouched', async () => {
      const err = Object.assign(new Error('1.4.0-rc.1 cannot go to production: 1 required gate(s) not met'), { status: 409, code: 'release_blocked' });
      mockCallEzmodoAPI.mockRejectedValueOnce(err);
      await expect(manageRelease({ action: 'promote', candidateId: 'c1', environment: 'production' })).rejects.toMatchObject({ code: 'release_blocked' });
    });

    it('approve sends the environment and note (E-307 #3465)', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ approval: { id: 'a1', status: 'pending' } });
      await manageRelease({ action: 'approve', candidateId: 'c1', environment: 'production', note: 'ship it' });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpApproveReleaseCandidate', { id: 'c1', environment: 'production', note: 'ship it' });
    });

    it('approve needs a candidate and an environment', async () => {
      await expect(manageRelease({ action: 'approve', candidateId: 'c1' })).rejects.toThrow(/environment/);
      await expect(manageRelease({ action: 'approve', environment: 'production' })).rejects.toThrow(/candidateId/);
      expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
    });

    it('cancel_approval withdraws it with a reason', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ approval: { id: 'a1', status: 'cancelled' } });
      await manageRelease({ action: 'cancel_approval', candidateId: 'c1', environment: 'production', reason: 'not today' });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpCancelReleaseApproval', { id: 'c1', environment: 'production', reason: 'not today' });
    });

    it('release_to_dev sends the project and what was given (E-299 #3364)', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ dispatched: true });
      await manageRelease({ action: 'release_to_dev', projectId: 'p1', deliverable: 'api', epicId: 'e1' });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpReleaseToDev', { projectId: 'p1', deliverable: 'api', epicId: 'e1' });
    });

    it('list_dev_releases reads releases to dev back with paging (E-299 #3535)', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ devReleases: [], hasMore: false });
      await manageRelease({ action: 'list_dev_releases', projectId: 'p1', milestoneId: 'm1', limit: 5, offset: 10 });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListDevReleases', {
        projectId: 'p1', milestoneId: 'm1', limit: 5, offset: 10,
      });
    });

    describe('stale releases and bulk abandon (#3795, #3840)', () => {
      it('maps both endpoints and offers both actions', () => {
        expect(ENDPOINT_MAP.mcpStaleReleases).toEqual({ route: 'mcp/v1/releases/releases/stale', method: 'GET' });
        expect(ENDPOINT_MAP.mcpAbandonReleases).toEqual({ route: 'mcp/v1/releases/releases/abandon', method: 'POST' });
        const tool = TOOLS.find((t) => t.name === 'manage_release');
        expect(tool.inputSchema.properties.action.enum).toEqual(expect.arrayContaining(['stale', 'abandon_stale']));
        expect(tool.inputSchema.properties.releaseIds.type).toBe('array');
      });

      it('stale lists the project\'s releases that need attention', async () => {
        mockCallEzmodoAPI.mockResolvedValueOnce({ releases: [], counts: { total: 0 } });
        await manageRelease({ action: 'stale', projectId: 'p1' });
        expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpStaleReleases', { projectId: 'p1' });
      });

      it('abandon_stale abandons only the releases named', async () => {
        mockCallEzmodoAPI.mockResolvedValueOnce({ abandoned: ['r1'], skipped: [{ releaseId: 'r2', reason: 'already shipped' }] });
        const res = await manageRelease({ action: 'abandon_stale', projectId: 'p1', releaseIds: ['r1', 'r2'] });
        expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpAbandonReleases', { projectId: 'p1', releaseIds: ['r1', 'r2'] });
        expect(res.skipped[0].reason).toBe('already shipped');
      });

      it('abandon_stale refuses without releaseIds rather than abandon everything stale', async () => {
        await expect(manageRelease({ action: 'abandon_stale', projectId: 'p1' })).rejects.toThrow(/releaseIds/);
        await expect(manageRelease({ action: 'abandon_stale', projectId: 'p1', releaseIds: [] })).rejects.toThrow(/releaseIds/);
        expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
      });
    });

    describe('not on this milestone (T:4418)', () => {
      it('maps the endpoint and offers the action', () => {
        expect(ENDPOINT_MAP.mcpMilestoneNotOnMilestone).toEqual({
          route: 'mcp/v1/releases/milestones/{milestoneId}/not-on-milestone', method: 'GET',
        });
        const tool = TOOLS.find((t) => t.name === 'manage_release');
        expect(tool.inputSchema.properties.action.enum).toContain('not_on_milestone');
        expect(tool.description).toMatch(/not_on_milestone \(milestoneId/);
      });

      it('reads the milestone\'s stranded releases', async () => {
        mockCallEzmodoAPI.mockResolvedValueOnce({ releases: [{ id: 'r1', reason: 'other_milestone' }] });
        const res = await manageRelease({ action: 'not_on_milestone', milestoneId: 'm1', projectId: 'p1' });
        expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpMilestoneNotOnMilestone', { milestoneId: 'm1' });
        expect(res.releases[0].reason).toBe('other_milestone');
      });

      it('needs a milestone', async () => {
        await expect(manageRelease({ action: 'not_on_milestone' })).rejects.toThrow(/milestoneId/);
        expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
      });
    });

    it('report_deployment passes deployedAt through (#3847)', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({});
      await manageRelease({
        action: 'report_deployment', projectId: 'p1', environment: 'production', status: 'success',
        deliverable: 'site', version: '1.6.0', source: 'manual', deployedAt: '2026-11-15T09:30:00Z',
      });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpReportReleaseDeployment', expect.objectContaining({
        deployedAt: '2026-11-15T09:30:00Z', source: 'manual',
      }));
    });

    describe('release runs (E-331 #3804)', () => {
      it('maps every run endpoint', () => {
        for (const name of ['mcpPreviewReleaseRun', 'mcpStartReleaseRun', 'mcpCurrentReleaseRun', 'mcpGetReleaseRun', 'mcpStopReleaseRun']) {
          expect(ENDPOINT_MAP[name]).toBeDefined();
        }
      });

      it('lists the run actions on manage_release', () => {
        const tool = TOOLS.find((t) => t.name === 'manage_release');
        expect(tool.inputSchema.properties.action.enum).toEqual(expect.arrayContaining(['preview_run', 'start', 'run_status', 'stop_run']));
      });

      it('start sends the milestone, target and picked versions; keys become objects', async () => {
        mockCallEzmodoAPI.mockResolvedValueOnce({ id: 'r1', status: 'running' });
        await manageRelease({
          action: 'start', milestoneId: 'm1', target: 'staging', freeze: true,
          deliverables: ['api', { deliverable: 'web', version: '1.6.0' }],
        });
        expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpStartReleaseRun', {
          milestoneId: 'm1', target: 'staging', freeze: true,
          deliverables: [{ deliverable: 'api' }, { deliverable: 'web', version: '1.6.0' }],
        });
      });

      it('preview_run of an epic sends its project', async () => {
        mockCallEzmodoAPI.mockResolvedValueOnce({ canStart: true });
        await manageRelease({ action: 'preview_run', projectId: 'p1', epicId: 'e1' });
        expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpPreviewReleaseRun', { epicId: 'e1', projectId: 'p1' });
      });

      it('start needs a milestone or an epic', async () => {
        await expect(manageRelease({ action: 'start' })).rejects.toThrow(/milestoneId/);
        expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
      });

      it('run_status reads a run by id, or the milestone\'s current one', async () => {
        mockCallEzmodoAPI.mockResolvedValue({});
        await manageRelease({ action: 'run_status', runId: 'r1' });
        expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpGetReleaseRun', { id: 'r1' });
        await manageRelease({ action: 'run_status', milestoneId: 'm1' });
        expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpCurrentReleaseRun', { milestoneId: 'm1' });
        await expect(manageRelease({ action: 'run_status' })).rejects.toThrow(/runId/);
      });

      it('stop_run needs the run and passes the reason', async () => {
        await expect(manageRelease({ action: 'stop_run' })).rejects.toThrow(/runId/);
        mockCallEzmodoAPI.mockResolvedValueOnce({ status: 'stopped' });
        await manageRelease({ action: 'stop_run', runId: 'r1', reason: 'wrong version' });
        expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpStopReleaseRun', { id: 'r1', reason: 'wrong version' });
      });
    });

    describe('blocked releases (E-331 #3805)', () => {
      it('maps every blocker endpoint and lists the actions', () => {
        for (const name of ['mcpReleaseProblems', 'mcpReportReleaseProblem', 'mcpDropRelease', 'mcpRetryReleaseDeploy',
          'mcpReleaseHotfix', 'mcpRollbackRelease', 'mcpUpdateReleaseBlocker', 'mcpWaiveReleaseBlocker']) {
          expect(ENDPOINT_MAP[name]).toBeDefined();
        }
        const tool = TOOLS.find((t) => t.name === 'manage_release');
        expect(tool.inputSchema.properties.action.enum).toEqual(expect.arrayContaining(
          ['problems', 'report_problem', 'hold_all', 'waive_problem', 'drop', 'retry_deploy', 'hotfix', 'rollback']));
      });

      it('report_problem needs a title and sends where it was found', async () => {
        await expect(manageRelease({ action: 'report_problem', releaseId: 'rel1' })).rejects.toThrow(/title/);
        mockCallEzmodoAPI.mockResolvedValueOnce({ blocker: { id: 'b1' } });
        await manageRelease({
          action: 'report_problem', releaseId: 'rel1', title: 'List crashes', environment: 'staging', holdAll: true,
        });
        expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpReportReleaseProblem', {
          id: 'rel1', title: 'List crashes', environment: 'staging', holdAll: true,
        });
      });

      it('report_problem finds the release by deliverable + version', async () => {
        mockCallEzmodoAPI.mockResolvedValueOnce({ release: { id: 'rel9' } })
          .mockResolvedValueOnce({ blocker: { id: 'b1' } });
        await manageRelease({
          action: 'report_problem', projectId: 'p1', deliverable: 'web', version: '1.6.0', title: 'x',
        });
        expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpReportReleaseProblem', { id: 'rel9', title: 'x' });
      });

      it('drop moves the release to the next milestone', async () => {
        mockCallEzmodoAPI.mockResolvedValueOnce({ movedTo: { id: 'm2' } });
        await manageRelease({ action: 'drop', releaseId: 'rel1', next: true, reason: 'not ready' });
        expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpDropRelease',
          { id: 'rel1', next: true, reason: 'not ready' });
      });

      it('hold_all defaults to on; waive_problem needs a reason', async () => {
        mockCallEzmodoAPI.mockResolvedValue({});
        await manageRelease({ action: 'hold_all', blockerId: 'b1' });
        expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpUpdateReleaseBlocker', { id: 'b1', holdAll: true });
        await manageRelease({ action: 'hold_all', blockerId: 'b1', holdAll: false });
        expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpUpdateReleaseBlocker', { id: 'b1', holdAll: false });
        await expect(manageRelease({ action: 'waive_problem', blockerId: 'b1' })).rejects.toThrow(/reason/);
      });

      it('save_settings takes a rollback workflow', async () => {
        mockCallEzmodoAPI.mockResolvedValueOnce({});
        const w = { provider: 'forgejo', repo: 'emo/ezmodo', workflow: 'rollback.yml' };
        await manageRelease({ action: 'save_settings', projectId: 'p1', deliverable: 'api', rollbackWorkflow: w });
        expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpSaveReleaseSettings',
          { projectId: 'p1', deliverable: 'api', rollbackWorkflow: w });
      });
    });

    it('waive needs a reason', async () => {
      await expect(manageRelease({ action: 'waive', candidateId: 'c1', environment: 'prod', targetType: 'gate', targetId: 'g1' }))
        .rejects.toThrow(/reason/);
      expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
    });

    it('waive with feature-flag evidence', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ valid: true });
      await manageRelease({
        action: 'waive', candidateId: 'c1', environment: 'prod', targetType: 'epic', targetId: 'e1',
        reason: 'ships dark', evidenceType: 'feature_flag', evidence: { flagKey: 'search.v2' },
      });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpCreateReleaseWaiver', {
        candidateId: 'c1', environment: 'prod', targetType: 'epic', targetId: 'e1', reason: 'ships dark',
        evidenceType: 'feature_flag', evidence: { flagKey: 'search.v2' },
      });
    });

    it('set_item_state maps note to stateNote', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({});
      await manageRelease({ action: 'set_item_state', itemId: 'i1', state: 'waived', note: 'no support team yet' });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpUpdateReleaseChecklistItem', { id: 'i1', state: 'waived', stateNote: 'no support team yet' });
    });

    it('set_item_state passes the candidate being worked on, for a failed step (#2916)', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({});
      await manageRelease({ action: 'set_item_state', itemId: 'i1', state: 'failed', note: 'support not briefed', candidateId: 'c1' });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpUpdateReleaseChecklistItem', {
        id: 'i1', state: 'failed', stateNote: 'support not briefed', candidateId: 'c1',
      });
    });

    it('update_checklist_item edits the step, never its state (#3080)', async () => {
      mockCallEzmodoAPI.mockResolvedValue({});
      await manageRelease({
        action: 'update_checklist_item', itemId: 'i1', title: 'Create a candidate per component',
        notes: 'api-0.22.0', position: 0, state: 'done', clearAutoCheck: true,
      });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpUpdateReleaseChecklistItem', {
        id: 'i1', title: 'Create a candidate per component', notes: 'api-0.22.0', position: 0, clearAutoCheck: true,
      });
    });

    it('update_checklist_item refuses a call that changes nothing', async () => {
      await expect(manageRelease({ action: 'update_checklist_item', itemId: 'i1' })).rejects.toThrow(/at least one of/);
      expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
    });

    it('delete_checklist_item deletes by id (#3080)', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ success: true });
      await manageRelease({ action: 'delete_checklist_item', itemId: 'i1' });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpDeleteReleaseChecklistItem', { id: 'i1' });
      await expect(manageRelease({ action: 'delete_checklist_item' })).rejects.toThrow(/needs itemId/);
    });

    it('update_candidate sends the rejection reason, taking reason as an alias when rejecting (#2916)', async () => {
      mockCallEzmodoAPI.mockResolvedValue({});
      await manageRelease({ action: 'update_candidate', candidateId: 'c1', status: 'rejected', rejectionReason: 'login loop' });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpUpdateReleaseCandidate', { id: 'c1', status: 'rejected', rejectionReason: 'login loop' });
      await manageRelease({ action: 'update_candidate', candidateId: 'c1', status: 'rejected', reason: 'crash on start' });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpUpdateReleaseCandidate', { id: 'c1', status: 'rejected', rejectionReason: 'crash on start' });
      await manageRelease({ action: 'update_candidate', candidateId: 'c1', status: 'active', reason: 'ignored' });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpUpdateReleaseCandidate', { id: 'c1', status: 'active' });
    });

    it('update_candidate renames a build with versionLabel (#3292)', async () => {
      mockCallEzmodoAPI.mockResolvedValue({});
      await manageRelease({ action: 'update_candidate', candidateId: 'c1', versionLabel: '1.2.0-rc.2' });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpUpdateReleaseCandidate', { id: 'c1', versionLabel: '1.2.0-rc.2' });
    });

    it('report_check defaults the source to mcp but keeps an explicit one', async () => {
      mockCallEzmodoAPI.mockResolvedValue({});
      await manageRelease({ action: 'report_check', projectId: 'p1', name: 'build', status: 'success', candidate: '1.4.0-rc.1' });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpReportReleaseCheck', {
        source: 'mcp', projectId: 'p1', name: 'build', status: 'success', candidate: '1.4.0-rc.1',
      });
      await manageRelease({ action: 'report_deployment', projectId: 'p1', environment: 'stg', status: 'success', commitSha: 'abc', source: 'gitlab' });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpReportReleaseDeployment', {
        source: 'gitlab', projectId: 'p1', environment: 'stg', status: 'success', commitSha: 'abc',
      });
    });

    it('reads the release process back: gates, templates, settings (#2915)', async () => {
      mockCallEzmodoAPI.mockResolvedValue({});
      await manageRelease({ action: 'list_gates', projectId: 'p1', environment: 'production' });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpListReleaseGates', { projectId: 'p1', environment: 'production' });
      await manageRelease({ action: 'list_templates', projectId: 'p1' });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpListReleaseTemplates', { projectId: 'p1' });
      await manageRelease({ action: 'get_settings', projectId: 'p1' });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpGetReleaseSettings', { projectId: 'p1' });
      await manageRelease({ action: 'save_settings', projectId: 'p1', completeTasksOn: 'milestone_released' });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpSaveReleaseSettings', { projectId: 'p1', completeTasksOn: 'milestone_released' });
    });

    it('save_settings needs completeTasksOn', async () => {
      await expect(manageRelease({ action: 'save_settings', projectId: 'p1' })).rejects.toThrow(/completeTasksOn/);
    });

    it('rejects an unknown action', async () => {
      await expect(manageRelease({ action: 'ship_it' })).rejects.toThrow(/Unknown action/);
    });
  });

  describe('manage_milestone release / freeze', () => {
    it('release passes the candidate, and no deferred confirmation (#3818)', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({});
      await manageMilestone({ action: 'release', projectId: 'p1', milestoneId: 'm1', environment: 'production', candidateId: '1.4.0-rc.2', confirmDeferred: true });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpReleaseMilestone', {
        projectId: 'p1', milestoneId: 'm1', environment: 'production', candidateId: '1.4.0-rc.2',
      });
    });

    it('freeze needs a type; unfreeze clears it', async () => {
      await expect(manageMilestone({ action: 'freeze', projectId: 'p1', milestoneId: 'm1' })).rejects.toThrow(/freezeType/);
      mockCallEzmodoAPI.mockResolvedValue({});
      await manageMilestone({ action: 'freeze', projectId: 'p1', milestoneId: 'm1', freezeType: 'stabilization', reason: 'RC week' });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpUpdateMilestone', {
        projectId: 'p1', milestoneId: 'm1', freezeConfig: { enabled: true, freezeType: 'stabilization', reason: 'RC week' },
      });
      await manageMilestone({ action: 'unfreeze', projectId: 'p1', milestoneId: 'm1' });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpUpdateMilestone', {
        projectId: 'p1', milestoneId: 'm1', freezeConfig: { enabled: false, freezeType: '' },
      });
    });
  });

  describe('manage_test_suite runs', () => {
    it('start_run → record_result → complete_run', async () => {
      mockCallEzmodoAPI.mockResolvedValue({ runId: 'r1' });
      await manageTestSuite({ action: 'start_run', projectId: 'p1', suiteId: 's1', environment: 'staging', releaseCandidateId: 'c1' });
      // One suite starts through the project runs endpoint since E-278 #3032.
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpStartProjectRun', { projectId: 'p1', suiteIds: ['s1'], environment: 'staging', releaseCandidateId: 'c1' });
      await manageTestSuite({ action: 'record_result', projectId: 'p1', suiteId: 's1', runId: 'r1', caseId: 'tc1', overallStatus: 'pass' });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpRecordSuiteRunResult', { projectId: 'p1', suiteId: 's1', runId: 'r1', caseId: 'tc1', overallStatus: 'pass' });
      await manageTestSuite({ action: 'complete_run', projectId: 'p1', suiteId: 's1', runId: 'r1' });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpUpdateSuiteRunStatus', { projectId: 'p1', suiteId: 's1', runId: 'r1', status: 'completed' });
    });

    it('record_result says what is missing', async () => {
      await expect(manageTestSuite({ action: 'record_result', projectId: 'p1', suiteId: 's1' })).rejects.toThrow(/runId, caseId, overallStatus/);
    });
  });
});

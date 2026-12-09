import { jest } from '@jest/globals';
import { createMockEpic, createMockError } from './test-utils.js';

// Mock the http client
const mockCallEzmodoAPI = jest.fn();
jest.unstable_mockModule('../lib/http-client.js', () => ({
  callEzmodoAPI: mockCallEzmodoAPI,
}));

// Mock auto-assign — return no matches so tests behave like before
jest.unstable_mockModule('../lib/auto-assign.js', () => ({
  resolveEpicAutoAssign: jest.fn().mockResolvedValue(null),
}));

const {
  manageEpic, searchEpics, listEpics, getEpic, getEpicPlan, updateEpicPlan,
  managePlanProposal,
} = await import('../handlers/epics.js');

describe('Epic Operations', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  // E-237 #2382: the epic is the fifth consumer of the grounding engine. Both
  // verbs are asserted here because the two differ in a way that matters — one
  // spends an AI call server-side, the other only validates what a local agent
  // already wrote.
  describe('how it works (E-237 #2382)', () => {
    it('should generate the grounded living description', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ epic: { id: 'epic-1', howItWorks: '## Where this stands' } });

      const result = await manageEpic({ action: 'generate_how_it_works', epicId: 'epic-1' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpGenerateEpicHowItWorks', { epicId: 'epic-1' });
      expect(result.epic.howItWorks).toBe('## Where this stands');
    });

    it('should apply a locally authored description with its sources', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ epic: { id: 'epic-1', howItWorks: '## Mine' } });

      const sources = { claims: [{ text: 'x', sources: ['task:t1'], confidence: 'grounded' }], divergences: [] };
      const result = await manageEpic({
        action: 'apply_how_it_works', epicId: 'epic-1', markdown: '## Mine', sources,
      });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpApplyEpicHowItWorks', {
        epicId: 'epic-1', markdown: '## Mine', sources,
      });
      expect(result.epic.howItWorks).toBe('## Mine');
    });

    it('should reject an unknown action by name', async () => {
      await expect(manageEpic({ action: 'frobnicate' })).rejects.toThrow(/Unknown action: frobnicate/);
    });
  });

  describe('createEpic', () => {
    it('should create an epic with required fields', async () => {
      const mockResponse = { success: true, epicId: 'new-epic-id', epicNumber: 5 };
      mockCallEzmodoAPI.mockResolvedValueOnce(mockResponse);

      const args = { projectId: 'proj-1', title: 'New Epic' };
      const result = await manageEpic({ action: 'create', ...args });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpCreateEpic', args);
      expect(result.success).toBe(true);
      expect(result.epicId).toBe('new-epic-id');
      expect(result.epicNumber).toBe(5);
    });

    it('should create an epic with all optional fields', async () => {
      const mockResponse = { success: true, epicId: 'epic-full', epicNumber: 6 };
      mockCallEzmodoAPI.mockResolvedValueOnce(mockResponse);

      const args = {
        projectId: 'proj-1',
        title: 'Full Epic',
        description: 'Detailed description',
        status: 'ready',
        milestoneId: 'milestone-1',
        labels: ['frontend', 'urgent'],
      };
      const result = await manageEpic({ action: 'create', ...args });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpCreateEpic', args);
      expect(result.success).toBe(true);
      expect(result.epicId).toBe('epic-full');
    });

    // #3224: a bare create cannot start active — the creep baseline is taken
    // on the move to active. Refused before any request is spent.
    it.each(['active', 'completed', 'cancelled', 'archived'])('refuses a bare create as %s', async (status) => {
      await expect(manageEpic({ action: 'create', projectId: 'proj-1', title: 'E', status }))
        .rejects.toThrow('create the epic in backlog or ready, then set it active');
      expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
    });

    it('should propagate API errors', async () => {
      mockCallEzmodoAPI.mockRejectedValueOnce(createMockError('Missing required field: projectId', 400));
      await expect(manageEpic({ action: 'create', title: 'No Project' })).rejects.toThrow('Missing required field: projectId');
    });

    it('should handle network errors', async () => {
      mockCallEzmodoAPI.mockRejectedValueOnce(new Error('Network error'));
      await expect(manageEpic({ action: 'create', projectId: 'proj-1', title: 'Test' })).rejects.toThrow('Network error');
    });
  });

  describe('getEpic', () => {
    it('should get an epic by ID', async () => {
      const epic = createMockEpic({ id: 'epic-123', title: 'Found Epic' });
      mockCallEzmodoAPI.mockResolvedValueOnce({ success: true, epic });

      const result = await getEpic({ epicId: 'epic-123' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpGetEpic', { epicId: 'epic-123' });
      expect(result.success).toBe(true);
      expect(result.epic.title).toBe('Found Epic');
    });

    it('should handle not found', async () => {
      mockCallEzmodoAPI.mockRejectedValueOnce(createMockError('Epic not found', 404));
      await expect(getEpic({ epicId: 'nonexistent' })).rejects.toThrow('Epic not found');
    });

    it('should pass additional args through', async () => {
      const epic = createMockEpic();
      mockCallEzmodoAPI.mockResolvedValueOnce({ success: true, epic });

      await getEpic({ epicId: 'epic-1', projectId: 'proj-1' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpGetEpic', { epicId: 'epic-1', projectId: 'proj-1' });
    });
  });

  describe('updateEpic', () => {
    it('should update an epic', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ success: true, message: 'Epic updated' });

      const args = { epicId: 'epic-1', title: 'Updated Title', status: 'completed' };
      const result = await manageEpic({ action: 'update', ...args });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpUpdateEpic', args);
      expect(result.success).toBe(true);
      expect(result.message).toBe('Epic updated');
    });

    it('should update epic status only', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ success: true, message: 'Epic updated' });

      const args = { epicId: 'epic-1', status: 'active' };
      const result = await manageEpic({ action: 'update', ...args });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpUpdateEpic', args);
      expect(result.success).toBe(true);
    });

    it('should handle update error', async () => {
      mockCallEzmodoAPI.mockRejectedValueOnce(createMockError('Epic not found', 404));
      await expect(manageEpic({ action: 'update', epicId: 'bad' })).rejects.toThrow('Epic not found');
    });

    // #3414: the API's epic update has no addLinks/removeLinks fields and
    // silently dropped them, so these must go through the links endpoint.
    describe('addLinks / removeLinks (#3414)', () => {
      it('applies both directions through the links endpoint, not the update body', async () => {
        mockCallEzmodoAPI.mockResolvedValue({ success: true });

        const result = await manageEpic({
          action: 'update',
          epicId: 'epic-1',
          title: 'Renamed',
          addLinks: [{ targetType: 'feature', targetId: 'feat-1' }],
          removeLinks: [{ targetType: 'task', targetId: 'task-9' }],
        });

        expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpUpdateEpic', { epicId: 'epic-1', title: 'Renamed' });
        expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpAddLink', {
          sourceType: 'epic', sourceId: 'epic-1', targetType: 'feature', targetId: 'feat-1', linkType: 'relates_to',
        });
        expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpRemoveLink', {
          sourceType: 'epic', sourceId: 'epic-1', targetType: 'task', targetId: 'task-9', linkType: 'relates_to',
        });
        expect(result.links.added).toHaveLength(1);
        expect(result.links.removed).toHaveLength(1);
        expect(result.links.failed).toEqual([]);
        expect(result.warning).toBeUndefined();
      });

      it('skips the epic update call when only links change', async () => {
        mockCallEzmodoAPI.mockResolvedValue({ success: true });

        const result = await manageEpic({
          action: 'update', epicId: 'epic-1', addLinks: [{ targetType: 'goal', targetId: 'g-1' }],
        });

        expect(mockCallEzmodoAPI.mock.calls.map((c) => c[0])).toEqual(['mcpAddLink']);
        expect(result.epicId).toBe('epic-1');
        expect(result.links.added).toHaveLength(1);
      });

      it('reports a failed link instead of a silent success', async () => {
        mockCallEzmodoAPI.mockImplementation(async (endpoint) => {
          if (endpoint === 'mcpRemoveLink') throw new Error('link not found');
          return { success: true };
        });

        const result = await manageEpic({
          action: 'update', epicId: 'epic-1', removeLinks: [{ targetType: 'feature', targetId: 'nope' }],
        });

        expect(result.links.removed).toEqual([]);
        expect(result.links.failed).toEqual([
          { targetType: 'feature', targetId: 'nope', linkType: 'relates_to', op: 'remove', error: 'link not found' },
        ]);
        expect(result.warning).toMatch(/1 link change\(s\) failed/);
      });

      it('applies no links when a frozen milestone blocks the update', async () => {
        mockCallEzmodoAPI.mockResolvedValueOnce({ blocked: true, freezeType: 'full-freeze', milestoneName: '1.2.0' });

        const result = await manageEpic({
          action: 'update', epicId: 'epic-1', status: 'active', addLinks: [{ targetType: 'goal', targetId: 'g-1' }],
        });

        expect(result.blocked).toBe(true);
        expect(mockCallEzmodoAPI.mock.calls.map((c) => c[0])).toEqual(['mcpUpdateEpic']);
      });
    });
  });

  describe('listEpics', () => {
    it('should list epics for a project', async () => {
      const epics = [createMockEpic({ id: 'e1' }), createMockEpic({ id: 'e2' })];
      mockCallEzmodoAPI.mockResolvedValueOnce({ success: true, epics, count: 2 });

      const result = await listEpics({ projectId: 'proj-1' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListEpics', { projectId: 'proj-1' });
      expect(result.epics).toHaveLength(2);
      expect(result.count).toBe(2);
    });

    it('should return empty list for project with no epics', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ success: true, epics: [], count: 0 });

      const result = await listEpics({ projectId: 'empty-proj' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListEpics', { projectId: 'empty-proj' });
      expect(result.epics).toHaveLength(0);
      expect(result.count).toBe(0);
    });

    it('should handle server error', async () => {
      mockCallEzmodoAPI.mockRejectedValueOnce(createMockError('Internal server error', 500));
      await expect(listEpics({ projectId: 'proj-1' })).rejects.toThrow('Internal server error');
    });
  });

  describe('searchEpics', () => {
    it('should search epics with filters', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ success: true, epics: [createMockEpic()], count: 1 });

      const args = { projectId: 'proj-1', status: 'active', milestoneId: 'milestone-1' };
      const result = await searchEpics(args);

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpSearchEpics', args);
      expect(result.epics).toHaveLength(1);
      expect(result.count).toBe(1);
    });

    it('should search with text query', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ success: true, epics: [createMockEpic({ title: 'Auth Epic' })], count: 1 });

      const args = { projectId: 'proj-1', query: 'auth' };
      const result = await searchEpics(args);

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpSearchEpics', args);
      expect(result.epics[0].title).toBe('Auth Epic');
    });

    it('should return empty results when no match', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ success: true, epics: [], count: 0 });

      const result = await searchEpics({ projectId: 'proj-1', query: 'nonexistent' });

      expect(result.epics).toHaveLength(0);
    });

    it('should handle server error', async () => {
      mockCallEzmodoAPI.mockRejectedValueOnce(createMockError('Internal server error', 500));
      await expect(searchEpics({ projectId: 'proj-1' })).rejects.toThrow('Internal server error');
    });
  });
});

/**
 * E-225: an epic can be born linked to the feature/goal/milestone it advances,
 * instead of relying on a follow-up manage_link call the agent rarely makes.
 */
describe('createEpic with links (E-225)', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  function callsTo(endpoint) {
    return mockCallEzmodoAPI.mock.calls.filter((c) => c[0] === endpoint);
  }

  it('applies the links after the epic exists and reports the outcome', async () => {
    mockCallEzmodoAPI.mockImplementation(async (endpoint) => {
      if (endpoint === 'mcpCreateEpic') return { epicId: 'epic-1', epicNumber: 5 };
      return { success: true };
    });

    const result = await manageEpic({
      action: 'create',
      projectId: 'proj-1',
      title: 'Auto-linking',
      links: [{ targetType: 'feature', targetId: 'feat-1' }],
    });

    expect(callsTo('mcpCreateEpic')[0][1]).not.toHaveProperty('links');
    expect(callsTo('mcpAddLink')[0][1]).toMatchObject({
      sourceType: 'epic',
      sourceId: 'epic-1',
    });
    expect(result.links.applied).toHaveLength(1);
  });

  it('still returns the created epic when linking fails', async () => {
    mockCallEzmodoAPI.mockImplementation(async (endpoint) => {
      if (endpoint === 'mcpCreateEpic') return { epicId: 'epic-1', epicNumber: 5 };
      throw new Error('Target not found');
    });

    const result = await manageEpic({
      action: 'create',
      projectId: 'proj-1',
      title: 'Auto-linking',
      links: [{ targetType: 'feature', targetId: 'nope' }],
    });

    expect(result.epicId).toBe('epic-1');
    expect(result.links.failed).toHaveLength(1);
  });
});

describe('manage_epic link params (E-225)', () => {
  it('uses the shared linkable-type list for related items and offers addLinks', async () => {
    const { EPIC_TOOLS } = await import('../tools/epics.js');
    const { LINKABLE_TYPES } = await import('../tools/linkable-types.js');
    const props = EPIC_TOOLS.find((t) => t.name === 'manage_epic').inputSchema.properties;

    expect(props.addRelatedItem.properties.type.enum).toBe(LINKABLE_TYPES);
    expect(props.removeRelatedItem.properties.type.enum).toBe(LINKABLE_TYPES);
    // Kept working, but agents should be steered at addLinks/removeLinks.
    expect(props.addRelatedItem.description).toMatch(/DEPRECATED/);
    expect(props.removeRelatedItem.description).toMatch(/DEPRECATED/);
    expect(props.addLinks.type).toBe('array');
    expect(props.removeLinks.type).toBe('array');
  });
});

// E-259: an epic plan shared by several people's AIs.
describe('epic plan (E-259)', () => {
  afterEach(() => jest.clearAllMocks());

  it('reads the plan through the plan endpoint', async () => {
    mockCallEzmodoAPI.mockResolvedValueOnce({ epicId: 'e1', currentRevision: 3, plan: { proposedTasks: [] } });
    const result = await getEpicPlan({ epicId: 'e1', includeHistory: true });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpGetEpicPlan', { epicId: 'e1', includeHistory: true });
    expect(result.currentRevision).toBe(3);
  });

  it('turns a plan conflict into a result the agent can act on', async () => {
    const err = new Error('the plan changed');
    err.code = 'PLAN_CONFLICT';
    err.status = 409;
    err.details = {
      baseRevision: 1,
      currentRevision: 2,
      changesSince: ['Added task: Export to CSV'],
      current: { proposedTasks: [{ id: 't1', title: 'Export to CSV' }] },
    };
    mockCallEzmodoAPI.mockRejectedValueOnce(err);

    const result = await updateEpicPlan({ epicId: 'e1', baseRevision: 1, plan: { notes: 'mine' } });

    expect(result.saved).toBe(false);
    expect(result.conflict).toBe(true);
    expect(result.currentRevision).toBe(2);
    expect(result.changesSince).toEqual(['Added task: Export to CSV']);
    expect(result.currentPlan.proposedTasks[0].title).toBe('Export to CSV');
    expect(result.message).toMatch(/baseRevision 2/);
  });

  it('still throws other failures', async () => {
    const err = new Error('forbidden');
    err.status = 403;
    mockCallEzmodoAPI.mockRejectedValueOnce(err);
    await expect(updateEpicPlan({ epicId: 'e1', baseRevision: 0, plan: {} })).rejects.toThrow('forbidden');
  });
});

describe('epic discussion (E-259)', () => {
  afterEach(() => jest.clearAllMocks());

  it('lists and posts epic comments through their endpoints', async () => {
    const { listEpicComments, addEpicComment } = await import('../handlers/epics.js');
    mockCallEzmodoAPI.mockResolvedValueOnce({ comments: [] });
    await listEpicComments({ epicId: 'e1' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListEpicComments', { epicId: 'e1' });

    mockCallEzmodoAPI.mockResolvedValueOnce({ commentId: 'c1' });
    const result = await addEpicComment({ epicId: 'e1', content: 'Question', parentId: 'c0' });
    expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpAddEpicComment', { epicId: 'e1', content: 'Question', parentId: 'c0' });
    expect(result.commentId).toBe('c1');
  });

  // #2797: a comment says what it is, and a reply can settle what it answers.
  it('passes kind, resolvesParent and the open filter through unchanged', async () => {
    const { listEpicComments, addEpicComment } = await import('../handlers/epics.js');
    mockCallEzmodoAPI.mockResolvedValueOnce({ commentId: 'c2' });
    await addEpicComment({ epicId: 'e1', content: 'Too noisy', kind: 'objection' });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpAddEpicComment',
      { epicId: 'e1', content: 'Too noisy', kind: 'objection' });

    mockCallEzmodoAPI.mockResolvedValueOnce({ commentId: 'c3', resolved: 'c2' });
    await addEpicComment({ epicId: 'e1', content: 'Fair, dropped it', parentId: 'c2', resolvesParent: true });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpAddEpicComment',
      { epicId: 'e1', content: 'Fair, dropped it', parentId: 'c2', resolvesParent: true });

    mockCallEzmodoAPI.mockResolvedValueOnce({ comments: [] });
    await listEpicComments({ epicId: 'e1', open: true });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpListEpicComments', { epicId: 'e1', open: true });
  });

  // #2802: the owner chooses who else may change the plan.
  it('adds and removes an editor through manage_epic', async () => {
    const { manageEpic } = await import('../handlers/epics.js');
    mockCallEzmodoAPI.mockResolvedValueOnce({ editors: [{ userId: 'maya' }] });
    await manageEpic({ action: 'add_editor', epicId: 'e1', editorUserId: 'maya' });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpManageEpicEditors',
      { epicId: 'e1', userId: 'maya', action: 'add' });

    mockCallEzmodoAPI.mockResolvedValueOnce({ editors: [] });
    await manageEpic({ action: 'remove_editor', epicId: 'e1', editorUserId: 'maya' });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpManageEpicEditors',
      { epicId: 'e1', userId: 'maya', action: 'remove' });

    await expect(manageEpic({ action: 'add_editor', epicId: 'e1' })).rejects.toThrow('editorUserId is required');
  });

  // E-262 #3067: one call ships one epic — milestone, epic, first candidate.
  describe('release (E-262 #3067)', () => {
    it('posts the release to the epic route with only the fields given', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ milestone: { id: 'm1' }, candidate: { versionLabel: '1.4.0-rc.1' } });
      const result = await manageEpic({
        action: 'release', epicId: 'e1', version: '1.4.0', parentMilestoneId: 'p1', newCandidate: false,
      });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpReleaseEpic',
        { id: 'e1', version: '1.4.0', parentMilestoneId: 'p1', newCandidate: false });
      expect(result.milestone.id).toBe('m1');

      mockCallEzmodoAPI.mockResolvedValueOnce({ milestone: { id: 'm2' } });
      await manageEpic({ action: 'release', epicId: 'e2', name: 'Spring', kind: 'beta' });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpReleaseEpic', { id: 'e2', name: 'Spring', kind: 'beta' });
    });

    it('requires an epic', async () => {
      await expect(manageEpic({ action: 'release', version: '1.0.0' })).rejects.toThrow('epicId is required');
      expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
    });

    it('maps to the epic release route and exposes the action', async () => {
      const { ENDPOINT_MAP } = await import('../config/endpoint-map.js');
      expect(ENDPOINT_MAP.mcpReleaseEpic).toEqual({ route: 'mcp/v1/epics/{id}/release', method: 'POST' });
      const { EPIC_TOOLS } = await import('../tools/epics.js');
      const props = EPIC_TOOLS.find((t) => t.name === 'manage_epic').inputSchema.properties;
      expect(props.action.enum).toContain('release');
      expect(props.kind.enum).toEqual(['alpha', 'beta', 'rc', 'ga']);
      expect(props.newCandidate.type).toBe('boolean');
    });

    // T:4431 (E-366): milestones are named, not numbered.
    it('releases a named milestone: no version, the candidate on a chosen deliverable', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ milestone: { id: 'm3', name: 'Push' }, candidate: { versionLabel: '0.6.0-rc.1' } });
      await manageEpic({ action: 'release', epicId: 'e3', deliverable: 'desktop' });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpReleaseEpic', { id: 'e3', deliverable: 'desktop' });
    });

    it('tells the agent the milestone is named after the epic and the version is optional', async () => {
      const { EPIC_TOOLS } = await import('../tools/epics.js');
      const tool = EPIC_TOOLS.find((t) => t.name === 'manage_epic');
      const props = tool.inputSchema.properties;
      expect(props.action.description).toMatch(/milestone named after it/);
      expect(props.action.description).toMatch(/deliverable's own next version/);
      expect(props.name.description).toMatch(/epic's title/);
      expect(props.version.description).toMatch(/usually omit/);
      expect(props.deliverable.type).toBe('string');
    });
  });

  it('describes the comment kinds on the tool itself', async () => {
    const { EPIC_TOOLS } = await import('../tools/epics.js');
    const add = EPIC_TOOLS.find((t) => t.name === 'add_epic_comment');
    expect(add.inputSchema.properties.kind.enum).toEqual(['comment', 'question', 'objection', 'alternative']);
    expect(add.inputSchema.properties.resolvesParent.type).toBe('boolean');
    const list = EPIC_TOOLS.find((t) => t.name === 'list_epic_comments');
    expect(list.inputSchema.properties.open.type).toBe('boolean');
  });
});

describe('getEpicActivity (E-259 #2746)', () => {
  it('waits for news when asked, never longer than the API allows (#2748)', async () => {
    const { getEpicActivity } = await import('../handlers/epics.js');
    mockCallEzmodoAPI.mockResolvedValueOnce({ activity: {} });
    await getEpicActivity({ epicId: 'e1', waitSeconds: 90.7 });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpGetEpicActivity', { epicId: 'e1', waitSeconds: 25 });

    mockCallEzmodoAPI.mockResolvedValueOnce({ activity: {} });
    await getEpicActivity({ epicId: 'e1', waitSeconds: 0 });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpGetEpicActivity', { epicId: 'e1' });
  });

  it('asks for what changed since the last look, and marks it seen by default', async () => {
    const { getEpicActivity } = await import('../handlers/epics.js');
    mockCallEzmodoAPI.mockResolvedValueOnce({ activity: { summary: ['Nothing has changed since you last looked.'] } });
    await getEpicActivity({ epicId: 'e1' });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpGetEpicActivity', { epicId: 'e1' });
  });

  it('passes since and markSeen:false through', async () => {
    const { getEpicActivity } = await import('../handlers/epics.js');
    mockCallEzmodoAPI.mockResolvedValueOnce({ activity: {} });
    await getEpicActivity({ epicId: 'e1', since: '2026-09-19T14:00:00Z', markSeen: false });
    expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpGetEpicActivity', {
      epicId: 'e1', since: '2026-09-19T14:00:00Z', markSeen: 'false',
    });
  });
});

// Proposals (E-259 #2745): how someone who cannot save a plan asks for a
// change, and how the owner answers it change by change.
describe('plan proposals (E-259 #2745)', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  {
    it('sends the plan you want, and the server works out the changes', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({
        proposal: { id: 'prop-1', status: 'open', ops: [{ id: 'o1', sentence: 'Add task: Export to CSV' }] },
        summary: 'Add task: Export to CSV',
      });

      const result = await managePlanProposal({
        action: 'propose',
        epicId: 'epic-1',
        plan: { notes: 'Ship it', proposedTasks: [{ id: 't1', title: 'Export to CSV' }] },
        rationale: 'People asked to read the plan elsewhere',
      });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpProposePlanChange', expect.objectContaining({
        epicId: 'epic-1',
        rationale: 'People asked to read the plan elsewhere',
      }));
      expect(result.proposal.status).toBe('open');
      expect(result.summary).toBe('Add task: Export to CSV');
    });

    it('refuses to propose nothing', async () => {
      await expect(managePlanProposal({ action: 'propose', epicId: 'epic-1' }))
        .rejects.toThrow(/plan you want/);
      expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
    });

    it('accepts and rejects individual changes by their op id', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ proposal: { status: 'partly_accepted' }, revision: 5 });

      const result = await managePlanProposal({
        action: 'review',
        proposalId: 'prop-1',
        accept: ['o1'],
        reject: ['o2'],
        note: 'Good idea, but the goal stays',
      });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpReviewPlanProposal', {
        proposalId: 'prop-1',
        accept: ['o1'],
        reject: ['o2'],
        note: 'Good idea, but the goal stays',
      });
      expect(result.proposal.status).toBe('partly_accepted');
    });

    it('will not review without saying what you are taking', async () => {
      await expect(managePlanProposal({ action: 'review', proposalId: 'prop-1' }))
        .rejects.toThrow(/which changes/);
      expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
    });

    it('takes a proposal back', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ proposal: { status: 'withdrawn' } });

      await managePlanProposal({ action: 'withdraw', proposalId: 'prop-1' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpReviewPlanProposal', {
        proposalId: 'prop-1',
        withdraw: true,
      });
    });

    it('names the actions it knows when given one it does not', async () => {
      await expect(managePlanProposal({ action: 'merge', proposalId: 'prop-1' }))
        .rejects.toThrow(/propose, list, get, review or withdraw/);
    });
  }
});

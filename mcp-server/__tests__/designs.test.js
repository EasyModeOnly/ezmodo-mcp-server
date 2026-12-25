import { jest } from '@jest/globals';

// Mock the http client
const mockCallEzmodoAPI = jest.fn();
jest.unstable_mockModule('../lib/http-client.js', () => ({
  callEzmodoAPI: mockCallEzmodoAPI,
}));

// The file layer has its own tests (design-files.test.js). Here it reports
// "no .ezmodo directory" unless a test says otherwise, so nothing is written
// into the real checkout.
const mockWriteDesignFiles = jest.fn(async () => null);
const mockReadDesignFiles = jest.fn();
const mockRecordPushed = jest.fn();
const mockSetAsideAndRefresh = jest.fn();
jest.unstable_mockModule('../lib/design-files.js', () => ({
  writeDesignFiles: mockWriteDesignFiles,
  readDesignFiles: mockReadDesignFiles,
  recordPushed: mockRecordPushed,
  setAsideAndRefresh: mockSetAsideAndRefresh,
}));

const mockBuildDesignUrl = jest.fn(async (d) => (d?.organizationId === 'org-1' ? `https://ezmodo.test/emo/designs/${d.slug || d.id}` : null));
jest.unstable_mockModule('../lib/web-url.js', () => ({
  buildDesignUrl: mockBuildDesignUrl,
}));

// This checkout's project (#3676); undefined unless a test sets one, so the
// real .ezmodo/config.json never leaks in.
const mockLocalProjectFor = jest.fn(async () => undefined);
jest.unstable_mockModule('../lib/local-project.js', () => ({
  localProjectFor: mockLocalProjectFor,
}));

// The working directory relative to the git root (E-328); undefined unless a
// test sets one, so the real checkout's cwd never leaks in.
const mockLocalRepoPath = jest.fn(() => undefined);
jest.unstable_mockModule('../lib/local-repo-path.js', () => ({
  localRepoPath: mockLocalRepoPath,
}));

const { manageDesign, getDesign, listDesigns, getDesignSystem, MAX_DESIGN_IDS } = await import('../handlers/designs.js');

describe('Design Operations', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('manageDesign', () => {
    it('should create a design', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ design: { id: 'des-1', kind: 'theme' } });

      const params = { organizationId: 'org-1', title: 'House Theme', kind: 'theme', html: '<div/>' };
      const result = await manageDesign({ action: 'create', ...params });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpCreateDesign', params);
      expect(result.design.id).toBe('des-1');
    });

    it('defaults a create to this checkout\'s project (#3676)', async () => {
      mockLocalProjectFor.mockResolvedValueOnce('proj-local');
      mockCallEzmodoAPI.mockResolvedValueOnce({ design: { id: 'des-2' } });

      await manageDesign({ action: 'create', organizationId: 'org-1', name: 'Card', kind: 'component' });

      expect(mockLocalProjectFor).toHaveBeenCalledWith('org-1');
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpCreateDesign',
        expect.objectContaining({ projectId: 'proj-local' }));
    });

    it('keeps an explicit projectId over the checkout\'s', async () => {
      mockLocalProjectFor.mockResolvedValueOnce('proj-local');
      mockCallEzmodoAPI.mockResolvedValueOnce({ design: { id: 'des-3' } });

      await manageDesign({ action: 'create', organizationId: 'org-1', name: 'Card', kind: 'component', projectId: 'lib-1' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpCreateDesign',
        expect.objectContaining({ projectId: 'lib-1' }));
    });

    it('should update a design', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ design: { id: 'des-1' } });

      const params = { designId: 'des-1', title: 'Updated' };
      await manageDesign({ action: 'update', ...params });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpUpdateDesign', params);
    });

    it('should delete a design', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ success: true });

      await manageDesign({ action: 'delete', designId: 'des-1' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpDeleteDesign', { designId: 'des-1' });
    });

    it('should link an artifact to a design', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ success: true });

      await manageDesign({ action: 'link', designId: 'des-1', targetType: 'feature', targetId: 'feat-9' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpLinkDesign', {
        designId: 'des-1', targetType: 'feature', targetId: 'feat-9',
      });
    });

    it('should unlink an artifact from a design', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ success: true });

      await manageDesign({ action: 'unlink', designId: 'des-1', targetType: 'feature', targetId: 'feat-9' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpUnlinkDesign', {
        designId: 'des-1', targetType: 'feature', targetId: 'feat-9',
      });
    });

    it('should reject an unknown action', async () => {
      await expect(manageDesign({ action: 'frobnicate' })).rejects.toThrow(/Unknown action/);
    });
  });

  describe('webUrl (#3490)', () => {
    it('is set on create, from the slug', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ design: { id: 'des-1', slug: 'hero', organizationId: 'org-1' } });
      const result = await manageDesign({ action: 'create', organizationId: 'org-1', name: 'Hero' });
      expect(result.design.webUrl).toBe('https://ezmodo.test/emo/designs/hero');
    });

    it('is set on update', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ design: { id: 'des-1', slug: 'hero-2', organizationId: 'org-1' } });
      const result = await manageDesign({ action: 'update', designId: 'des-1', slug: 'hero-2' });
      expect(result.design.webUrl).toBe('https://ezmodo.test/emo/designs/hero-2');
    });

    it('is set on a single and a batch get_design', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ design: { id: 'des-1', slug: 'hero', organizationId: 'org-1', html: '<b/>' } });
      const single = await getDesign({ designId: 'des-1' });
      expect(single.design.webUrl).toBe('https://ezmodo.test/emo/designs/hero');

      mockCallEzmodoAPI
        .mockResolvedValueOnce({ design: { id: 'des-1', slug: 'hero', organizationId: 'org-1' } })
        .mockResolvedValueOnce({ design: { id: 'des-2', organizationId: 'org-1' } });
      const batch = await getDesign({ designIds: ['des-1', 'des-2'] });
      expect(batch.designs.map((d) => d.webUrl)).toEqual([
        'https://ezmodo.test/emo/designs/hero',
        'https://ezmodo.test/emo/designs/des-2',
      ]);
    });

    it('is left off when none can be built', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ design: { id: 'des-9', slug: 'x', organizationId: 'org-other' } });
      const result = await getDesign({ designId: 'des-9' });
      expect(result.design).not.toHaveProperty('webUrl');
    });

    it('asks for the approval history with includeApprovalHistory (T:4987)', async () => {
      const approvalHistory = { designId: 'des-1', changes: [{ from: 'waiting', to: 'approved' }], hasMore: false };
      mockCallEzmodoAPI.mockResolvedValueOnce({ design: { id: 'des-1', slug: 'hero', organizationId: 'org-1' }, approvalHistory });
      const result = await getDesign({ designId: 'des-1', includeApprovalHistory: true, inline: true });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpGetDesign', { designId: 'des-1', includeApprovalHistory: true });
      expect(result.approvalHistory).toEqual(approvalHistory);
    });

    it('passes organizationId through so designId can be a slug', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ design: { id: 'des-1', slug: 'hero', organizationId: 'org-1' } });
      await getDesign({ designId: 'hero', organizationId: 'org-1' });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpGetDesign', { designId: 'hero', organizationId: 'org-1' });
    });
  });

  describe('local files (E-279 #3051)', () => {
    const full = { id: 'des-1', name: 'Button', html: '<b/>', css: '.b{}', description: 'notes', updatedAt: 'v1' };

    it('returns metadata and paths instead of content when the design was written locally', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ design: full });
      mockWriteDesignFiles.mockResolvedValueOnce({ dir: '/p/.ezmodo/designs/button', files: { html: '/p/.ezmodo/designs/button/index.html' } });

      const result = await getDesign({ designId: 'des-1' });

      expect(result.design.html).toBeUndefined();
      expect(result.design.css).toBeUndefined();
      expect(result.design.size).toBe(8);
      expect(result.localDir).toBe('/p/.ezmodo/designs/button');
      expect(result.message).toMatch(/fromFiles:true/);
    });

    it('returns content inline when asked, without writing', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ design: full });

      const result = await getDesign({ designId: 'des-1', inline: true });

      expect(mockWriteDesignFiles).not.toHaveBeenCalled();
      expect(result.design.html).toBe('<b/>');
    });

    it('says so when local edits were not overwritten', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ design: full });
      mockWriteDesignFiles.mockResolvedValueOnce({ dir: '/d', files: {}, localChanges: ['html'] });

      const result = await getDesign({ designId: 'des-1' });

      expect(result.localChanges).toEqual(['html']);
      expect(result.message).toMatch(/NOT overwritten/);
    });

    it('pushes only the edited fields, conditional on the downloaded version', async () => {
      mockReadDesignFiles.mockResolvedValueOnce({
        dir: '/d', meta: { updatedAt: 'v1', hashes: {} }, changed: ['html'],
        fields: { html: '<i/>', css: '.b{}', description: 'notes' },
      });
      mockCallEzmodoAPI.mockResolvedValueOnce({ design: { id: 'des-1', updatedAt: 'v2' } });

      const result = await manageDesign({ action: 'update', designId: 'des-1', fromFiles: true });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpUpdateDesign', {
        designId: 'des-1', html: '<i/>', expectedUpdatedAt: 'v1',
      });
      expect(mockRecordPushed).toHaveBeenCalledWith('/d', expect.anything(), expect.anything(), 'v2');
      expect(result.pushed).toEqual(['html']);
    });

    it('on a conflict, refreshes the files and keeps the agent\'s version aside', async () => {
      mockReadDesignFiles.mockResolvedValueOnce({
        dir: '/d', meta: { updatedAt: 'v1' }, changed: ['css'], fields: { css: '.x{}' },
      });
      const conflict = Object.assign(new Error('design des-1 changed since you read it'), { status: 409 });
      mockCallEzmodoAPI
        .mockRejectedValueOnce(conflict)
        .mockResolvedValueOnce({ design: { id: 'des-1', updatedAt: 'v3' } });
      mockSetAsideAndRefresh.mockResolvedValueOnce({ css: '/d/styles.mine.css' });

      await expect(manageDesign({ action: 'update', designId: 'des-1', fromFiles: true }))
        .rejects.toThrow(/styles\.mine\.css.*Reapply/);
      expect(mockSetAsideAndRefresh).toHaveBeenCalledWith('/d', { id: 'des-1', updatedAt: 'v3' });
      expect(mockRecordPushed).not.toHaveBeenCalled();
    });

    it('refuses fromFiles combined with content or edits', async () => {
      await expect(manageDesign({ action: 'update', designId: 'des-1', fromFiles: true, html: '<b/>' }))
        .rejects.toThrow(/do not also send html/);
    });

    it('reports nothing to push without calling the API', async () => {
      mockReadDesignFiles.mockResolvedValueOnce({ dir: '/d', meta: { updatedAt: 'v1' }, changed: [], fields: {} });

      const result = await manageDesign({ action: 'update', designId: 'des-1', fromFiles: true });

      expect(result.message).toMatch(/No local changes/);
      expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
    });
  });

  describe('getDesign', () => {
    it('fetches several designs in full, in the order asked, deduplicated', async () => {
      mockCallEzmodoAPI
        .mockResolvedValueOnce({ design: { id: 'des-2' } })
        .mockResolvedValueOnce({ design: { id: 'des-1' } });

      const result = await getDesign({ designIds: ['des-2', 'des-1', 'des-2'] });

      expect(mockCallEzmodoAPI).toHaveBeenCalledTimes(2);
      expect(mockCallEzmodoAPI).toHaveBeenNthCalledWith(1, 'mcpGetDesign', { designId: 'des-2' });
      expect(result.designs.map((d) => d.id)).toEqual(['des-2', 'des-1']);
    });

    it('refuses a batch over the cap rather than rebuilding the whole payload', async () => {
      const ids = Array.from({ length: MAX_DESIGN_IDS + 1 }, (_, i) => `des-${i}`);
      await expect(getDesign({ designIds: ids })).rejects.toThrow(/at most 10/);
      expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
    });

    it('passes includeContent through on a linked lookup', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ designs: [] });

      await getDesign({ linkedType: 'feature', linkedId: 'feat-1', includeContent: true });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListDesigns', {
        linkedType: 'feature', linkedId: 'feat-1', includeContent: true,
      });
    });

    it('should do a single lookup by id', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ design: { id: 'des-1' } });

      await getDesign({ designId: 'des-1' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpGetDesign', { designId: 'des-1' });
    });

    it('should include links on a single lookup', async () => {
      mockCallEzmodoAPI
        .mockResolvedValueOnce({ design: { id: 'des-1' } })
        .mockResolvedValueOnce({ links: [{ targetType: 'feature', targetId: 'feat-9' }] });

      const result = await getDesign({ designId: 'des-1', includeLinks: true });

      expect(mockCallEzmodoAPI).toHaveBeenNthCalledWith(1, 'mcpGetDesign', { designId: 'des-1' });
      expect(mockCallEzmodoAPI).toHaveBeenNthCalledWith(2, 'mcpListDesignLinks', { designId: 'des-1' });
      expect(result.links).toHaveLength(1);
    });

    it('should list designs linked to an entity', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ designs: [] });

      await getDesign({ linkedType: 'feature', linkedId: 'feat-9' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListDesigns', {
        linkedType: 'feature', linkedId: 'feat-9',
      });
    });

    it('should pass org/project/kind/status/limit through on a linked lookup', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ designs: [] });

      await getDesign({
        linkedType: 'feature',
        linkedId: 'feat-9',
        organizationId: 'org-1',
        projectId: 'proj-1',
        kind: 'component',
        status: 'active',
        limit: 5,
      });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListDesigns', {
        linkedType: 'feature',
        linkedId: 'feat-9',
        organizationId: 'org-1',
        projectId: 'proj-1',
        kind: 'component',
        status: 'active',
        limit: 5,
      });
    });

    it('should fall back to list mode when no designId/linked entity', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ designs: [] });

      await getDesign({ organizationId: 'org-1', kind: 'page' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListDesigns', {
        organizationId: 'org-1', kind: 'page',
      });
    });
  });

  describe('listDesigns', () => {
    it('should pass organizationId/projectId/kind/status/includeOrgWide/limit through', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ designs: [] });

      await listDesigns({
        organizationId: 'org-1',
        projectId: 'proj-1',
        kind: 'theme',
        status: 'active',
        includeOrgWide: true,
        limit: 10,
      });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListDesigns', {
        organizationId: 'org-1',
        projectId: 'proj-1',
        kind: 'theme',
        status: 'active',
        includeOrgWide: true,
        limit: 10,
      });
    });

    it('passes paging, search, theme, source and sort, and joins statuses (#3815)', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ designs: [], total: 0, hasMore: false });

      await listDesigns({
        organizationId: 'org-1',
        projectId: 'proj-1',
        statuses: ['active', 'draft'],
        search: 'button',
        theme: 'any',
        source: 'library',
        sortBy: 'name',
        sortDir: 'asc',
        limit: 25,
        offset: 50,
      });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListDesigns', {
        organizationId: 'org-1',
        projectId: 'proj-1',
        status: 'active,draft',
        search: 'button',
        theme: 'any',
        source: 'library',
        sortBy: 'name',
        sortDir: 'asc',
        limit: 25,
        offset: 50,
      });
    });

    it('joins linkedTo refs into one parameter (T:4947)', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ designs: [], total: 0, hasMore: false });

      await listDesigns({ organizationId: 'org-1', projectId: 'proj-1', linkedTo: ['T:42', 'web/F:3'] });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListDesigns', {
        organizationId: 'org-1',
        projectId: 'proj-1',
        linkedTo: 'T:42,web/F:3',
      });

      mockCallEzmodoAPI.mockResolvedValueOnce({ designs: [] });
      await listDesigns({ organizationId: 'org-1', linkedTo: [] });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpListDesigns', { organizationId: 'org-1' });
    });

    it('joins notLinkedTo types into one parameter (T:4989)', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ designs: [], total: 0, hasMore: false });
      await listDesigns({ organizationId: 'org-1', notLinkedTo: ['feature', 'epic'] });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListDesigns', {
        organizationId: 'org-1',
        notLinkedTo: 'feature,epic',
      });

      mockCallEzmodoAPI.mockResolvedValueOnce({ designs: [] });
      await listDesigns({ organizationId: 'org-1', notLinkedTo: [] });
      expect(mockCallEzmodoAPI).toHaveBeenLastCalledWith('mcpListDesigns', { organizationId: 'org-1' });
    });

    it('asks for family rows with unit:"family" (T:4974)', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ designs: [], unit: 'family', total: 0 });

      await listDesigns({ organizationId: 'org-1', projectId: 'proj-1', unit: 'family', search: 'button' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListDesigns', {
        organizationId: 'org-1',
        projectId: 'proj-1',
        search: 'button',
        unit: 'family',
      });
    });

    it('pages a family\'s members with membersOf, keeping the filters (T:4974)', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ members: [], total: 0, hasMore: false });

      await listDesigns({
        organizationId: 'org-1', projectId: 'proj-1', membersOf: 'des-1', search: 'button',
        matchOnly: true, limit: 12, offset: 12, unit: 'family', includeContent: true,
      });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListDesignMembers', {
        organizationId: 'org-1',
        projectId: 'proj-1',
        designId: 'des-1',
        search: 'button',
        matchOnly: true,
        limit: 12,
        offset: 12,
      });
    });

    it('should omit unspecified filters', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ designs: [] });

      await listDesigns({ organizationId: 'org-1' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListDesigns', { organizationId: 'org-1' });
    });
  });

  describe('getDesignSystem', () => {
    it('scopes to this checkout\'s project when none is given (#3676)', async () => {
      mockLocalProjectFor.mockResolvedValueOnce('proj-local');
      mockCallEzmodoAPI.mockResolvedValueOnce({ theme: null, components: [] });

      await getDesignSystem({ organizationId: 'org-1' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpGetDesignSystem', {
        organizationId: 'org-1', projectId: 'proj-local',
      });
    });

    it('should pass organizationId and projectId through', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ theme: null, components: [] });

      await getDesignSystem({ organizationId: 'org-1', projectId: 'proj-1' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpGetDesignSystem', {
        organizationId: 'org-1', projectId: 'proj-1',
      });
    });

    it('should omit unspecified args', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ theme: null, components: [] });

      await getDesignSystem({ organizationId: 'org-1' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpGetDesignSystem', { organizationId: 'org-1' });
    });

    // E-328 #3694: the theme is picked by path.
    it('fills path from the working directory in a subdir of this checkout', async () => {
      mockLocalProjectFor.mockResolvedValueOnce('proj-local');
      mockLocalRepoPath.mockReturnValueOnce('mobile/lib');
      mockCallEzmodoAPI.mockResolvedValueOnce({});

      await getDesignSystem({ organizationId: 'org-1' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpGetDesignSystem', {
        organizationId: 'org-1', projectId: 'proj-local', path: 'mobile/lib',
      });
    });

    it('sends no path at the repository root', async () => {
      mockLocalProjectFor.mockResolvedValueOnce('proj-local');
      mockLocalRepoPath.mockReturnValueOnce(undefined);
      mockCallEzmodoAPI.mockResolvedValueOnce({});

      await getDesignSystem({ organizationId: 'org-1' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpGetDesignSystem', {
        organizationId: 'org-1', projectId: 'proj-local',
      });
    });

    it('sends no path outside a checkout (the remote connector)', async () => {
      mockLocalRepoPath.mockReturnValue('should-not-be-read');
      mockCallEzmodoAPI.mockResolvedValueOnce({});

      await getDesignSystem({ organizationId: 'org-1', projectId: 'proj-1' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpGetDesignSystem', {
        organizationId: 'org-1', projectId: 'proj-1',
      });
      mockLocalRepoPath.mockReset();
      mockLocalRepoPath.mockImplementation(() => undefined);
    });

    it('never fills a path for another project than this checkout\'s', async () => {
      mockLocalProjectFor.mockResolvedValueOnce('proj-local');
      mockLocalRepoPath.mockReturnValueOnce('web/src');
      mockCallEzmodoAPI.mockResolvedValueOnce({});

      await getDesignSystem({ organizationId: 'org-1', projectId: 'proj-other' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpGetDesignSystem', {
        organizationId: 'org-1', projectId: 'proj-other',
      });
    });

    it('an explicit path wins over the working directory', async () => {
      mockLocalProjectFor.mockResolvedValueOnce('proj-local');
      mockLocalRepoPath.mockReturnValueOnce('mobile');
      mockCallEzmodoAPI.mockResolvedValueOnce({});

      await getDesignSystem({ organizationId: 'org-1', path: 'web/src/components/marketing/hero.tsx' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpGetDesignSystem', {
        organizationId: 'org-1', projectId: 'proj-local', path: 'web/src/components/marketing/hero.tsx',
      });
    });
  });

  describe('manage_design action:"paths" (E-328)', () => {
    it('sends designId, mode and paths, defaulting to add', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ designId: 'd1', paths: ['mobile'] });

      const result = await manageDesign({ action: 'paths', designId: 'd1', paths: ['mobile/'] });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpSetThemePaths', { designId: 'd1', mode: 'add', paths: ['mobile/'] });
      expect(result.paths).toEqual(['mobile']);
    });

    it('passes pathsMode through', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ designId: 'd1', paths: [] });

      await manageDesign({ action: 'paths', designId: 'd1', paths: [], pathsMode: 'replace' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpSetThemePaths', { designId: 'd1', mode: 'replace', paths: [] });
    });

    it('refuses a call without designId or paths', async () => {
      await expect(manageDesign({ action: 'paths', paths: ['x'] })).rejects.toThrow('designId');
      await expect(manageDesign({ action: 'paths', designId: 'd1' })).rejects.toThrow('paths');
      expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
    });
  });

  describe('approval (T:4945)', () => {
    it('set_approval sends the state and note', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ designId: 'd1', approval: { state: 'approved', source: 'manual' } });

      const result = await manageDesign({ action: 'set_approval', designId: 'd1', approval: 'approved', note: 'On the call' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpSetDesignApproval', { designId: 'd1', state: 'approved', note: 'On the call' });
      expect(result.approval.state).toBe('approved');
    });

    it('set_approval sends the version that was read (T:5257)', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ designId: 'd1', approval: { state: 'approved' } });
      await manageDesign({ action: 'set_approval', designId: 'd1', approval: 'approved', expectedUpdatedAt: '2026-12-25T10:00:00.123456Z' });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpSetDesignApproval', {
        designId: 'd1', state: 'approved', expectedUpdatedAt: '2026-12-25T10:00:00.123456Z',
      });
    });

    it('set_approval clears with none and needs designId and approval', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ designId: 'd1', approval: null });
      await manageDesign({ action: 'set_approval', designId: 'd1', approval: 'none' });
      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpSetDesignApproval', { designId: 'd1', state: 'none' });

      mockCallEzmodoAPI.mockClear();
      await expect(manageDesign({ action: 'set_approval', approval: 'approved' })).rejects.toThrow('designId');
      await expect(manageDesign({ action: 'set_approval', designId: 'd1' })).rejects.toThrow('approval');
      expect(mockCallEzmodoAPI).not.toHaveBeenCalled();
    });

    it('list_designs passes the approval filter comma-separated', async () => {
      mockCallEzmodoAPI.mockResolvedValueOnce({ designs: [] });

      await listDesigns({ organizationId: 'org-1', approval: ['waiting', 'none'], sortBy: 'approvalAskedAt' });

      expect(mockCallEzmodoAPI).toHaveBeenCalledWith('mcpListDesigns', expect.objectContaining({
        organizationId: 'org-1', approval: 'waiting,none', sortBy: 'approvalAskedAt',
      }));
    });
  });
});

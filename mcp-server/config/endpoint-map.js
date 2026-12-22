/**
 * Endpoint Mapping: Cloud Functions → Go API
 * Maps Cloud Functions endpoint names to Go API routes and HTTP methods
 *
 * Unified Hierarchy (Phase 6 - Simplified Data Model):
 * - Projects - long-lived containers (primary)
 * - Epics - related tasks grouped (project-scoped milestones)
 */

export const ENDPOINT_MAP = {
  // Organizations
  'mcpListOrganizations': { route: 'mcp/v1/organizations', method: 'GET' },
  'mcpGetDefaultOrganization': { route: 'mcp/v1/organizations/default', method: 'GET' },
  // Workspace audit log, owners and admins (E-378 T:4892).
  'mcpGetAuditLog': { route: 'mcp/v1/audit-log', method: 'GET' },

  // Projects (primary)
  'mcpListProjects': { route: 'mcp/v1/projects', method: 'GET' },
  'mcpSearchProjects': { route: 'mcp/v1/projects/search', method: 'POST' },
  'mcpGetProjectContext': { route: 'mcp/v1/projects/context', method: 'GET' },
  'mcpCreateProject': { route: 'mcp/v1/projects', method: 'POST' },
  'mcpUpdateProject': { route: 'mcp/v1/projects', method: 'PUT' },
  'mcpGenerateProjectHowItWorks': { route: 'mcp/v1/projects/generate-how-it-works', method: 'POST' },
  'mcpApplyProjectHowItWorks': { route: 'mcp/v1/projects/apply-how-it-works', method: 'POST' },
  'mcpProjectHowItWorksContext': { route: 'mcp/v1/projects/how-it-works-context', method: 'GET' },

  // Epics (project-scoped milestones)
  'mcpCreateEpic': { route: 'mcp/v1/epics', method: 'POST' },
  'mcpCreateEpicWithTasks': { route: 'mcp/v1/epics/with-tasks', method: 'POST' },
  'mcpUpdateEpic': { route: 'mcp/v1/epics', method: 'PUT' },
  'mcpSearchEpics': { route: 'mcp/v1/epics/search', method: 'POST' },
  'mcpListEpics': { route: 'mcp/v1/epics', method: 'GET' },
  'mcpGetEpic': { route: 'mcp/v1/epics/by-id', method: 'GET' },
  // E-259: epic plan with revisions.
  'mcpGetEpicPlan': { route: 'mcp/v1/epics/plan', method: 'GET' },
  'mcpUpdateEpicPlan': { route: 'mcp/v1/epics/plan', method: 'PUT' },
  'mcpListEpicComments': { route: 'mcp/v1/epics/comments', method: 'GET' },
  // Catch me up (E-259 #2746).
  'mcpGetEpicActivity': { route: 'mcp/v1/epics/activity', method: 'GET' },
  // Plan proposals (E-259 #2745): suggest a change to a plan you cannot save.
  'mcpListPlanProposals': { route: 'mcp/v1/epics/proposals', method: 'GET' },
  'mcpProposePlanChange': { route: 'mcp/v1/epics/proposals', method: 'POST' },
  'mcpReviewPlanProposal': { route: 'mcp/v1/epics/proposals/review', method: 'POST' },
  'mcpAddEpicComment': { route: 'mcp/v1/epics/comments', method: 'POST' },
  // Editors (E-259 #2802): who the owner lets change the plan.
  'mcpManageEpicEditors': { route: 'mcp/v1/epics/editors', method: 'POST' },
  // E-237 #2382: the epic is the fifth consumer of the grounding engine.
  'mcpGenerateEpicHowItWorks': { route: 'mcp/v1/epics/generate-how-it-works', method: 'POST' },
  'mcpApplyEpicHowItWorks': { route: 'mcp/v1/epics/apply-how-it-works', method: 'POST' },
  'mcpEpicHowItWorksContext': { route: 'mcp/v1/epics/how-it-works-context', method: 'GET' },
  // Release this epic (E-262 #3067): milestone + epic + first candidate in
  // one call. {id} is the epic id.
  'mcpReleaseEpic': { route: 'mcp/v1/epics/{id}/release', method: 'POST' },
  // Move deferred work out (#3819). {id} is the epic id, or the milestone id or slug.
  'mcpMoveOutDeferredFromEpic': { route: 'mcp/v1/epics/{id}/deferred/move-out', method: 'POST' },
  'mcpMoveOutDeferredFromMilestone': { route: 'mcp/v1/milestones/{id}/deferred/move-out', method: 'POST' },

  // Tasks
  'mcpCreateTask': { route: 'mcp/v1/tasks', method: 'POST' },
  // Claims (E-259 #2747): manage_task action "claim" / "release".
  'mcpClaimTask': { route: 'mcp/v1/tasks/claim', method: 'POST' },
  // Suggested edits on someone else's claimed task (E-259 #2809).
  'mcpTaskSuggestedEdits': { route: 'mcp/v1/tasks/suggested-edits', method: 'POST' },
  'mcpBulkCreateTasks': { route: 'mcp/v1/tasks/bulk', method: 'POST' },
  'mcpUpdateTask': { route: 'mcp/v1/tasks', method: 'PUT' },
  'mcpCompleteTask': { route: 'mcp/v1/tasks/complete', method: 'POST' },
  'mcpDeferTask': { route: 'mcp/v1/tasks/defer', method: 'POST' },
  'mcpSearchTasks': { route: 'mcp/v1/tasks/search', method: 'POST' },
  'mcpSemanticTaskSearch': { route: 'mcp/v1/tasks/semantic-search', method: 'POST' },
  'mcpGetTask': { route: 'mcp/v1/tasks/by-id', method: 'GET' },
  'mcpAddTaskContext': { route: 'mcp/v1/tasks/context', method: 'POST' },
  'mcpLinkCommitToTask': { route: 'mcp/v1/tasks/link-commit', method: 'POST' },
  // Token usage from the agent's session logs (E:363 T:4209), uploaded from the hook's spool.
  'mcpRecordTokenUsage': { route: 'mcp/v1/tasks/token-usage', method: 'POST' },
  'mcpUnlinkCommitFromTask': { route: 'mcp/v1/tasks/unlink-commit', method: 'POST' },
  'mcpGetTaskCommits': { route: 'mcp/v1/tasks/commits', method: 'GET' },
  // Review queue (E-302 #3444), read-only. Deciding is deliberately not here.
  'mcpListReviewQueue': { route: 'mcp/v1/projects/{projectId}/review-queue', method: 'GET' },
  // The caller's cross-project queue (E-336 #4008): list_review_queue without a projectId.
  'mcpListPersonReviewQueue': { route: 'mcp/v1/review-queue', method: 'GET' },
  'mcpGenerateTaskHowItWorks': { route: 'mcp/v1/tasks/generate-how-it-works', method: 'POST' },
  'mcpApplyTaskHowItWorks': { route: 'mcp/v1/tasks/apply-how-it-works', method: 'POST' },
  'mcpTaskHowItWorksContext': { route: 'mcp/v1/tasks/how-it-works-context', method: 'GET' },

  // Watching / subscriptions and the notification inbox (E-41)
  'mcpManageWatch': { route: 'mcp/v1/watch', method: 'POST' },
  'mcpListWatched': { route: 'mcp/v1/watching', method: 'GET' },
  'mcpListNotifications': { route: 'mcp/v1/notifications', method: 'GET' },

  // Public issue tracker (E-238 #2390). Same paths as the web app's REST
  // routes; {projectId}, {number} and {feedbackId} are filled from the data.
  'mcpListPublicIssues': { route: 'mcp/v1/projects/{projectId}/issues', method: 'GET' },
  'mcpCreatePublicIssue': { route: 'mcp/v1/projects/{projectId}/issues', method: 'POST' },
  'mcpGetPublicIssue': { route: 'mcp/v1/projects/{projectId}/issues/{number}', method: 'GET' },
  'mcpUpdatePublicIssue': { route: 'mcp/v1/projects/{projectId}/issues/{number}', method: 'PATCH' },
  'mcpPublishPublicIssue': { route: 'mcp/v1/projects/{projectId}/issues/{number}/publish', method: 'POST' },
  'mcpHidePublicIssue': { route: 'mcp/v1/projects/{projectId}/issues/{number}/hide', method: 'POST' },
  'mcpMergePublicIssue': { route: 'mcp/v1/projects/{projectId}/issues/{number}/merge', method: 'POST' },
  'mcpResumePublicIssueAutoStatus': {
    route: 'mcp/v1/projects/{projectId}/issues/{number}/resume-auto-status', method: 'POST',
  },
  'mcpListIssueIntake': { route: 'mcp/v1/projects/{projectId}/intake', method: 'GET' },
  'mcpPublishIssueIntake': { route: 'mcp/v1/projects/{projectId}/intake/{feedbackId}/publish', method: 'POST' },
  'mcpRejectIssueIntake': { route: 'mcp/v1/projects/{projectId}/intake/{feedbackId}/reject', method: 'POST' },
  'mcpConvertIssueIntake': { route: 'mcp/v1/projects/{projectId}/intake/{feedbackId}/convert', method: 'POST' },

  // Public changelog (#3219). Same paths as the web app's REST routes, except
  // that the list leaves out bodies and GET .../{entryId} is MCP-only.
  'mcpListChangelog': { route: 'mcp/v1/projects/{projectId}/changelog', method: 'GET' },
  'mcpGetChangelogEntry': { route: 'mcp/v1/projects/{projectId}/changelog/{entryId}', method: 'GET' },
  'mcpDraftChangelogEntry': { route: 'mcp/v1/projects/{projectId}/changelog/{milestoneId}/draft', method: 'POST' },
  'mcpUpdateChangelogEntry': { route: 'mcp/v1/projects/{projectId}/changelog/{entryId}', method: 'PATCH' },
  'mcpPublishChangelogEntry': { route: 'mcp/v1/projects/{projectId}/changelog/{entryId}/publish', method: 'POST' },
  'mcpUnpublishChangelogEntry': {
    route: 'mcp/v1/projects/{projectId}/changelog/{entryId}/unpublish', method: 'POST',
  },

  // The rest of the public tracker's maintainer side (#3233). Same paths as
  // the web app's REST routes; the API reuses the REST handlers' project gate.
  // Roadmap
  'mcpListRoadmapItems': { route: 'mcp/v1/projects/{projectId}/roadmap-items', method: 'GET' },
  'mcpCreateRoadmapItem': { route: 'mcp/v1/projects/{projectId}/roadmap-items', method: 'POST' },
  'mcpReorderRoadmapItems': { route: 'mcp/v1/projects/{projectId}/roadmap-items/reorder', method: 'POST' },
  'mcpUpdateRoadmapItem': { route: 'mcp/v1/projects/{projectId}/roadmap-items/{itemId}', method: 'PATCH' },
  'mcpDeleteRoadmapItem': { route: 'mcp/v1/projects/{projectId}/roadmap-items/{itemId}', method: 'DELETE' },
  'mcpShipRoadmapItem': { route: 'mcp/v1/projects/{projectId}/roadmap-items/{itemId}/ship', method: 'POST' },
  'mcpLinkRoadmapIssue': {
    route: 'mcp/v1/projects/{projectId}/roadmap-items/{itemId}/issues/{number}', method: 'POST',
  },
  'mcpUnlinkRoadmapIssue': {
    route: 'mcp/v1/projects/{projectId}/roadmap-items/{itemId}/issues/{number}', method: 'DELETE',
  },
  // Public settings (openness)
  'mcpGetPublicSettings': { route: 'mcp/v1/projects/{projectId}/public-settings', method: 'GET' },
  'mcpUpdatePublicSettings': { route: 'mcp/v1/projects/{projectId}/public-settings', method: 'PUT' },
  // Moderation
  'mcpListParticipants': { route: 'mcp/v1/projects/{projectId}/participants', method: 'GET' },
  'mcpSetParticipantTrust': { route: 'mcp/v1/projects/{projectId}/participants/{userId}', method: 'PUT' },
  'mcpListModerationQueue': { route: 'mcp/v1/projects/{projectId}/issue-comments', method: 'GET' },
  'mcpApproveIssueComment': {
    route: 'mcp/v1/projects/{projectId}/issue-comments/{commentId}/approve', method: 'POST',
  },
  'mcpHideIssueComment': { route: 'mcp/v1/projects/{projectId}/issue-comments/{commentId}/hide', method: 'POST' },
  'mcpBlockCommentAuthor': {
    route: 'mcp/v1/projects/{projectId}/issue-comments/{commentId}/block-author', method: 'POST',
  },
  'mcpListIssueComments': { route: 'mcp/v1/projects/{projectId}/issues/{number}/comments', method: 'GET' },
  'mcpReplyToIssue': { route: 'mcp/v1/projects/{projectId}/issues/{number}/comments', method: 'POST' },
  'mcpLockIssue': { route: 'mcp/v1/projects/{projectId}/issues/{number}/lock', method: 'POST' },
  'mcpUnlockIssue': { route: 'mcp/v1/projects/{projectId}/issues/{number}/unlock', method: 'POST' },
  // Security reports (admin only)
  'mcpListSecurityReports': { route: 'mcp/v1/projects/{projectId}/security-reports', method: 'GET' },
  'mcpSetSecurityReportStatus': {
    route: 'mcp/v1/projects/{projectId}/security-reports/{feedbackId}/status', method: 'POST',
  },
  // GitHub sync and import (reads and conflict resolution only)
  'mcpListGitHubSyncs': { route: 'mcp/v1/projects/{projectId}/github-syncs', method: 'GET' },
  'mcpGetGitHubSyncHealth': { route: 'mcp/v1/projects/{projectId}/github-syncs/{syncId}/health', method: 'GET' },
  'mcpResolveGitHubSyncConflict': {
    route: 'mcp/v1/projects/{projectId}/github-syncs/{syncId}/conflicts/{conflictId}/resolve', method: 'POST',
  },
  'mcpGetGitHubImportStatus': { route: 'mcp/v1/projects/{projectId}/github-import/status', method: 'GET' },

  // Documentation
  'mcpGetDocumentation': { route: 'mcp/v1/documents', method: 'GET' },
  'mcpGetDocument': { route: 'mcp/v1/documents/by-id', method: 'GET' },
  // Pinned docs, summaries only: the knowledge index's key docs (E:363 T:4213)
  'mcpListPinnedDocuments': { route: 'mcp/v1/documents/pinned', method: 'GET' },
  // A folder's contents: filters, sort, keyset paging (E-343 #3958)
  'mcpListDocumentContents': { route: 'mcp/v1/documents/contents', method: 'GET' },
  'mcpCreateDocument': { route: 'mcp/v1/documents', method: 'POST' },
  'mcpUpdateDocument': { route: 'mcp/v1/documents', method: 'PUT' },
  // Org-scoped (project-less) document listing (E-195)
  'mcpListOrgDocuments': { route: 'mcp/v1/org-documents', method: 'GET' },

  // Document history (E-300). Versions are entries with ids, not numbers: the
  // old document-versions routes never existed (#3387).
  'mcpListDocumentHistory': { route: 'mcp/v1/document-history', method: 'GET' },
  'mcpGetDocumentHistoryEntry': { route: 'mcp/v1/document-history/entry', method: 'GET' },
  'mcpCreateDocumentHistoryEntry': { route: 'mcp/v1/document-history', method: 'POST' }, // manage_document create_version (#3572)
  'mcpDiffDocumentHistory': { route: 'mcp/v1/document-history/diff', method: 'GET' },
  'mcpRestoreDocumentHistory': { route: 'mcp/v1/document-history/restore', method: 'POST' },
  // Submit a document for review or withdraw it; there is no publish (E-304 #3454).
  'mcpReviewDocument': { route: 'mcp/v1/document-review', method: 'POST' },
  // Put a published document's working copy back to its published version (E-343 #3961)
  'mcpDiscardDocumentEdits': { route: 'mcp/v1/documents/discard-edits', method: 'POST' },
  // Place an image in a document (#3449): a signed upload URL, then the insert.
  'mcpDocumentImageUploadURL': { route: 'mcp/v1/documents/media/upload-url', method: 'POST' },
  'mcpInsertDocumentImage': { route: 'mcp/v1/documents/images', method: 'POST' },
  // Import Markdown files and zips of them as documents (#3456).
  'mcpImportDocuments': { route: 'mcp/v1/documents/import', method: 'POST' },
  'mcpExportDocument': { route: 'mcp/v1/documents/export', method: 'POST' },

  // Document Templates
  'mcpListDocumentTemplates': { route: 'mcp/v1/document-templates', method: 'GET' },
  'mcpGetDocumentTemplate': { route: 'mcp/v1/document-templates/by-id', method: 'GET' },
  'mcpCreateDocumentTemplate': { route: 'mcp/v1/document-templates', method: 'POST' },
  'mcpDeleteDocumentTemplate': { route: 'mcp/v1/document-templates', method: 'DELETE' },

  // Attachments (read/manage only — E-21 #158)
  'mcpListAttachments': { route: 'mcp/v1/attachments', method: 'GET' },
  'mcpGetAttachmentUrl': { route: 'mcp/v1/attachments/download-url', method: 'POST' },
  'mcpDeleteAttachment': { route: 'mcp/v1/attachments', method: 'DELETE' },
  // The Files tab over MCP (E:382 T:4935).
  'mcpListFileFolders': { route: 'mcp/v1/attachments/folders', method: 'GET' },
  'mcpCreateFileFolder': { route: 'mcp/v1/attachments/folders', method: 'POST' },
  'mcpUpdateFileFolder': { route: 'mcp/v1/attachments/folders', method: 'PUT' },
  'mcpDeleteFileFolder': { route: 'mcp/v1/attachments/folders', method: 'DELETE' },
  'mcpMoveAttachments': { route: 'mcp/v1/attachments/move', method: 'POST' },
  'mcpBulkDeleteAttachments': { route: 'mcp/v1/attachments/bulk-delete', method: 'POST' },
  'mcpAttachmentSummary': { route: 'mcp/v1/attachments/summary', method: 'GET' },

  // Document Folders
  'mcpListFolders': { route: 'mcp/v1/folders', method: 'GET' },
  'mcpGetFolderTree': { route: 'mcp/v1/folders/tree', method: 'GET' },
  'mcpCreateFolder': { route: 'mcp/v1/folders', method: 'POST' },
  'mcpUpdateFolder': { route: 'mcp/v1/folders', method: 'PUT' },
  'mcpMoveFolder': { route: 'mcp/v1/folders/move', method: 'POST' },
  'mcpDeleteFolder': { route: 'mcp/v1/folders', method: 'DELETE' },
  // Org reserved areas (Goals, Features, ADRs, How it works) — ensures + lists (E-195)
  'mcpGetOrgAreas': { route: 'mcp/v1/org-areas', method: 'GET' },

  // Goals
  'mcpCreateGoal': { route: 'mcp/v1/goals', method: 'POST' },
  'mcpGetGoal': { route: 'mcp/v1/goals/by-id', method: 'GET' },
  'mcpUpdateGoal': { route: 'mcp/v1/goals', method: 'PUT' },
  'mcpListGoals': { route: 'mcp/v1/goals', method: 'GET' },
  'mcpDeleteGoal': { route: 'mcp/v1/goals', method: 'DELETE' },
  'mcpGenerateGoalHowItWorks': { route: 'mcp/v1/goals/generate-how-it-works', method: 'POST' },
  'mcpApplyGoalHowItWorks': { route: 'mcp/v1/goals/apply-how-it-works', method: 'POST' },
  'mcpGoalHowItWorksContext': { route: 'mcp/v1/goals/how-it-works-context', method: 'GET' },

  // Tags (organization-scoped categorization)
  'mcpCreateTag': { route: 'mcp/v1/tags', method: 'POST' },
  'mcpListTags': { route: 'mcp/v1/tags', method: 'GET' },
  'mcpGetTag': { route: 'mcp/v1/tags/by-id', method: 'GET' },
  'mcpUpdateTag': { route: 'mcp/v1/tags', method: 'PUT' },
  'mcpDeleteTag': { route: 'mcp/v1/tags', method: 'DELETE' },
  'mcpMergeTags': { route: 'mcp/v1/tags/merge', method: 'POST' },
  'mcpBulkTagEntities': { route: 'mcp/v1/tags/bulk', method: 'POST' },
  'mcpFindEntitiesByTags': { route: 'mcp/v1/tags/find-entities', method: 'POST' },
  'mcpSuggestTags': { route: 'mcp/v1/tags/suggest', method: 'POST' }, // AI-powered semantic tag suggestions

  // Teams
  'mcpCreateTeam': { route: 'mcp/v1/teams', method: 'POST' },
  'mcpUpdateTeam': { route: 'mcp/v1/teams', method: 'PUT' },
  // Teams as answer groups (E-381 T:4861)
  'mcpListRoutableTeams': { route: 'mcp/v1/teams/routable', method: 'GET' },
  'mcpSetTeamRouting': { route: 'mcp/v1/teams/routing', method: 'PUT' },

  // Organization analysis
  'mcpAnalyzeProjectOrganization': { route: 'mcp/v1/organization/analyze', method: 'POST' },

  // AI Intelligence endpoints
  'mcpGetProjectInsights': { route: 'mcp/v1/insights/project', method: 'POST' },
  'mcpSuggestNextActions': { route: 'mcp/v1/insights/suggest-next', method: 'POST' },
  'mcpAnalyzeDependencyGraph': { route: 'mcp/v1/insights/dependency-graph', method: 'POST' },
  'mcpAnalyzeBuildFailure': { route: 'mcp/v1/insights/build-failure', method: 'POST' },
  'mcpPredictDeploymentRisk': { route: 'mcp/v1/insights/deployment-risk', method: 'POST' },

  'mcpEstimateTask': { route: 'mcp/v1/intelligence/estimate', method: 'GET' },
  'mcpGetInferredDependencies': { route: 'mcp/v1/intelligence/inferred-dependencies', method: 'GET' },

  // Entity access control (#2170). Reads take the optional read:access scope;
  // the three mutations require the dedicated write:access scope server-side.
  'mcpGetAccess': { route: 'mcp/v1/access', method: 'GET' },
  'mcpUpdateAccess': { route: 'mcp/v1/access', method: 'PUT' },
  'mcpAddAccessEntry': { route: 'mcp/v1/access/entries', method: 'POST' },
  'mcpRemoveAccessEntry': { route: 'mcp/v1/access/entries', method: 'DELETE' },
  'mcpCheckAccess': { route: 'mcp/v1/access/check', method: 'POST' },

  // Polymorphic links — single CRUD surface for any entity_links row
  // (blocked_by, relates_to) across tasks, epics, projects, documents.
  'mcpAddLink':    { route: 'mcp/v1/links', method: 'POST' },
  'mcpRemoveLink': { route: 'mcp/v1/links', method: 'DELETE' },
  'mcpListLinks':  { route: 'mcp/v1/links', method: 'GET' },
  'mcpVerifyLink': { route: 'mcp/v1/links/verify', method: 'POST' },
  // E-225 read-only autolink surfaces. POST rather than GET because both take a
  // list of paths: a query string flattens an array to a comma-joined value,
  // and file paths may legitimately contain commas.
  'mcpResolvePaths': { route: 'mcp/v1/links/resolve-paths', method: 'POST' },
  'mcpPreviewLinks': { route: 'mcp/v1/links/preview', method: 'POST' },
  // E-335 references: T:42, web/FF:3, #12 … resolved to entities. POST: text.
  'mcpResolveRefs': { route: 'mcp/v1/refs/resolve', method: 'POST' },
  'mcpJudge': { route: 'mcp/v1/judge', method: 'POST' },
  // No 'mcpLinkSuggestions' here on purpose: mcp/v1/links/suggestions reads the
  // same agent_suggestions rows as mcpListAgentSuggestions below, which already
  // has a tool. Two ways to read one queue is how they drift apart (#2297).

  // E-150 background-agent control plane. Suggestions live in
  // agent_suggestions; accept/reject mutate state via core/agents.Dispatcher.
  'mcpListAgentSuggestions':   { route: 'mcp/v1/agent-suggestions', method: 'GET' },
  'mcpAcceptAgentSuggestion':  { route: 'mcp/v1/agent-suggestions/accept', method: 'POST' },
  'mcpRejectAgentSuggestion':  { route: 'mcp/v1/agent-suggestions/reject', method: 'POST' },
  'mcpRunAgentNow':            { route: 'mcp/v1/agent-runs', method: 'POST' },
  'mcpConfigureAgent':         { route: 'mcp/v1/agent-settings', method: 'PUT' },

  // Project facts — long-lived knowledge entries (decisions, conventions,
  // reference info). The MCP handlers in handlers/facts.js were already
  // calling these aliases; adding the route mappings here so they don't
  // hit "Unknown endpoint".
  'mcpCreateFact': { route: 'mcp/v1/facts', method: 'POST' },
  'mcpListFacts':  { route: 'mcp/v1/facts', method: 'GET' },
  'mcpUpdateFact': { route: 'mcp/v1/facts', method: 'PUT' },
  'mcpDeleteFact': { route: 'mcp/v1/facts', method: 'DELETE' },
  'mcpSignalFact': { route: 'mcp/v1/facts/signal', method: 'POST' },
  // Knowledge lint (E:363 T:4206): read-only, deterministic.
  'mcpLintKnowledge': { route: 'mcp/v1/knowledge-lint', method: 'GET' },

  // A project's knowledge as an OKF bundle (E:363 T:4207). summary=true
  // leaves the files out (the remote connector).
  'mcpExportKnowledge': { route: 'mcp/v1/export/okf', method: 'GET' },

  // Milestones (version releases and initiatives)
  'mcpCreateMilestone': { route: 'mcp/v1/milestones', method: 'POST' },
  'mcpGetMilestone': { route: 'mcp/v1/milestones/by-id', method: 'GET' },
  'mcpUpdateMilestone': { route: 'mcp/v1/milestones', method: 'PUT' },
  'mcpListMilestones': { route: 'mcp/v1/milestones', method: 'GET' },
  'mcpDeleteMilestone': { route: 'mcp/v1/milestones', method: 'DELETE' },
  // Epic-to-milestone linking
  'mcpLinkEpicToMilestone': { route: 'mcp/v1/milestones/link-epic', method: 'POST' },
  'mcpUnlinkEpicFromMilestone': { route: 'mcp/v1/milestones/unlink-epic', method: 'POST' },
  'mcpGenerateMilestoneChangelog': { route: 'mcp/v1/milestones/generate-changelog', method: 'POST' },
  'mcpDraftMilestoneWhatsNew': { route: 'mcp/v1/milestones/draft-whats-new', method: 'POST' },
  'mcpGetMilestoneProgress': { route: 'mcp/v1/milestones/progress', method: 'GET' },
  'mcpReorderMilestoneEpics': { route: 'mcp/v1/milestones/reorder-epics', method: 'POST' },
  // Suite-to-milestone linking
  'mcpLinkSuiteToMilestone': { route: 'mcp/v1/milestones/link-suite', method: 'POST' },
  'mcpUnlinkSuiteFromMilestone': { route: 'mcp/v1/milestones/unlink-suite', method: 'POST' },
  'mcpReleaseMilestone': { route: 'mcp/v1/milestones/release', method: 'POST' },

  // Release Readiness (E-262). The API serves these with the same handlers as
  // the web app; {id} / {milestoneId} are filled from the request data.
  'mcpReleaseGateTypes': { route: 'mcp/v1/releases/gate-types', method: 'GET' },
  'mcpMilestoneRelease': { route: 'mcp/v1/releases/milestones/{milestoneId}', method: 'GET' },
  'mcpMilestoneReleaseStatus': { route: 'mcp/v1/releases/milestones/{milestoneId}/status', method: 'GET' }, // #3295
  // #4089: what a parent's direct sub-milestones released.
  'mcpMilestoneNestedReleases': { route: 'mcp/v1/releases/milestones/{milestoneId}/nested-releases', method: 'GET' },
  // T:4418: releases built from a milestone's commits that aren't on it.
  'mcpMilestoneNotOnMilestone': { route: 'mcp/v1/releases/milestones/{milestoneId}/not-on-milestone', method: 'GET' },
  'mcpCreateReleaseCandidate': { route: 'mcp/v1/releases/milestones/{milestoneId}/candidates', method: 'POST' },
  'mcpAddReleaseChecklistItem': { route: 'mcp/v1/releases/milestones/{milestoneId}/checklist', method: 'POST' },
  'mcpApplyReleaseChecklist': { route: 'mcp/v1/releases/milestones/{milestoneId}/checklist/apply', method: 'POST' },
  'mcpAssignReleaseChecklist': { route: 'mcp/v1/releases/milestones/{milestoneId}/checklist/assign', method: 'POST' },
  'mcpUpdateReleaseChecklistItem': { route: 'mcp/v1/releases/checklist-items/{id}', method: 'PATCH' },
  'mcpDeleteReleaseChecklistItem': { route: 'mcp/v1/releases/checklist-items/{id}', method: 'DELETE' },
  'mcpReleaseChecklistItemToTask': { route: 'mcp/v1/releases/checklist-items/{id}/task', method: 'POST' },
  'mcpCreateReleaseGate': { route: 'mcp/v1/releases/gates', method: 'POST' },
  'mcpAddRecommendedReleaseGates': { route: 'mcp/v1/releases/gates/recommended', method: 'POST' },
  'mcpUpdateReleaseGate': { route: 'mcp/v1/releases/gates/{id}', method: 'PATCH' },
  'mcpDeleteReleaseGate': { route: 'mcp/v1/releases/gates/{id}', method: 'DELETE' },
  'mcpListReleaseGates': { route: 'mcp/v1/releases/gates', method: 'GET' },
  'mcpListReleaseTemplates': { route: 'mcp/v1/releases/templates', method: 'GET' },
  'mcpSaveReleaseTemplate': { route: 'mcp/v1/releases/templates', method: 'POST' },
  'mcpGetReleaseSettings': { route: 'mcp/v1/releases/settings', method: 'GET' },
  'mcpSaveReleaseSettings': { route: 'mcp/v1/releases/settings', method: 'PUT' },
  'mcpCreateReleaseWaiver': { route: 'mcp/v1/releases/waivers', method: 'POST' },
  'mcpRevokeReleaseWaiver': { route: 'mcp/v1/releases/waivers/{id}', method: 'DELETE' },
  'mcpReportReleaseCheck': { route: 'mcp/v1/releases/checks', method: 'POST' },
  'mcpReportReleaseDeployment': { route: 'mcp/v1/releases/deployments', method: 'POST' },
  'mcpUpdateReleaseCandidate': { route: 'mcp/v1/release-candidates/{id}', method: 'PATCH' },
  'mcpReleaseReadiness': { route: 'mcp/v1/release-candidates/{id}/readiness', method: 'GET' },
  // A build's release wait per environment, with the usual median (T:4538).
  'mcpCandidateReleaseWait': { route: 'mcp/v1/release-candidates/{id}/release-wait', method: 'GET' },
  'mcpPromoteReleaseCandidate': { route: 'mcp/v1/release-candidates/{id}/promote', method: 'POST' },
  'mcpSignOffReleaseCandidate': { route: 'mcp/v1/release-candidates/{id}/signoff', method: 'POST' },
  // EzModo as the approver (E-307 #3465): a person lets a build go to an
  // environment; the deploy is started afterwards with the approval's id.
  'mcpApproveReleaseCandidate': { route: 'mcp/v1/release-candidates/{id}/approve', method: 'POST' },
  'mcpCancelReleaseApproval': { route: 'mcp/v1/release-candidates/{id}/approve', method: 'DELETE' },
  // Release to dev (E-299 #3364): record it and start the deploy workflow.
  'mcpReleaseToDev': { route: 'mcp/v1/releases/release-to-dev', method: 'POST' },
  // Releases to dev read back, with each run's outcome (E-299 #3535).
  'mcpListDevReleases': { route: 'mcp/v1/releases/release-to-dev', method: 'GET' },
  // Release runs (E-331 #3804): the Release wizard's preview and start, a
  // run's progress, and stop. {id} is the run id.
  'mcpPreviewReleaseRun': { route: 'mcp/v1/releases/runs/preview', method: 'POST' },
  'mcpStartReleaseRun': { route: 'mcp/v1/releases/runs', method: 'POST' },
  'mcpCurrentReleaseRun': { route: 'mcp/v1/releases/runs', method: 'GET' },
  'mcpGetReleaseRun': { route: 'mcp/v1/releases/runs/{id}', method: 'GET' },
  'mcpStopReleaseRun': { route: 'mcp/v1/releases/runs/{id}/stop', method: 'POST' },
  // Release blockers (E-331 #3805)
  'mcpReleaseProblems': { route: 'mcp/v1/deliverable-releases/{id}/problems', method: 'GET' },
  'mcpReportReleaseProblem': { route: 'mcp/v1/deliverable-releases/{id}/problems', method: 'POST' },
  'mcpDropRelease': { route: 'mcp/v1/deliverable-releases/{id}/drop', method: 'POST' },
  'mcpRetryReleaseDeploy': { route: 'mcp/v1/deliverable-releases/{id}/retry-deploy', method: 'POST' },
  'mcpReleaseHotfix': { route: 'mcp/v1/deliverable-releases/{id}/hotfix', method: 'GET' },
  'mcpRollbackRelease': { route: 'mcp/v1/deliverable-releases/{id}/rollback', method: 'POST' },
  'mcpUpdateReleaseBlocker': { route: 'mcp/v1/releases/blockers/{id}', method: 'PATCH' },
  'mcpWaiveReleaseBlocker': { route: 'mcp/v1/releases/blockers/{id}/waive', method: 'POST' },
  'mcpLookupReleaseCandidate': { route: 'mcp/v1/releases/candidates/lookup', method: 'GET' },
  // Deliverables and releases (E-280). A deliverable is a release axis only:
  // work never links to one; it reaches one through a release's contents.
  'mcpListDeliverables': { route: 'mcp/v1/deliverables', method: 'GET' },
  'mcpCreateDeliverable': { route: 'mcp/v1/deliverables', method: 'POST' },
  'mcpUpdateDeliverable': { route: 'mcp/v1/deliverables', method: 'PATCH' },
  'mcpSetDeliverablePaths': { route: 'mcp/v1/deliverables/paths', method: 'PUT' },
  'mcpSetDeliverableRoute': { route: 'mcp/v1/deliverables/route', method: 'PUT' },
  'mcpDeleteDeliverable': { route: 'mcp/v1/deliverables', method: 'DELETE' },
  // Versioning per deliverable (E-331 #3808): what its files hold on main,
  // the bump PR, the wizard's version plan and EzModo-assigned next version.
  'mcpDeliverableVersionsOnMain': { route: 'mcp/v1/deliverables/versions', method: 'GET' },
  'mcpBumpDeliverables': { route: 'mcp/v1/deliverables/bump', method: 'POST' },
  // A bump an agent or the CLI made, recorded (#3824).
  'mcpReportDeliverableBump': { route: 'mcp/v1/deliverables/bumps', method: 'POST' },
  'mcpReleaseVersionPlan': { route: 'mcp/v1/releases/versions', method: 'GET' },
  'mcpReleaseNextVersion': { route: 'mcp/v1/releases/next-version', method: 'GET' },
  'mcpListReleases': { route: 'mcp/v1/releases/releases', method: 'GET' },
  'mcpLiveNow': { route: 'mcp/v1/releases/releases/live', method: 'GET' },
  // Needs attention and bulk abandon (#3795, #3840).
  'mcpStaleReleases': { route: 'mcp/v1/releases/releases/stale', method: 'GET' },
  'mcpAbandonReleases': { route: 'mcp/v1/releases/releases/abandon', method: 'POST' },
  'mcpCreateRelease': { route: 'mcp/v1/releases/releases', method: 'POST' },
  'mcpLookupRelease': { route: 'mcp/v1/releases/releases/lookup', method: 'GET' },
  'mcpReleaseTaskShipping': { route: 'mcp/v1/releases/tasks/{taskId}/shipping', method: 'GET' },
  'mcpReleaseTaskDeployments': { route: 'mcp/v1/releases/tasks/{taskId}/deployments', method: 'GET' }, // T:5009
  'mcpGetRelease': { route: 'mcp/v1/deliverable-releases/{id}', method: 'GET' },
  'mcpUpdateRelease': { route: 'mcp/v1/deliverable-releases/{id}', method: 'PATCH' },
  'mcpCreateReleaseCandidateForRelease': { route: 'mcp/v1/deliverable-releases/{id}/candidates', method: 'POST' },
  'mcpAddReleaseChecklistItemForRelease': { route: 'mcp/v1/deliverable-releases/{id}/checklist', method: 'POST' },
  'mcpApplyReleaseChecklistForRelease': { route: 'mcp/v1/deliverable-releases/{id}/checklist/apply', method: 'POST' },
  'mcpAssignReleaseChecklistForRelease': { route: 'mcp/v1/deliverable-releases/{id}/checklist/assign', method: 'POST' },
  'mcpGetReleaseContents': { route: 'mcp/v1/deliverable-releases/{id}/contents', method: 'GET' },
  'mcpDeriveReleaseContents': { route: 'mcp/v1/deliverable-releases/{id}/contents/derive', method: 'POST' },
  'mcpAddReleaseContent': { route: 'mcp/v1/deliverable-releases/{id}/contents', method: 'POST' },
  'mcpRemoveReleaseContent': { route: 'mcp/v1/deliverable-releases/{id}/contents', method: 'DELETE' },
  'mcpReleaseChangelog': { route: 'mcp/v1/deliverable-releases/{id}/changelog', method: 'GET' },

  // Features (Feature Compendium, E-162) — org-level product capabilities
  'mcpCreateFeature': { route: 'mcp/v1/features', method: 'POST' },
  'mcpGetFeature': { route: 'mcp/v1/features/by-id', method: 'GET' },
  'mcpListFeatures': { route: 'mcp/v1/features', method: 'GET' },
  'mcpUpdateFeature': { route: 'mcp/v1/features', method: 'PUT' },
  'mcpDeleteFeature': { route: 'mcp/v1/features', method: 'DELETE' },
  'mcpListFeatureLinks': { route: 'mcp/v1/features/links', method: 'GET' },
  'mcpGetFeatureDetail': { route: 'mcp/v1/features/detail', method: 'GET' },
  'mcpSearchFeatures': { route: 'mcp/v1/features/search', method: 'GET' },
  'mcpLinkFeatureArtifact': { route: 'mcp/v1/features/link', method: 'POST' },
  'mcpUnlinkFeatureArtifact': { route: 'mcp/v1/features/link', method: 'DELETE' },
  'mcpListFeaturePaths': { route: 'mcp/v1/features/paths', method: 'GET' },
  'mcpSetFeaturePaths': { route: 'mcp/v1/features/paths', method: 'PUT' },
  'mcpPromoteEpicToFeature': { route: 'mcp/v1/features/promote-epic', method: 'POST' },
  'mcpGenerateHowItWorks': { route: 'mcp/v1/features/generate-how-it-works', method: 'POST' },
  'mcpApplyHowItWorks': { route: 'mcp/v1/features/apply-how-it-works', method: 'POST' },
  'mcpFeatureHowItWorksContext': { route: 'mcp/v1/features/how-it-works-context', method: 'GET' },
  'mcpApplyFeatureInit': { route: 'mcp/v1/features/init-apply', method: 'POST' },

  // Decisions / ADRs (E-170) — org-level durable decision records that link to
  // features and other artifacts via the generic link graph.
  'mcpCreateDecision': { route: 'mcp/v1/decisions', method: 'POST' },
  'mcpListDecisions': { route: 'mcp/v1/decisions', method: 'GET' },
  'mcpGetDecision': { route: 'mcp/v1/decisions/by-id', method: 'GET' },
  'mcpListDecisionLinks': { route: 'mcp/v1/decisions/links', method: 'GET' },
  'mcpUpdateDecision': { route: 'mcp/v1/decisions', method: 'PUT' },
  'mcpDeleteDecision': { route: 'mcp/v1/decisions', method: 'DELETE' },
  'mcpSupersedeDecision': { route: 'mcp/v1/decisions/supersede', method: 'POST' },
  'mcpPromoteDecisionFromKnowledge': { route: 'mcp/v1/decisions/promote-from-knowledge', method: 'POST' },
  'mcpLinkDecisionArtifact': { route: 'mcp/v1/decisions/link', method: 'POST' },
  'mcpUnlinkDecisionArtifact': { route: 'mcp/v1/decisions/link', method: 'DELETE' },
  // Decisions to make on an epic (E-259).
  'mcpAddDecisionInput': { route: 'mcp/v1/decisions/inputs', method: 'POST' },
  'mcpDecideDecision': { route: 'mcp/v1/decisions/decide', method: 'POST' },
  'mcpHoldTaskForDecision': { route: 'mcp/v1/decisions/holds', method: 'POST' },
  'mcpReleaseTaskFromDecision': { route: 'mcp/v1/decisions/holds', method: 'DELETE' },
  // Questions on tasks (E-333 #3829): manage_question, list_questions.
  'mcpCreateQuestion': { route: 'mcp/v1/questions', method: 'POST' },
  'mcpUpdateQuestion': { route: 'mcp/v1/questions', method: 'PUT' },
  'mcpWithdrawQuestion': { route: 'mcp/v1/questions/withdraw', method: 'POST' },
  // E-381 T:4864: move a question to a team.
  'mcpRouteQuestion': { route: 'mcp/v1/questions/route', method: 'POST' },
  'mcpListQuestions': { route: 'mcp/v1/questions', method: 'GET' },
  'mcpQuestionsReport': { route: 'mcp/v1/questions/report', method: 'GET' },
  'mcpWaitQuestions': { route: 'mcp/v1/questions/wait', method: 'POST' },

  // Recurring task schedules (E-211) — "what task to create, on what cadence".
  'mcpCreateRecurringTask': { route: 'mcp/v1/recurring-tasks', method: 'POST' },
  'mcpListRecurringTasks': { route: 'mcp/v1/recurring-tasks', method: 'GET' },
  'mcpGetRecurringTask': { route: 'mcp/v1/recurring-tasks/by-id', method: 'GET' },
  'mcpUpdateRecurringTask': { route: 'mcp/v1/recurring-tasks', method: 'PUT' },
  'mcpPauseRecurringTask': { route: 'mcp/v1/recurring-tasks/pause', method: 'POST' },
  'mcpResumeRecurringTask': { route: 'mcp/v1/recurring-tasks/resume', method: 'POST' },
  'mcpDeleteRecurringTask': { route: 'mcp/v1/recurring-tasks', method: 'DELETE' },

  // Work templates (E-211) — reusable task/epic blueprints + instantiate.
  'mcpCreateWorkTemplate': { route: 'mcp/v1/work-templates', method: 'POST' },
  'mcpListWorkTemplates': { route: 'mcp/v1/work-templates', method: 'GET' },
  'mcpGetWorkTemplate': { route: 'mcp/v1/work-templates/by-id', method: 'GET' },
  'mcpUpdateWorkTemplate': { route: 'mcp/v1/work-templates', method: 'PUT' },
  'mcpDeleteWorkTemplate': { route: 'mcp/v1/work-templates', method: 'DELETE' },
  'mcpInstantiateWorkTemplate': { route: 'mcp/v1/work-templates/instantiate', method: 'POST' },

  // Designs (the in-product living design system) — org-level AI-authored HTML/CSS
  // artifacts (kind theme|component|page) that link to features and other artifacts.
  'mcpCreateDesign': { route: 'mcp/v1/designs', method: 'POST' },
  'mcpListDesigns': { route: 'mcp/v1/designs', method: 'GET' },
  'mcpGetDesign': { route: 'mcp/v1/designs/by-id', method: 'GET' },
  'mcpGetDesignSystem': { route: 'mcp/v1/designs/system', method: 'GET' },
  'mcpSetThemePaths': { route: 'mcp/v1/designs/paths', method: 'PUT' },
  'mcpSetDesignApproval': { route: 'mcp/v1/designs/approval', method: 'PUT' },
  'mcpListDesignLinks': { route: 'mcp/v1/designs/links', method: 'GET' },
  'mcpListDesignMembers': { route: 'mcp/v1/designs/members', method: 'GET' }, // T:4974
  'mcpUpdateDesign': { route: 'mcp/v1/designs', method: 'PUT' },
  'mcpDeleteDesign': { route: 'mcp/v1/designs', method: 'DELETE' },
  'mcpLinkDesign': { route: 'mcp/v1/designs/link', method: 'POST' },
  'mcpUnlinkDesign': { route: 'mcp/v1/designs/link', method: 'DELETE' },
  // Design history (E-300 #3409)
  'mcpListDesignHistory': { route: 'mcp/v1/design-history', method: 'GET' },
  'mcpGetDesignHistoryEntry': { route: 'mcp/v1/design-history/entry', method: 'GET' },
  'mcpDiffDesignHistory': { route: 'mcp/v1/design-history/diff', method: 'GET' },
  'mcpRestoreDesignHistory': { route: 'mcp/v1/design-history/restore', method: 'POST' },

  // Catalogs (E-215) — org-level generalized code-derived catalogs, each versioned
  'mcpCreateCatalog': { route: 'mcp/v1/catalogs', method: 'POST' },
  'mcpListCatalogs': { route: 'mcp/v1/catalogs', method: 'GET' },
  'mcpGetCatalog': { route: 'mcp/v1/catalogs/by-id', method: 'GET' },
  'mcpGetCurrentCatalog': { route: 'mcp/v1/catalogs/current', method: 'GET' },
  'mcpListCatalogVersions': { route: 'mcp/v1/catalogs/versions', method: 'GET' },
  'mcpGetCatalogVersion': { route: 'mcp/v1/catalogs/version', method: 'GET' },
  'mcpDiffCatalog': { route: 'mcp/v1/catalogs/diff', method: 'GET' },
  'mcpListCatalogLinks': { route: 'mcp/v1/catalogs/links', method: 'GET' },
  'mcpUpdateCatalog': { route: 'mcp/v1/catalogs', method: 'PUT' },
  'mcpDeleteCatalog': { route: 'mcp/v1/catalogs', method: 'DELETE' },
  'mcpSnapshotCatalog': { route: 'mcp/v1/catalogs/snapshot', method: 'POST' },
  'mcpDiscoverScreens': { route: 'mcp/v1/screens/discover', method: 'GET' },
  'mcpImportScreens': { route: 'mcp/v1/screens/import', method: 'POST' },
  'mcpSyncScreens': { route: 'mcp/v1/screens/sync', method: 'POST' },
  'mcpListUnmappedPaths': { route: 'mcp/v1/unmapped-paths', method: 'GET' },
  'mcpAssignUnmappedPath': { route: 'mcp/v1/unmapped-paths/assign', method: 'POST' },
  'mcpDismissUnmappedPath': { route: 'mcp/v1/unmapped-paths/dismiss', method: 'POST' },
  'mcpReconcileUnmappedPaths': { route: 'mcp/v1/unmapped-paths/reconcile', method: 'POST' },
  'mcpLinkCatalog': { route: 'mcp/v1/catalogs/link', method: 'POST' },
  'mcpUnlinkCatalog': { route: 'mcp/v1/catalogs/link', method: 'DELETE' },
  // Item-level links (E-218) — attach work or an external URL to one catalog entry
  'mcpListCatalogItems': { route: 'mcp/v1/catalogs/items', method: 'GET' },
  'mcpLinkCatalogItem': { route: 'mcp/v1/catalogs/items/link', method: 'POST' },
  'mcpUnlinkCatalogItem': { route: 'mcp/v1/catalogs/items/link', method: 'DELETE' },

  // Feature Flags (E-149) — org-level PM-aware runtime gates that link to the
  // feature(s) they gate. /evaluate runs the deterministic, prerequisite-aware
  // evaluator through the in-process cache.
  'mcpCreateFeatureFlag': { route: 'mcp/v1/feature-flags', method: 'POST' },
  'mcpListFeatureFlags': { route: 'mcp/v1/feature-flags', method: 'GET' },
  'mcpGetFeatureFlag': { route: 'mcp/v1/feature-flags/by-id', method: 'GET' },
  'mcpListFeatureFlagLinks': { route: 'mcp/v1/feature-flags/links', method: 'GET' },
  'mcpEvaluateFeatureFlag': { route: 'mcp/v1/feature-flags/evaluate', method: 'POST' },
  'mcpUpdateFeatureFlag': { route: 'mcp/v1/feature-flags', method: 'PUT' },
  'mcpDeleteFeatureFlag': { route: 'mcp/v1/feature-flags', method: 'DELETE' },
  'mcpTransitionFeatureFlag': { route: 'mcp/v1/feature-flags/transition', method: 'POST' },
  'mcpLinkFeatureFlag': { route: 'mcp/v1/feature-flags/link', method: 'POST' },
  'mcpUnlinkFeatureFlag': { route: 'mcp/v1/feature-flags/link', method: 'DELETE' },
  // Environment registry + per-env flag config (E-186).
  'mcpListEnvironments': { route: 'mcp/v1/feature-flags/environments', method: 'GET' },
  'mcpCreateEnvironment': { route: 'mcp/v1/feature-flags/environments', method: 'POST' },
  'mcpUpdateEnvironment': { route: 'mcp/v1/feature-flags/environments', method: 'PUT' },
  'mcpDeleteEnvironment': { route: 'mcp/v1/feature-flags/environments', method: 'DELETE' },
  'mcpSetDefaultEnvironment': { route: 'mcp/v1/feature-flags/environments/default', method: 'POST' },
  // Neutral registry path (E-262 #2814). The CRUD entries above stay on the
  // /feature-flags spelling until every deployed API has the neutral routes.
  'mcpResolveEnvironment': { route: 'mcp/v1/environments/resolve', method: 'GET' },
  'mcpSetFlagEnvironmentConfig': { route: 'mcp/v1/feature-flags/flag-environment', method: 'PUT' },

  // Activity Timeline
  'mcpGetProjectChanges': { route: 'mcp/v1/projects/activity', method: 'GET' },

  // Context Manifest (cloud-backed project context)
  'mcpSearchManifest': { route: 'mcp/v1/manifest/search', method: 'POST' },
  'mcpGetRelatedFiles': { route: 'mcp/v1/manifest/related', method: 'GET' },
  'mcpGetManifestOverview': { route: 'mcp/v1/manifest/overview', method: 'GET' },
  'mcpGetCriticalFiles': { route: 'mcp/v1/manifest/critical-files', method: 'GET' },
  'mcpUpdateManifestEntries': { route: 'mcp/v1/manifest/update-entries', method: 'POST' },
  'mcpApplyManifestChanges': { route: 'mcp/v1/manifest/apply-changes', method: 'POST' },
  'mcpRebuildManifest': { route: 'mcp/v1/manifest/rebuild', method: 'POST' },
  // Start (editors) or replace (admins) a manifest from a checkout scan (T:5012).
  'mcpGetManifestStatus': { route: 'mcp/v1/manifest/status', method: 'GET' },
  'mcpUploadManifest': { route: 'mcp/v1/manifest/upload', method: 'POST' },

  // Knowledge Graph (graph query tools)
  'mcpQueryProjectGraph': { route: 'mcp/v1/graph/query', method: 'POST' },
  'mcpAnalyzeImpact': { route: 'mcp/v1/graph/impact', method: 'POST' },
  'mcpGetGraphStats': { route: 'mcp/v1/graph/stats', method: 'GET' },
  // Navigation-graph projection over entity_links (E-209) — agent traversal
  'mcpTraverseGraph': { route: 'mcp/v1/graph/traverse', method: 'POST' },

  // GitHub endpoints
  'mcpCreatePullRequest': { route: 'mcp/v1/github/pull-request', method: 'POST' },
  'mcpUpdatePullRequest': { route: 'mcp/v1/github/pull-request', method: 'PUT' },
  'mcpMergePullRequest': { route: 'mcp/v1/github/pull-request/merge', method: 'POST' },
  'mcpClosePullRequest': { route: 'mcp/v1/github/pull-request/close', method: 'POST' },
  'mcpRequestPRReview': { route: 'mcp/v1/github/pull-request/review', method: 'POST' },
  'mcpSuggestReviewers': { route: 'mcp/v1/github/pull-request/suggest-reviewers', method: 'POST' },
  'mcpListRepositories': { route: 'mcp/v1/github/repositories', method: 'GET' },

  // Todos (personal todo list)
  'mcpCreateTodo': { route: 'mcp/v1/todos', method: 'POST' },
  'mcpListTodos': { route: 'mcp/v1/todos', method: 'GET' },
  'mcpCompleteTodo': { route: 'mcp/v1/todos/complete', method: 'POST' },
  'mcpMoveTodo': { route: 'mcp/v1/todos/move', method: 'POST' },
  // E-265: due dates and reminders on todos
  'mcpUpdateTodo': { route: 'mcp/v1/todos', method: 'PUT' },

  // Personal reminders on tasks and todos (E-265). Always the caller's own.
  'mcpTaskReminders': { route: 'mcp/v1/tasks/reminders', method: 'POST' },
  'mcpListReminders': { route: 'mcp/v1/reminders', method: 'GET' },
  // Done on fired reminders, the Inbox's Done (T:4737).
  'mcpDoneReminders': { route: 'mcp/v1/reminders/done', method: 'POST' },

  // Personal notes (E-204). Private to the calling user, cross-org; content is
  // markdown over MCP. `{param}` placeholders are filled by the http client.
  'mcpListNotes': { route: 'mcp/v1/notes', method: 'GET' },
  'mcpGetNote': { route: 'mcp/v1/notes/{noteId}', method: 'GET' },
  'mcpCreateNote': { route: 'mcp/v1/notes', method: 'POST' },
  'mcpUpdateNote': { route: 'mcp/v1/notes/{noteId}', method: 'PUT' },
  'mcpDeleteNote': { route: 'mcp/v1/notes/{noteId}', method: 'DELETE' },
  'mcpPromoteNote': { route: 'mcp/v1/notes/{noteId}/promote', method: 'POST' },
  // E:384: move a note to the caller's desk in another workspace.
  'mcpMoveNote': { route: 'mcp/v1/notes/{noteId}/move', method: 'POST' },
  // T:5029: share a note, read only, with people or teams of its workspace;
  // and the notes others shared with the caller.
  'mcpListNoteShares': { route: 'mcp/v1/notes/{noteId}/shares', method: 'GET' },
  'mcpShareNote': { route: 'mcp/v1/notes/{noteId}/shares', method: 'POST' },
  'mcpUnshareNote': { route: 'mcp/v1/notes/{noteId}/shares/{shareId}', method: 'DELETE' },
  'mcpListSharedNotes': { route: 'mcp/v1/notes/shared', method: 'GET' },
  'mcpListNoteFolders': { route: 'mcp/v1/notes/folders', method: 'GET' },
  'mcpCreateNoteFolder': { route: 'mcp/v1/notes/folders', method: 'POST' },
  'mcpUpdateNoteFolder': { route: 'mcp/v1/notes/folders/{folderId}', method: 'PATCH' },
  'mcpDeleteNoteFolder': { route: 'mcp/v1/notes/folders/{folderId}', method: 'DELETE' },

  // Testing (project test cases)
  'mcpListTestCases': { route: 'mcp/v1/testing/cases', method: 'GET' },
  'mcpListTestCaseRuns': { route: 'mcp/v1/testing/case/runs', method: 'GET' },
  'mcpGetFixPrompt': { route: 'mcp/v1/testing/case/fix-prompt', method: 'GET' },
  'mcpGroupTestCases': { route: 'mcp/v1/testing/cases/groups', method: 'GET' },
  'mcpBulkTestCases': { route: 'mcp/v1/testing/cases/bulk', method: 'POST' },
  'mcpGetTestCase': { route: 'mcp/v1/testing/case', method: 'GET' },
  'mcpCreateTestCase': { route: 'mcp/v1/testing/cases', method: 'POST' },
  'mcpUpdateTestCase': { route: 'mcp/v1/testing/cases', method: 'PUT' },
  'mcpDeleteTestCase': { route: 'mcp/v1/testing/cases', method: 'DELETE' },
  'mcpRecordTestRun': { route: 'mcp/v1/testing/case/runs', method: 'POST' }, // own path: /testing/runs POST is start_run (#3613)
  'mcpGetTestingSummary': { route: 'mcp/v1/testing/summary', method: 'GET' },
  'mcpGetTestingConfidence': { route: 'mcp/v1/testing/confidence', method: 'GET' },
  'mcpGetTestingTrend': { route: 'mcp/v1/testing/trend', method: 'GET' },
  'mcpGetTestingHealth': { route: 'mcp/v1/testing/health', method: 'GET' }, // E-371 T:4519

  // Test Suites (project-level test case grouping)
  'mcpListTestSuites': { route: 'mcp/v1/testing/suites', method: 'GET' },
  'mcpGetTestSuite': { route: 'mcp/v1/testing/suites/by-id', method: 'GET' },
  'mcpCreateTestSuite': { route: 'mcp/v1/testing/suites', method: 'POST' },
  'mcpUpdateTestSuite': { route: 'mcp/v1/testing/suites', method: 'PUT' },
  'mcpDeleteTestSuite': { route: 'mcp/v1/testing/suites', method: 'DELETE' },
  'mcpAddCasesToSuite': { route: 'mcp/v1/testing/suites/add-cases', method: 'POST' },
  'mcpRemoveCasesFromSuite': { route: 'mcp/v1/testing/suites/remove-cases', method: 'POST' },
  // Suite runs (E-262 #2818): start one for a release candidate, record, complete.
  'mcpStartSuiteRun': { route: 'mcp/v1/testing/suites/runs', method: 'POST' },
  // Project-level runs (E-278 #3032): plan and ad-hoc runs, list across suites
  'mcpStartProjectRun': { route: 'mcp/v1/testing/runs', method: 'POST' },
  'mcpListTestRuns': { route: 'mcp/v1/testing/runs', method: 'GET' },
  'mcpGetTestRun': { route: 'mcp/v1/testing/runs/by-id', method: 'GET' },
  'mcpRecordSuiteRunResult': { route: 'mcp/v1/testing/suites/runs/results', method: 'POST' },
  'mcpUpdateSuiteRunStatus': { route: 'mcp/v1/testing/suites/runs/status', method: 'POST' },
  // CI result import (E-278 #3043): manage_test_suite action import_results
  'mcpImportTestResults': { route: 'mcp/v1/testing/results', method: 'POST' },
  'mcpMapUnmatchedResult': { route: 'mcp/v1/testing/results/unmatched/map', method: 'POST' },
  'mcpCreateCaseFromUnmatched': { route: 'mcp/v1/testing/results/unmatched/create-case', method: 'POST' },
  'mcpPreviewSuiteRule': { route: 'mcp/v1/testing/suites/rule-preview', method: 'POST' },
  'mcpGetSuiteCaseOrder': { route: 'mcp/v1/testing/suites/cases/order', method: 'GET' },
  'mcpReorderSuiteCases': { route: 'mcp/v1/testing/suites/cases/order', method: 'PUT' },
  'mcpGetSuiteMatrix': { route: 'mcp/v1/testing/suites/matrix', method: 'GET' },
};

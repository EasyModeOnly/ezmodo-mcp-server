/**
 * Which tools may be served over the REMOTE transport (#2614).
 *
 * The HTTP entry point and the stdio entry point deliberately build the same
 * server (lib/create-server.js) so their tool surfaces cannot drift. That is
 * right for almost everything — and wrong for the handful of tools that are
 * not network operations at all.
 *
 * `detect_git_repository`, `manage_worktree`, `rebuild_manifest` and friends
 * read and write the LOCAL machine: the working directory, `.ezmodo/`, the git
 * repository. Over stdio that is the whole point — the server runs inside the
 * user's checkout, at their request, as them. On a hosted server there is no
 * checkout, so at best they fail confusingly.
 *
 * At worst they are dangerous. lib/git-helpers.js `execGit` passes its command
 * to `execSync` — a shell — and callers interpolate tool arguments into it:
 *
 *     execGit(`git branch ${branchName} ${baseBranch}`, repoPath)
 *
 * On a user's own machine the blast radius is their own shell, which is why
 * this has been tolerable. Reachable over the internet it is arbitrary command
 * execution in the container. So these tools are not hardened for remote use —
 * they are not served remotely at all, because they have no meaning there and
 * hardening would leave a shell-executing surface exposed for no benefit.
 *
 * ── The list is an ALLOWLIST, deliberately ───────────────────────────────────
 *
 * A denylist would mean every tool added from now on is exposed remotely by
 * default, and the mistake would be invisible: the tool simply works, until one
 * of them turns out to touch the filesystem. Listing what is safe means a new
 * tool is refused remotely until someone decides otherwise, and
 * remote-tools.test.js fails loudly when a tool is unclassified rather than
 * letting it through.
 *
 * Note some tools do local work as a SIDE EFFECT and are still fine here:
 * manage_task writes `.ezmodo/active-session.json`, and lib/active-session.js
 * already skips that when no config directory exists — which is exactly the
 * case in a container. Likewise get_context and resolve_concepts read a local
 * manifest when there is one and fall back to the API when there is not. And
 * get_document / get_design write content to `.ezmodo/` locally, returning it
 * inline when there is no such directory.
 */

/** Tools that operate on the local machine and are never served remotely. */
export const LOCAL_ONLY_TOOLS = Object.freeze([
  // Not a filesystem tool, but local for the same reason: over the connector
  // Claude completes its own OAuth before any tool call, so a second sign-in
  // offered there would be inert and confusing (#2632). It also opens a
  // browser and binds a loopback port, neither of which means anything in a
  // container.
  'authenticate',
  'detect_git_repository',
  // Code operations (E-356, DEC:258): they need the files and write the
  // working tree, so they mean nothing in a container and must never run
  // there. Also hidden locally outside a tracked checkout (create-server.js).
  'find_references',
  'go_to_definition',
  'rename_symbol',
  'move_file',
  'organize_imports',
  'get_current_project_context',
  'initialize_project_context',
  'list_project_worktrees',
  'manage_worktree',
  'rebuild_manifest',
]);

/** Tools safe to serve over the remote transport. */
export const REMOTE_SAFE_TOOLS = Object.freeze([
  'accept_agent_suggestion',
  'add_epic_comment',
  // Writes .ezmodo/catch-up/ only when a checkout exists, and pages by cursor
  // when it does not (#3180), as get_document does with .ezmodo/docs.
  'catch_up',
  'configure_agent',
  'create_tasks',
  'delete_attachment',
  'estimate_task',
  'evaluate_feature_flag',
  // Writes .ezmodo/knowledge/ only when a checkout exists; remotely it asks
  // for counts only and returns the zip's download link (E:363 T:4207).
  'export_knowledge',
  'get_access',
  'get_ai_insights',
  'get_attachment_url',
  'get_audit_log',
  'get_catalog',
  'get_catalog_diff',
  'get_changelog_entry',
  'get_context',
  'get_decision',
  'get_design',
  'get_design_system',
  'get_document',
  'get_document_template',
  'get_epic',
  'get_epic_activity',
  'get_epic_plan',
  'get_feature',
  'get_feature_flag',
  'get_goal',
  'get_graph',
  'get_issue',
  'get_manifest_schema',
  'get_milestone',
  'get_note',
  'get_org_areas',
  'get_organization',
  'get_project',
  'get_project_changes',
  'get_public_tracker',
  'get_release_readiness',
  'get_task',
  'get_testing_summary',
  'infer_dependencies',
  'list_agent_suggestions',
  'list_attachments',
  'list_catalog_items',
  'list_catalogs',
  'list_changelog',
  'list_unmapped_paths',
  'list_designs',
  'list_epic_comments',
  'list_epics',
  'list_facts',
  'lint_knowledge',
  'list_feature_flags',
  'list_folders',
  'list_issues',
  'list_links',
  'list_notes',
  'list_notifications',
  'list_questions',
  'list_org_documents',
  'list_repositories',
  'list_review_queue',
  'list_tags',
  'list_test_cases',
  'list_test_suites',
  'list_todos',
  'list_watched',
  'manage_access',
  'manage_catalog',
  'manage_changelog',
  'manage_decision',
  'manage_deliverable',
  'manage_design',
  'manage_document',
  'manage_document_template',
  'manage_environment',
  'manage_epic',
  'manage_fact',
  'manage_feature',
  'manage_feature_flag',
  'manage_file_folder',
  'manage_folder',
  'manage_goal',
  'manage_issue',
  'manage_link',
  'manage_milestone',
  'manage_release',
  'manage_roadmap',
  'manage_note',
  'manage_note_folder',
  'manage_project',
  'manage_public_tracker',
  'manage_question',
  'manage_pull_request',
  'manage_recurring_task',
  'manage_tag',
  'manage_task',
  'manage_team',
  'manage_test_case',
  'manage_test_suite',
  'manage_todo',
  'manage_watch',
  'manage_work_template',
  'move_attachments',
  'preview_links',
  'reject_agent_suggestion',
  'report_untracked_work',
  'resolve_concepts',
  'resolve_link_suggestions',
  'resolve_links',
  'resolve_refs',
  // E:350 T:4147: API-only; remote callers pass projectId (no checkout to default from).
  'decide',
  'resolve_unmapped',
  'manage_plan_proposal',
  'run_agent_now',
  'search_epics',
  'search_features',
  'search_tasks',
  'update_epic_plan',
  'update_manifest_entries',
  'validate_manifest',
]);

const remoteSafe = new Set(REMOTE_SAFE_TOOLS);

/**
 * Arguments of remote-safe tools that name a file on the machine running the
 * server (E-297). Locally that machine is the user's; over the connector it is
 * our container, so a path there reads OUR filesystem on the caller's behalf.
 * The tool stays remote-safe for its other actions, and these arguments are
 * refused at dispatch and removed from the schema the remote surface lists.
 */
export const REMOTE_REFUSED_ARGS = Object.freeze({
  manage_document: Object.freeze(['filePath']),
  manage_test_suite: Object.freeze(['filePath']),
});

/** Whether a tool may be served over the remote transport. */
export function isRemoteSafe(toolName) {
  return remoteSafe.has(toolName);
}

/** The local-file arguments present in a remote call to `toolName`, if any. */
export function refusedRemoteArgs(toolName, args) {
  const refused = REMOTE_REFUSED_ARGS[toolName] || [];
  return refused.filter((name) => args && args[name] !== undefined && args[name] !== null);
}

/**
 * What to send instead of a refused local-file argument, per tool and action.
 * A generic "send the content" is no help when the action takes the content
 * under a different name.
 */
const REMOTE_REFUSAL_HINTS = Object.freeze({
  manage_document: Object.freeze({
    import: 'For action:"import", pass base64 (the file\'s bytes, base64-encoded) and name ' +
      '(its file name, e.g. "handbook.zip") instead.',
    add_image: 'For action:"add_image", pass base64 and mimeType instead.',
  }),
});

/** The error message for a remote call that passed refused local-file arguments. */
export function remoteRefusalMessage(toolName, args, refused) {
  const hint = REMOTE_REFUSAL_HINTS[toolName]?.[args?.action] ?? 'Send the file\'s content instead.';
  return `${refused.join(', ')} names a file on the machine running the server and is not ` +
    `accepted over this connection. ${hint}`;
}

/** `tool` with the arguments the remote surface refuses taken out of its schema. */
export function withoutRefusedArgs(tool) {
  const refused = REMOTE_REFUSED_ARGS[tool.name];
  if (!refused || !tool.inputSchema?.properties) return tool;
  const properties = { ...tool.inputSchema.properties };
  for (const name of refused) delete properties[name];
  const required = tool.inputSchema.required?.filter((name) => !refused.includes(name));
  return {
    ...tool,
    inputSchema: { ...tool.inputSchema, properties, ...(required ? { required } : {}) },
  };
}

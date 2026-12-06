/**
 * lint_knowledge handler (E:363 T:4206). Read-only: one GET.
 */

import { callEzmodoAPI } from '../lib/http-client.js';
import { localProjectFor } from '../lib/local-project.js';

export async function lintKnowledge(args = {}) {
  const projectId = args.projectId || await localProjectFor();
  if (!projectId) {
    throw new Error('projectId is required (no .ezmodo/config.json in this checkout)');
  }
  const params = { projectId };
  if (Array.isArray(args.kinds) && args.kinds.length > 0) {
    params.kinds = args.kinds.join(',');
  }
  if (args.limit !== undefined && args.limit !== null) {
    params.limit = args.limit;
  }
  return callEzmodoAPI('mcpLintKnowledge', params);
}

/**
 * Audit Log Handlers (E-378 T:4892)
 * get_audit_log reads GET /api/mcp/v1/audit-log, the same page and filters
 * as the web's audit log, for workspace owners and admins.
 */

import { callEzmodoAPI } from '../lib/http-client.js';
import { readConfig } from '../lib/local-cache.js';

const LIST_FILTERS = ['itemType', 'action'];
const SCALAR_FILTERS = ['actorId', 'onBehalfOf', 'actorType', 'from', 'to', 'limit', 'cursor'];

/** Read one page of the workspace audit log. */
export async function getAuditLog(args = {}) {
  const organizationId = args.organizationId || (await readConfig())?.organizationId;
  if (!organizationId) {
    throw new Error('organizationId is required (no .ezmodo/config.json names a workspace)');
  }
  const params = { organizationId };
  for (const key of SCALAR_FILTERS) {
    if (args[key] !== undefined && args[key] !== null && args[key] !== '') params[key] = args[key];
  }
  for (const key of LIST_FILTERS) {
    const value = Array.isArray(args[key]) ? args[key].filter(Boolean).join(',') : args[key];
    if (value) params[key] = value;
  }
  if (args.includeTotal) params.includeTotal = true;
  return callEzmodoAPI('mcpGetAuditLog', params);
}

/**
 * HTTP Client for EzModo API
 * Handles API requests, encoding, and response unwrapping
 */

import fetch from 'node-fetch';
import zlib from 'zlib';
import { ENDPOINT_MAP } from '../config/endpoint-map.js';
import { MCP_VERSION } from './version.js';
import { getLogger } from './logger.js';
import { apiBaseUrl } from './api-base.js';
import { redirectRefusal } from './key-host.js';
// Not getApiKey() directly. Two reasons, both about the credential belonging to
// the CALL rather than the process: over HTTP one process serves many callers,
// each with their own key (#2599); and over stdio the credential may be an
// OAuth token this server obtained for itself, which can need refreshing before
// use (#2631). lib/credentials.js owns the precedence between them.
import { resolveCredential } from './credentials.js';
import { NOT_AUTHENTICATED } from './auth-guidance.js';

// API base URL is resolved per-request (see callEzmodoAPI and lib/api-base.js).
// Resolving per-call (not at module load) keeps it correct regardless of when
// the env var is set, and lets a desktop/self-hosted runner point the MCP
// server at a non-production API.

/**
 * Bodies larger than this (bytes, uncompressed JSON) are gzip-compressed and
 * sent with Content-Encoding: gzip instead of the base64 WAF wrapper. gzip both
 * shrinks the payload (~10-20x for schema/manifest JSON, vs base64's +33%
 * inflation) and is WAF-safe (binary body, not pattern-matchable), so large
 * uploads like DB schema snapshots stay well under Cloud Run's 32 MB request
 * limit. The Go API's MCP routes decompress gzip request bodies transparently.
 */
const GZIP_THRESHOLD_BYTES = 64 * 1024;

/**
 * Encode string to base64
 */
function encodeBase64(str) {
  return Buffer.from(str, 'utf-8').toString('base64');
}

/**
 * Encode entire request body to prevent WAF blocking
 * Wraps the entire payload in a base64-encoded container
 *
 * This is simpler and more reliable than field-by-field encoding:
 * - No maintenance of field lists
 * - Bulletproof against all WAF rules
 * - Works for any future fields automatically
 */
function encodeBodyForWAF(data) {
  if (data === null || data === undefined || Object.keys(data).length === 0) {
    return data;
  }

  // Encode the entire body as a single base64 string
  const jsonString = JSON.stringify(data);
  return {
    __base64_body: true,
    value: encodeBase64(jsonString)
  };
}

/**
 * Substitute `{param}` placeholders in a route with URL-encoded values taken
 * from the request data. Returns the filled route and the data without those
 * keys. Throws when a placeholder has no value: calling `notes/undefined`
 * would reach the API as a confusing 404 instead of a clear argument error.
 */
function fillRouteParams(endpoint, route, data) {
  if (!route.includes('{')) return { route, rest: data };
  const rest = { ...(data || {}) };
  const filled = route.replace(/\{(\w+)\}/g, (_, name) => {
    const value = rest[name];
    if (value === undefined || value === null || value === '') {
      throw new Error(`${name} is required for ${endpoint}`);
    }
    // encodeURIComponent leaves "." and ".." alone, and URL parsing then
    // collapses them as dot segments: itemId ".." turned
    // roadmap-items/{itemId}/ship into a POST to the parent route (E-297).
    // Everything else is safe once encoded ("/" becomes %2F, "%2e" %252e).
    if (String(value) === '.' || String(value) === '..') {
      throw new Error(`${name} "${value}" is not a valid value for ${endpoint}`);
    }
    delete rest[name];
    return encodeURIComponent(String(value));
  });
  return { route: filled, rest };
}

/**
 * Call an ezmodo API endpoint
 * @param {string} endpoint - Endpoint name (e.g., 'mcpCreateTask')
 * @param {object} data - Request data
 * @returns {Promise<any>} - API response (unwrapped from Go API structure)
 */
export async function callEzmodoAPI(endpoint, data) {
  // Get endpoint mapping (route + HTTP method)
  const mapping = ENDPOINT_MAP[endpoint];

  if (!mapping) {
    throw new Error(`Unknown endpoint: ${endpoint}. Please update ENDPOINT_MAP.`);
  }

  const { method } = mapping;
  // Routes may carry `{param}` placeholders (e.g. 'mcp/v1/notes/{noteId}').
  // Each is filled from — and removed from — the request data, so the id is not
  // also sent as a query param or body field.
  const { route, rest } = fillRouteParams(endpoint, mapping.route, data);
  data = rest;

  // Build URL - for GET and DELETE requests with data, append as query params
  let url = `${apiBaseUrl()}/${route}`;
  let body = null;

  // Resolved per call, and awaited: an expired OAuth token refreshes here.
  // It gets this request's own URL, because a stored credential goes only to
  // the host it is for; it throws when this isn't it (T:5114).
  const credential = await resolveCredential(url);
  if (!credential) {
    // Coded, not just worded: lib/create-server.js turns this into sign-in
    // guidance for the agent, and matching on a message would break the first
    // time someone reworded it.
    const error = new Error('Not authenticated with EzModo.');
    error.code = NOT_AUTHENTICATED;
    throw error;
  }

  const headers = {
    'Authorization': `Bearer ${credential.token}`,
    'Content-Type': 'application/json',
    'User-Agent': `ezmodo-mcp-server/${MCP_VERSION}`,
    'X-MCP-API-Version': 'v1',
  };

  if ((method === 'GET' || method === 'DELETE') && data && Object.keys(data).length > 0) {
    // Convert data object to query parameters for GET and DELETE
    // DELETE requests typically don't have a body and the Go API expects query params
    const params = new URLSearchParams();
    Object.entries(data).forEach(([key, value]) => {
      if (value !== undefined && value !== null) {
        params.append(key, String(value));
      }
    });
    url += `?${params.toString()}`;
  } else if (method !== 'GET' && method !== 'DELETE') {
    // For POST/PUT, send data in body.
    const isEmpty = data === null || data === undefined || Object.keys(data).length === 0;
    const rawJson = JSON.stringify(data);
    if (!isEmpty && Buffer.byteLength(rawJson, 'utf-8') > GZIP_THRESHOLD_BYTES) {
      // Large body: gzip the raw JSON. Smaller than base64 and WAF-safe (binary),
      // so big uploads (e.g. DB schema snapshots) don't inflate or time out.
      body = zlib.gzipSync(Buffer.from(rawJson, 'utf-8'));
      headers['Content-Encoding'] = 'gzip';
    } else {
      // Small body: base64-wrap the entire body to prevent WAF blocking.
      body = JSON.stringify(encodeBodyForWAF(data));
    }
  }

  const log = getLogger();
  log.debug('API request', { endpoint, method, route, url });

  const response = await fetch(url, {
    method,
    headers,
    body,
    // The host was checked for this URL, not for wherever it redirects to.
    // node-fetch keeps the Authorization header across ports and subdomains,
    // and sends the body on with a 307 or 308.
    redirect: credential.stored ? 'manual' : 'follow',
  });

  if (credential.stored && response.status >= 300 && response.status < 400) {
    throw redirectRefusal(url, response.headers?.get('location'));
  }

  log.debug('API response', { endpoint, status: response.status });

  if (!response.ok) {
    const errorText = await response.text();
    log.error('API error', { endpoint, status: response.status, body: errorText });

    let error;
    try {
      error = JSON.parse(errorText);
    } catch {
      // A plain-text body is still the API's own explanation; keep it rather
      // than replacing it with the status line. Falling back to statusText is
      // what turned a database outage into a phantom "Unauthorized" (#2282)
      // and a missing delete scope into a bare "Forbidden" (#3095).
      const text = errorText.trim().slice(0, 500);
      error = { error: text || response.statusText };
    }

    // Keep the API's own diagnosis on the error rather than flattening the
    // response to its headline. During E-228 #2252 the API was already sending
    // the true cause in `details` ("failed to load task_knowledge: database
    // capacity temporarily exhausted") while this line threw only
    // "Task not found" — so the one caller that could have acted on it, the
    // agent, was told the task did not exist.
    const headline =
      error.error || error.message || `HTTP ${response.status}: ${response.statusText}`;
    const detail = typeof error.details === 'string' ? error.details : null;

    const thrown = new Error(detail && detail !== headline ? `${headline}: ${detail}` : headline);
    // status and retryable let callers back off on a 503 instead of giving up
    // the way a 404 tells them to.
    thrown.status = response.status;
    // A machine-readable code, when the API sent one. Carried so a caller can
    // branch on the KIND of failure rather than on its prose — the no-organization
    // 403 (#2639) is answered with specific guidance, and every other 403 is not.
    if (typeof error.code === 'string' && error.code) {
      thrown.code = error.code;
    }
    if (typeof error.retryable === 'boolean') {
      thrown.retryable = error.retryable;
    }
    // Structured details, when the API sent an object rather than a sentence —
    // a plan conflict (E-259) carries the current plan and what changed, which
    // is exactly what the agent needs to redo its edit.
    if (error.details && typeof error.details === 'object') {
      thrown.details = error.details;
    }
    // Which permission a missing_scope refusal wanted, and the consent scope
    // that grants it to an OAuth sign-in (#3095).
    if (typeof error.requiredScope === 'string') {
      thrown.requiredScope = error.requiredScope;
    }
    if (typeof error.consentScope === 'string') {
      thrown.consentScope = error.consentScope;
    }
    throw thrown;
  }

  // 204 No Content (e.g. a DELETE) has no body to parse.
  if (response.status === 204) {
    log.debug('API success', { endpoint, status: 204 });
    return { success: true };
  }

  const result = await response.json();
  log.debug('API success', { endpoint });

  // Go API returns {success, data, metadata}, Cloud Functions return data directly
  // For backward compatibility, unwrap Go API responses if they have the expected structure
  if (result.success === true && result.data !== undefined) {
    return result.data;
  }

  return result;
}

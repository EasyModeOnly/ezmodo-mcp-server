#!/usr/bin/env node

/**
 * EzModo MCP Server
 *
 * Provides Model Context Protocol tools for AI agents to interact with EzModo
 * projects, tasks, and documentation via HTTP API.
 */

import { serveStdio } from '@modelcontextprotocol/server/stdio';

// Import configuration
import { CONFIG } from './config/index.js';

// The tool surface, shared with the HTTP entry point (http.js).
import { createServer } from './lib/create-server.js';
import { initLogger, getLogger } from './lib/logger.js';
import { apiBaseUrl } from './lib/api-base.js';
import { describeCredentialSync, hostRefusal } from './lib/credentials.js';
import { startAgentSession } from './lib/agent-session.js';

// ============================================================
// Configuration Validation
// ============================================================

// Initialize logger early (before any logging)
initLogger();
const log = getLogger();

// The credential is REPORTED here, not required here.
//
// This used to exit(1) when it found no API key, which was right when a key
// was the only way in: a server that cannot authenticate can do nothing, so
// failing loudly beat failing on every tool call. OAuth changes that (#2631) —
// signing in happens through the browser AFTER startup, so a server with no
// credential yet is not broken, it is waiting. Exiting would make the one case
// we now want to support impossible.
//
// Nothing is resolved asynchronously here either: a stale token would make the
// server block on Keycloak before it ever spoke MCP. The refresh happens on
// the first call that needs one.
const apiUrl = apiBaseUrl();
let credential = null;
let refused = null;
try {
  credential = describeCredentialSync(apiUrl);
  if (!credential) refused = hostRefusal(apiUrl);
} catch (error) {
  // EZMODO_API_URL isn't an address. Every call will say so; starting must not fail.
  refused = error;
}

log.info('MCP server starting', {
  environment: CONFIG.environment,
  apiUrl,
  credentialSource: credential?.source ?? 'none',
});
console.error('🔧 ezmodo MCP Server Configuration:');
console.error(`   Environment: ${CONFIG.environment} (build-time)`);
console.error(`   API URL: ${apiUrl}`);
if (credential) {
  // Name the source. A server that silently authenticates as whoever the CLI
  // happens to be logged in as, with no way to tell, is worse than one that fails.
  console.error(`   Credential: ${credential.detail ?? ''} (from ${credential.source})`);
} else if (refused) {
  console.error(`   Credential: none for this address. ${refused.message}`);
} else {
  console.error('   Credential: none yet — the first tool call starts a browser sign-in');
  console.error(`   Or set EZMODO_API_KEY. Generate a key at: ${CONFIG.settingsUrl} (paid plans only)`);
}
console.error('');

// ============================================================
// Start Server (stdio)
// ============================================================
//
// This file is the STDIO entry point. The HTTP entry point is http.js; both
// build the same server through lib/create-server.js, so the tool surface
// cannot differ between them.

async function main() {
  // One process is one agent session: name it, so the questions this session
  // asks and the reads it makes can be matched (#3893).
  startAgentSession();
  // serveStdio, not server.connect(new StdioServerTransport()): a Server wired
  // straight to the transport speaks only the 2025-era protocol (SDK v2
  // migration guide). serveStdio lets the client's opening message pick the
  // era, 2026-07-28 or 2025, and pins one instance from the factory for the
  // life of the connection.
  serveStdio(() => createServer());
  log.info('MCP server running on stdio');
  console.error('✅ ezmodo MCP Server running on stdio');
}

main().catch((error) => {
  log.error('Fatal error in main()', { error: error.message || String(error) });
  console.error('Fatal error in main():', error);
  process.exit(1);
});

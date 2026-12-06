/**
 * Builds a configured MCP `Server` — tools, prompts and their handlers.
 *
 * Extracted from index.js so stdio and HTTP share ONE definition of the tool
 * surface (#2599). Two entry points that each register their own handlers is
 * how a tool ends up working on one transport and not the other, and the gap
 * is invisible until a user reports it.
 *
 * A fresh Server per call, deliberately. The HTTP transport runs stateless and
 * builds one per request; that is only safe because nothing here holds state
 * between calls — every handler is a function of its arguments plus the
 * credential in the request context.
 */

import { Server } from '@modelcontextprotocol/server';

import { TOOLS } from '../tools/index.js';
import { HANDLERS } from '../handlers/index.js';
import { listPrompts, getPromptContent } from '../prompts/index.js';
import { MCP_VERSION } from './version.js';
import { getLogger } from './logger.js';
import { isRemoteSafe, refusedRemoteArgs, remoteRefusalMessage, withoutRefusedArgs } from './remote-tools.js';
import { annotate } from './tool-annotations.js';
import {
  DESCRIBE_TOOLS_NAME,
  buildToolSurface,
  checkArgs,
  describeTools,
  resolveToolProfile,
} from './tool-profile.js';
import {
  EMAIL_ALREADY_REGISTERED,
  MISSING_SCOPE,
  NOT_AUTHENTICATED,
  NO_ORGANIZATION,
  emailAlreadyRegistered,
  organizationRequired,
  permissionRequired,
  signInRequired,
} from './auth-guidance.js';
import { getInstructions } from './instructions.js';
import { getApiKey } from './env.js';
import { scheduleTokenUsageUpload } from './token-usage-upload.js';
import { startSignIn as defaultStartSignIn } from '../handlers/auth.js';
import { CODE_OPS_TOOL_NAMES } from '../tools/code-ops.js';
import { isCodeOpsAvailable } from './code-ops/checkout.js';

/**
 * @param {object} [options]
 * @param {'local'|'remote'} [options.surface] Which tool surface to serve.
 *   'local' (the default) is the full set, for stdio on a user's machine.
 *   'remote' excludes tools that operate on the local filesystem or git — see
 *   lib/remote-tools.js for why that is an allowlist and not a denylist.
 * @param {'all'|'core'} [options.toolProfile] Force a tool profile (the
 *   connector's ?tools= query, tests). Otherwise EZMODO_TOOLS, then the client
 *   decides: see lib/tool-profile.js.
 */
/**
 * Whether a failure means "nobody is signed in" rather than "the call went
 * wrong".
 *
 * 401 counts as well as the no-credential case: a credential that WAS valid can
 * stop being so — a revoked API key, or a refresh token whose grant expired
 * while the editor sat open overnight — and telling the user to sign in is the
 * right answer to both.
 *
 * 403 deliberately does NOT count. That means signed in but not permitted,
 * most often a new account in no organization yet, and sending someone back
 * through a sign-in that cannot fix it is worse than saying nothing. That case
 * gets its own answer below — saying nothing was the placeholder, not the plan.
 */
function isAuthFailure(error) {
  return error?.code === NOT_AUTHENTICATED || error?.status === 401;
}

/**
 * Whether a failure means "signed in, but in no organization" (#2639).
 *
 * Keyed on the API's code, never on the message: the API owns the wording and
 * will improve it, and a prose match that silently stops matching degrades to
 * the bare 403 this exists to replace — the failure would be invisible, since
 * the call still fails either way, just uselessly.
 */
function isNoOrganization(error) {
  return error?.code === NO_ORGANIZATION;
}

/**
 * Whether a failure means "signed in, but this email is already spoken for"
 * (#2652). Same keying, and the same reason for it.
 */
function isEmailAlreadyRegistered(error) {
  return error?.code === EMAIL_ALREADY_REGISTERED;
}

/**
 * Serialize a tool result for the model. Compact, never indented (E-279
 * #3049): the reader is an agent paying per token, and two-space indentation
 * plus a newline per key is pure overhead on every call to every tool.
 */
function toText(value) {
  return JSON.stringify(value);
}

export function createServer({ surface = 'local', startSignIn = defaultStartSignIn, codeOps, toolProfile } = {}) {
  const log = getLogger();

  // Code operations (E-356) are local-only twice over: remote-tools.js keeps
  // them off the connector, and here the local server lists them only when
  // it runs in a git checkout EzModo tracks (DEC:258), since they do nothing
  // anywhere else. `codeOps` overrides the detection for tests.
  const codeOpsHere = surface !== 'remote' && (codeOps ?? isCodeOpsAvailable());
  const codeOpsNames = new Set(CODE_OPS_TOOL_NAMES);

  // Filtered ONCE here rather than at each call site, so listing and dispatch
  // cannot disagree. They must agree: filtering only tools/list would leave
  // every excluded handler dispatchable by a client that guesses the name,
  // which is the failure this whole module exists to prevent.
  const tools = (
    surface === 'remote' ? TOOLS.filter((tool) => isRemoteSafe(tool.name)).map(withoutRefusedArgs) : TOOLS
  ).filter((tool) => codeOpsHere || !codeOpsNames.has(tool.name)).map(annotate);

  const server = new Server(
    { name: 'ezmodo-mcp-server', version: MCP_VERSION },
    {
      capabilities: { tools: {}, prompts: {} },
      // Reaches every client on every session, which is what makes it the one
      // place the work-tracking discipline can live without a per-editor
      // plugin (#2633). Varies by surface for the same reason the tool list
      // does.
      instructions: getInstructions(surface),
    }
  );

  // The profile (T:4208): every tool in full, or the core set in full and the
  // rest as stubs. Resolved when asked rather than at construction, because on
  // stdio it depends on the client's name, which arrives with initialize. Same
  // client, same answer, so a session's list never changes under it. Listing
  // and dispatch both read this one surface, so they cannot disagree.
  const surfaces = new Map();
  const toolSurface = () => {
    const profile = resolveToolProfile({
      surface,
      requested: toolProfile,
      env: process.env.EZMODO_TOOLS,
      clientName: server.getClientVersion()?.name,
    });
    if (!surfaces.has(profile)) surfaces.set(profile, buildToolSurface(tools, profile));
    return surfaces.get(profile);
  };

  server.setRequestHandler('tools/list', async () => ({ tools: toolSurface().listed }));

  server.setRequestHandler('tools/call', async (request) => {
    const { name, arguments: args } = request.params;
    const { full, stubbed } = toolSurface();

    // Checked before the handler lookup: a tool excluded from this surface is
    // refused even though HANDLERS still contains it. A STUBBED tool is not
    // excluded: it is listed, and it dispatches like any other.
    if (!full.has(name)) {
      const handler = HANDLERS[name];
      if (handler && surface !== 'remote' && codeOpsNames.has(name)) {
        throw new Error(
          `Tool "${name}" runs only in a local git checkout that EzModo tracks (.ezmodo/config.json), ` +
            'and this server was not started in one.'
        );
      }
      if (handler) {
        log.warn('Refused a tool not served on this surface', { tool: name, surface });
        throw new Error(
          `Tool "${name}" is not available over this connection. It operates on a local ` +
            'checkout and is served only by the local (stdio) MCP server.'
        );
      }
      throw new Error(`Unknown tool: ${name}`);
    }

    // Answered here, not from HANDLERS: it describes this surface's tools,
    // which only this closure knows.
    if (name === DESCRIBE_TOOLS_NAME) {
      try {
        return { content: [{ type: 'text', text: toText(describeTools(full, args)) }] };
      } catch (error) {
        return { content: [{ type: 'text', text: toText({ error: error.message }) }], isError: true };
      }
    }

    const handler = HANDLERS[name];
    if (!handler) {
      throw new Error(`Unknown tool: ${name}`);
    }

    // The agent saw only a stub, so it may be guessing. Arguments that do not
    // fit come back with the full definition, which costs one round trip
    // instead of a wrong call to the API.
    if (stubbed.has(name)) {
      const problems = checkArgs(full.get(name).inputSchema, args);
      if (problems.length > 0) {
        const tool = full.get(name);
        return {
          content: [{
            type: 'text',
            text: toText({
              error: `Arguments do not fit ${name}: ${problems.join('; ')}. ` +
                'Its full definition follows; call it again with these parameters.',
              tool: { name, description: tool.description, inputSchema: tool.inputSchema },
            }),
          }],
          isError: true,
        };
      }
    }

    // A remote-safe tool can still take an argument that names a local file,
    // and over the connector "local" is our container (E-297). Refused here, at
    // the one dispatch point, for the same reason the tool filter is.
    if (surface === 'remote') {
      const refused = refusedRemoteArgs(name, args);
      if (refused.length > 0) {
        log.warn('Refused a local-file argument on the remote surface', { tool: name, args: refused });
        throw new Error(remoteRefusalMessage(name, args, refused));
      }
    }

    const start = Date.now();
    try {
      const result = await handler(args || {});
      log.debug('Tool call succeeded', { tool: name, durationMs: Date.now() - start });
      // Send what the token-usage hook spooled (E:363 T:4209). Throttled, except
      // after manage_task: the hook flushes just before one, since a status
      // change is when usage stops belonging to the task being left.
      if (surface !== 'remote') scheduleTokenUsageUpload({ force: name === 'manage_task' });
      return {
        content: [{ type: 'text', text: toText(result) }],
      };
    } catch (error) {
      const errMsg = error.message || String(error);
      log.error('Tool call failed', { tool: name, error: errMsg, durationMs: Date.now() - start });

      // An authentication failure is not an error the model should relay as
      // one — it is a request for the user to do something. Funnelled HERE, at
      // the single dispatch point, for the same reason the surface filter is:
      // every tool goes through it, so none of them can be missed or drift
      // (#2632). Only on the local surface; over the connector Claude owns the
      // OAuth and this advice would be wrong.
      //
      // Two changes from the first version (#2654), both from its first real
      // run:
      //
      // - It STARTS the sign-in, instead of telling the agent to call
      //   `authenticate`. The URL is what the user needs, and making it take a
      //   second tool call bought nothing.
      // - It is NOT flagged isError. Nothing is broken; the user has something
      //   to do. Clients differ in how they treat an error result — some drop
      //   its text or report the call as failed — and this text is the one
      //   thing that must reach the user.
      //
      // Except when EZMODO_API_KEY was the credential that got rejected: an
      // explicit key outranks OAuth, so a browser sign-in could not take
      // effect, and opening one would send the user on an errand that cannot
      // work. That case says so, and stays an error.
      if (surface !== 'remote' && isAuthFailure(error)) {
        if (getApiKey()) {
          return {
            content: [{ type: 'text', text: toText(signInRequired({
              reason: `EZMODO_API_KEY was rejected (${errMsg}). It takes precedence over a browser ` +
                'sign-in, so fix or unset it — signing in will not help while it is set.',
            })) }],
            isError: true,
          };
        }
        let payload;
        try {
          payload = await startSignIn({ reason: 'Not signed in to EzModo.' });
        } catch (signInError) {
          log.warn('Could not start sign-in from the dispatch funnel', { error: signInError.message });
          payload = signInRequired({ reason: errMsg });
        }
        return { content: [{ type: 'text', text: toText(payload) }] };
      }
      // Answered on EVERY surface, unlike the sign-in prompt above. Sign-in
      // advice is surface-specific because over the connector Claude owns the
      // OAuth; a missing workspace is ours either way, and a claude.ai user
      // hits it exactly as a local one does.
      if (isNoOrganization(error)) {
        return {
          content: [
            { type: 'text', text: toText(organizationRequired({ reason: errMsg })) },
          ],
          isError: true,
        };
      }
      // Checked separately from the branch above, never merged into it: these
      // two look alike from outside and their answers point opposite ways.
      if (isEmailAlreadyRegistered(error)) {
        return {
          content: [
            { type: 'text', text: toText(emailAlreadyRegistered({ reason: errMsg })) },
          ],
          isError: true,
        };
      }
      // A permission the credential lacks (#3095). Keyed on the API's code like
      // the two above; it used to reach the agent as a bare "Forbidden".
      if (error?.code === MISSING_SCOPE) {
        return {
          content: [
            {
              type: 'text',
              text: toText(permissionRequired({
                reason: errMsg,
                requiredScope: error.requiredScope,
                consentScope: error.consentScope,
                surface,
                usingApiKey: surface !== 'remote' && Boolean(getApiKey()),
              })),
            },
          ],
          isError: true,
        };
      }
      // Returned as content rather than thrown: a tool that fails is a result
      // the model can read and act on, not a transport error.
      return {
        content: [{ type: 'text', text: toText({ error: errMsg }) }],
        isError: true,
      };
    }
  });

  // Filtered by surface exactly as tools are, and for the same reason: `submit`
  // reads git SHAs and links commits, which a hosted server cannot do.
  server.setRequestHandler('prompts/list', async () => ({
    prompts: listPrompts(surface),
  }));

  server.setRequestHandler('prompts/get', async (request) => {
    const content = getPromptContent(request.params.name, request.params.arguments, surface);
    if (!content) {
      throw new Error(`Unknown prompt: ${request.params.name}`);
    }
    return {
      messages: [{ role: 'user', content: { type: 'text', text: content } }],
    };
  });

  return server;
}

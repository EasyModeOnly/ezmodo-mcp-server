/**
 * Sign-in tools for the LOCAL (stdio) server (#2632).
 *
 * Never served remotely: over the connector, Claude performs its own OAuth
 * before a single tool call is made, so an `authenticate` tool there would be
 * an inert second sign-in offering to confuse people with. See
 * lib/remote-tools.js.
 */

export const AUTH_TOOLS = [
  {
    name: 'authenticate',
    description: 'Sign this server in, or report who it is signed in as. Rarely needed: a tool called with no ' +
      'credential starts the browser sign-in itself and returns `authUrl`. SHOW THAT URL TO THE ' +
      'USER, then retry once they approve. `status` shows the account in use; `sign_out` switches ' +
      'accounts. Not needed with EZMODO_API_KEY.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['login', 'status', 'sign_out'],
          description: 'login (default): start sign-in, return the URL. status: the current credential. ' +
            'sign_out: forget stored tokens (not EZMODO_API_KEY or the CLI login).',
        },
      },
    },
  },
];

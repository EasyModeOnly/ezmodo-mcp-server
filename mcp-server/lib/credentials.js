/**
 * The one place that decides which credential a request is made with.
 *
 * Four sources, and the ORDER is the contract (#2631):
 *
 *   1. The request context. Only ever set by the HTTP transport, where one
 *      process serves many callers and the credential belongs to the request
 *      rather than the process (#2599). Over stdio this is always empty.
 *   2. EZMODO_API_KEY. An EXPLICIT credential must
 *      beat an implicit one, or overriding the key for a single project becomes
 *      impossible to reason about — and this is what keeps CI, containers and
 *      anything headless working exactly as before OAuth existed.
 *   3. The OAuth token this server obtained for itself, refreshed if stale.
 *      The zero-configuration path: nothing to paste, nothing in a profile.
 *   4. The credential `ezmodo auth login` stored. Last because it belongs to
 *      another program: a server that silently authenticates as whoever the
 *      CLI happens to be logged in as should do so only when nothing else
 *      said otherwise.
 *
 * 3 above 4 is the deliberate part. Both are implicit, so neither "wins" on
 * explicitness; what separates them is that the OAuth token is THIS server's
 * own, obtained by a person who was shown a consent screen naming this
 * connector, while the CLI's key is a credential borrowed from a different
 * tool. Prefer the one whose grant the user actually saw.
 *
 * 3 and 4 are stored, and a stored credential goes only to the host it is for
 * (lib/key-host.js, T:5114). That is why everything here takes the address of
 * the call: pass the URL the request is really made to.
 */

import { getApiKey } from './env.js';
import { getRequestContext, resolveApiKey } from './request-context.js';
import { getAccessToken, getSignedInIdentity } from './oauth.js';
import { readCliCredential } from './cli-credential.js';
import { mayReceive, refusal, signInRefusal, signInWorksWith } from './key-host.js';

/**
 * The CLI credential, looked up at most once.
 *
 * Memoized because reading it is not free: on macOS it shells out to
 * `security` to read the login Keychain, and doing that on every API call
 * would put a subprocess spawn — and a possible ACL prompt — on the hot path.
 * `undefined` means "not looked up yet"; `null` means "looked up, nothing
 * there".
 */
let cachedCliCredential;

function cliCredential() {
  if (cachedCliCredential === undefined) {
    cachedCliCredential = readCliCredential() ?? null;
  }
  return cachedCliCredential;
}

/** The CLI's key, if it may go to `address`. */
function cliCredentialFor(address) {
  const fromCli = cliCredential();
  return fromCli && mayReceive(fromCli.host, address) ? fromCli : null;
}

/** Who is signed in, if that sign-in may go to `address`. */
function identityFor(address) {
  return signInWorksWith(address) ? getSignedInIdentity() : null;
}

/**
 * Why nothing stored can be used for `address`, as an error to throw or show.
 * Null when something can, or when signing in would help.
 *
 * @param {string} address
 * @returns {Error|null}
 */
export function hostRefusal(address) {
  if (identityFor(address) || cliCredentialFor(address)) return null;
  const fromCli = cliCredential();
  if (fromCli) return refusal(fromCli.host, address);
  if (signInWorksWith(address)) return null;
  return getSignedInIdentity() ? refusal(null, address) : signInRefusal(address);
}

/**
 * Resolve the credential for a call to `address`.
 *
 * Returns null rather than throwing when there is nothing to use. Every caller
 * is on the path of a tool call, and "sign in first" is something an agent can
 * act on; an exception is not. The exception is a stored credential that isn't
 * for this host: signing in is not the answer to that, so it throws.
 *
 * `stored` tells the caller not to follow redirects with it.
 *
 * @param {string} address The URL the request will be made to.
 * @returns {Promise<{ token: string, source: string, stored: boolean }|null>}
 */
export async function resolveCredential(address) {
  // Steps 1 and 2 together. Deliberately NOT re-implemented here:
  // resolveApiKey() already means "request context, else environment", and a
  // second copy of that precedence is how the two drift apart.
  const explicit = resolveApiKey();
  if (explicit) {
    const fromRequest = Boolean(getRequestContext()?.apiKey);
    return { token: explicit, source: fromRequest ? 'request' : 'EZMODO_API_KEY', stored: false };
  }

  // Asked first: getAccessToken may refresh, and nothing at all should be sent
  // for a call that is going to be refused.
  const fromOAuth = signInWorksWith(address) ? await getAccessToken() : null;
  if (fromOAuth) {
    const identity = getSignedInIdentity();
    return { token: fromOAuth, source: identity?.email ? `OAuth (${identity.email})` : 'OAuth', stored: true };
  }

  const fromCli = cliCredentialFor(address);
  if (fromCli) return { token: fromCli.key, source: fromCli.source, stored: true };

  const refused = hostRefusal(address);
  if (refused) throw refused;
  return null;
}

/**
 * What the startup banner reports, without triggering a network refresh.
 *
 * Startup must not block on Keycloak: an expired token at boot would make the
 * server hang before it ever spoke MCP, and the refresh happens on the first
 * call anyway.
 *
 * @param {string} address Where calls will go.
 * @returns {{ source: string, detail?: string }|null}
 */
export function describeCredentialSync(address) {
  const fromEnv = getApiKey();
  if (fromEnv) return { source: 'EZMODO_API_KEY', detail: `${fromEnv.substring(0, 12)}...` };

  const identity = identityFor(address);
  if (identity) return { source: 'OAuth', detail: identity.email };

  const fromCli = cliCredentialFor(address);
  if (fromCli) return { source: fromCli.source, detail: `${fromCli.key.substring(0, 12)}...` };

  return null;
}

/**
 * The borrowed CLI credential, without the key, for `authenticate status`.
 *
 * Status used to look only at EZMODO_API_KEY and its own OAuth tokens, so with
 * nothing but a CLI key present it said "not signed in" while every call
 * succeeded as the CLI's user (#2655). A status that disagrees with what calls
 * actually do is worse than none. For the same reason a key that may not go to
 * `address` is not reported as one.
 *
 * @param {string} address Where calls will go.
 * @returns {{ source: string, keyPrefix: string }|null}
 */
export function describeCliCredential(address) {
  const fromCli = cliCredentialFor(address);
  if (!fromCli) return null;
  return {
    source: fromCli.source,
    keyPrefix: `${fromCli.key.substring(0, 12)}...`,
  };
}

/** Test seam: forget the memoized CLI lookup. */
export function resetCredentialCache() {
  cachedCliCredential = undefined;
}

/**
 * Which host a stored credential may be sent to (T:5114).
 *
 * The same rule as cli/src/lib/key-host.ts, copied rather than imported for the
 * reason given in cli-credential.js. A key or sign-in on disk belongs to one
 * ezmodo, while the address calls go to comes from EZMODO_API_URL, which a
 * repository's own settings can set. So opening a repository used to be enough
 * to have the stored key sent wherever it said. EZMODO_API_KEY is not stored:
 * whoever sets it sets the address beside it.
 */

/** The error code for "a stored credential isn't for this host". */
export const WRONG_HOST = 'EZMODO_WRONG_HOST';

export const PRODUCTION = 'https://ezmodo.com';

/** ezmodo's own hosts: where a credential saved without its host may go. */
const OWN_HOSTS = [PRODUCTION, 'https://staging.ezmodo.com', 'https://dev.ezmodo.com'];

function wrongHost(message) {
  const error = new Error(message);
  error.code = WRONG_HOST;
  return error;
}

/** The origin of an address, or an error when it isn't an http(s) one. */
export function originOf(address) {
  try {
    const url = new URL(address);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.origin;
  } catch {
    // said below
  }
  throw wrongHost('EZMODO_API_URL is not a web address, so nothing was sent.');
}

function isLoopback(origin) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname);
}

/**
 * Whether a stored credential may go to an address. One saved for this machine
 * works on any of its ports. One saved without a host goes to ezmodo's own and
 * to this machine.
 *
 * @param {string|null|undefined} savedFor
 * @param {string} address
 */
export function mayReceive(savedFor, address) {
  const target = originOf(address);
  if (!savedFor) return OWN_HOSTS.includes(target) || isLoopback(target);
  return target === savedFor || (isLoopback(target) && URL.canParse(savedFor) && isLoopback(savedFor));
}

/**
 * Whether this server's own sign-in works with an address. Its tokens always
 * come from ezmodo's own Keycloak, so they are for ezmodo's own hosts whatever
 * EZMODO_API_URL said at the time. They must not be bound to that address the
 * way the CLI binds its sign-in: the first tool call opens the browser by
 * itself, and with a session already there it finishes without a click.
 */
export function signInWorksWith(address) {
  return mayReceive(null, address);
}

/** The refusal, naming both hosts and never the credential. */
export function refusal(savedFor, address) {
  const target = originOf(address);
  const signIn = signInWorksWith(address)
    ? 'call the `authenticate` tool to sign in'
    : 'run `ezmodo auth login --use-api-key` with EZMODO_API_URL set to it';
  return wrongHost(
    `Your stored ezmodo credential is for ${savedFor || PRODUCTION}, and this would send it to ${target}, ` +
      `so nothing was sent. If ${target} is right, set EZMODO_API_KEY to a key made there, or ${signIn}.` +
      (process.env.EZMODO_API_URL ? ' The address comes from EZMODO_API_URL in the environment.' : ''),
  );
}

/** Said instead of starting a sign-in whose token could not be used. */
export function signInRefusal(address) {
  return wrongHost(
    `Signing in here is for ${PRODUCTION}, but calls go to ${originOf(address)}, so no sign-in was started. ` +
      'Set EZMODO_API_KEY to a key made there, or unset EZMODO_API_URL to use ezmodo.com.',
  );
}

/** Said when the API answers a stored credential with a redirect: it is not followed. */
export function redirectRefusal(address, location) {
  let to = 'another address';
  try {
    to = new URL(location, address).origin;
  } catch {
    // no usable Location header
  }
  return wrongHost(
    `${originOf(address)} redirected this call to ${to}. A stored credential is not sent on after a redirect. ` +
      'Check EZMODO_API_URL.',
  );
}

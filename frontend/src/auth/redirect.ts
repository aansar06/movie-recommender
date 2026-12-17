/**
 * Where to send people around sign-in (plan Section 21, A42).
 *
 * A protected page sends a signed-out visitor to /login?next=<where they were>.
 * After sign-in, `next` is followed only if it stays on this site. Otherwise a
 * crafted link like /login?next=https://evil.example would bounce a freshly
 * signed-in user to another site: an open redirect.
 */

export const LOGIN_PATH = '/login'

/** The login URL that brings the user back to `location` afterwards. */
export function loginPathFor(location: { pathname: string; search: string; hash: string }) {
  const here = `${location.pathname}${location.search}${location.hash}`
  return `${LOGIN_PATH}?next=${encodeURIComponent(here)}`
}

/**
 * The path to go to after sign-in: `next` if it is on this site, else "/".
 *
 * The browser's own URL parser decides rather than string checks, so it also
 * handles "//host", "/\host", "javascript:" URLs, and tabs or newlines hidden
 * inside the value (the parser strips them, which can turn "/\t/evil" into
 * "//evil"). Encoded forms like "/%2F%2Fevil.example" parse as a path on this
 * site, so following them is safe.
 */
export function safeRedirectPath(next: string | null, origin = window.location.origin): string {
  if (!next) return '/'
  let url: URL
  try {
    url = new URL(next, origin)
  } catch {
    return '/'
  }
  if (url.origin !== origin) return '/'
  return `${url.pathname}${url.search}${url.hash}`
}

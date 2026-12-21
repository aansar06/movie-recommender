import type { Session } from '@supabase/supabase-js'

/**
 * Sign-in methods Supabase records in the access token's `amr` claim for our
 * emailed links: "magiclink" for sign-up links, "recovery" for reset links
 * (checked locally 2026-12-21). Passwords record "password", Google "oauth".
 */
const LINK_METHODS = new Set(['magiclink', 'recovery'])

interface AmrEntry {
  method: string
  timestamp: number
}

function isAmrEntry(value: unknown): value is AmrEntry {
  return (
    typeof value === 'object' &&
    value !== null &&
    'method' in value &&
    typeof value.method === 'string' &&
    'timestamp' in value &&
    typeof value.timestamp === 'number'
  )
}

/** The access token's `amr` entries, or none if the token can't be read. */
function signInMethods(accessToken: string): AmrEntry[] {
  try {
    const payload = accessToken.split('.')[1] ?? ''
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    const claims: unknown = JSON.parse(atob(base64))
    if (typeof claims !== 'object' || claims === null || !('amr' in claims)) return []
    return Array.isArray(claims.amr) ? claims.amr.filter(isAmrEntry) : []
  } catch {
    return []
  }
}

/**
 * Whether this session began with an emailed link opened within the last
 * `windowMinutes` (A53). A refresh keeps the original sign-in time, so an old
 * session cannot pass by refreshing.
 *
 * This only decides what the page shows; the token is not verified here.
 * Supabase enforces the server-side part: with require_current_password on,
 * a session that did not start from a link must give the current password.
 */
export function signedInByRecentLink(
  session: Session,
  nowMs: number,
  windowMinutes: number,
): boolean {
  const oldestAllowed = nowMs / 1000 - windowMinutes * 60
  return signInMethods(session.access_token).some(
    (entry) => LINK_METHODS.has(entry.method) && entry.timestamp >= oldestAllowed,
  )
}

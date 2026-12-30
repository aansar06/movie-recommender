/**
 * Reads the error Supabase Auth puts in an email link's redirect when the link
 * cannot be used, or in a Google sign-in's return when it failed (plan Section 21, A45), e.g.
 * /auth/callback?error=access_denied&error_code=otp_expired&error_description=...
 * Supabase may use the query string or the #fragment, so both are checked.
 */

export type LinkError = 'expired' | 'invalid'

// Codes Supabase uses for a link that was valid once: too old, or already used.
const EXPIRED_CODES = new Set(['otp_expired', 'flow_state_expired', 'flow_state_not_found'])

export function readLinkError(search: string, hash: string): LinkError | null {
  const params = errorParams(search, hash)
  if (!params) return null
  return EXPIRED_CODES.has(params.get('error_code') ?? '') ? 'expired' : 'invalid'
}

export type GoogleError = 'cancelled' | 'failed'

/**
 * The same, for a return from Google sign-in. Choosing Cancel on Google's
 * screen comes back as `error=access_denied` with no `error_code`; Supabase's
 * own failures carry one (checked locally 2026-12-30).
 */
export function readGoogleError(search: string, hash: string): GoogleError | null {
  const params = errorParams(search, hash)
  if (!params) return null
  return params.get('error') === 'access_denied' && !params.get('error_code')
    ? 'cancelled'
    : 'failed'
}

function errorParams(search: string, hash: string): URLSearchParams | null {
  for (const params of [new URLSearchParams(search), new URLSearchParams(hash.replace(/^#/, ''))]) {
    if (params.has('error') || params.has('error_code')) return params
  }
  return null
}

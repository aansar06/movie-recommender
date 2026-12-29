/**
 * Reads the error Supabase Auth puts in an email link's redirect when the link
 * cannot be used (plan Section 21, A45), e.g.
 * /auth/callback?error=access_denied&error_code=otp_expired&error_description=...
 * Supabase may use the query string or the #fragment, so both are checked.
 */

export type LinkError = 'expired' | 'invalid'

// Codes Supabase uses for a link that was valid once: too old, or already used.
const EXPIRED_CODES = new Set(['otp_expired', 'flow_state_expired', 'flow_state_not_found'])

export function readLinkError(search: string, hash: string): LinkError | null {
  for (const params of [new URLSearchParams(search), new URLSearchParams(hash.replace(/^#/, ''))]) {
    if (params.has('error') || params.has('error_code')) {
      return EXPIRED_CODES.has(params.get('error_code') ?? '') ? 'expired' : 'invalid'
    }
  }
  return null
}

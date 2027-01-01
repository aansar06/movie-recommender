/**
 * Auth errors from Supabase and from our API, reduced to the few cases the screens explain.
 *
 * "invalid_credentials" covers both a wrong password and an unknown email, so
 * sign-in never reveals which emails have accounts (plan Section 21, A49).
 */
export type AuthErrorKind =
  | 'invalid_credentials'
  | 'email_not_confirmed'
  | 'weak_password'
  | 'same_password'
  | 'link_needed'
  | 'invalid_email'
  | 'rate_limited'
  | 'signup_unavailable'
  | 'demo_busy'
  | 'demo_unavailable'
  | 'network'
  | 'unknown'

// Partial: most codes are not listed, and a lookup may find nothing.
const KIND_BY_CODE: Partial<Record<string, AuthErrorKind>> = {
  invalid_credentials: 'invalid_credentials',
  user_not_found: 'invalid_credentials',
  email_not_confirmed: 'email_not_confirmed',
  weak_password: 'weak_password',
  same_password: 'same_password',
  // require_current_password refused a session that didn't start from a link (A53).
  current_password_required: 'link_needed',
  email_address_invalid: 'invalid_email',
  validation_failed: 'invalid_email',
  over_request_rate_limit: 'rate_limited',
  over_email_send_rate_limit: 'rate_limited',
  // Our API's codes, from POST /api/v1/auth/signup (A52).
  invalid_email: 'invalid_email',
  validation_error: 'invalid_email',
  rate_limited: 'rate_limited',
  // A 503 from the sign-up endpoint: temporary, like A40's auth_unavailable.
  // Only our API sends this code, so other pages never show a sign-up message.
  auth_unavailable: 'signup_unavailable',
  // From POST /api/v1/demo/session (A56): other clicks held the demo's turn
  // too long, or Auth or the database is down.
  demo_busy: 'demo_busy',
  demo_unavailable: 'demo_unavailable',
  network_error: 'network',
}

/** Map a Supabase AuthError, an ApiError, or anything thrown to a kind of failure. */
export function toAuthErrorKind(error: unknown): AuthErrorKind {
  if (typeof error !== 'object' || error === null) return 'unknown'
  const code = 'code' in error && typeof error.code === 'string' ? error.code : ''
  const known = KIND_BY_CODE[code]
  if (known) return known
  // supabase-js reports a failed connection as a retryable error with status 0.
  if ('name' in error && error.name === 'AuthRetryableFetchError') return 'network'
  if ('status' in error && error.status === 429) return 'rate_limited'
  return 'unknown'
}

/** What a page shows for each kind. */
export const AUTH_ERROR_MESSAGES: Record<AuthErrorKind, string> = {
  invalid_credentials: 'Email or password is incorrect.',
  // Accepted exception to A49: only reachable with the correct password.
  email_not_confirmed:
    'Confirm your email first: open the link we sent you. If you can’t find it, check your spam folder.',
  weak_password: 'Choose a password with at least 8 characters.',
  same_password: 'Choose a different password from the one you have now.',
  link_needed:
    'For your security, open a new link from your email to choose a password: reset your password to get one.',
  invalid_email: 'Enter a valid email address.',
  rate_limited: 'Too many attempts. Wait a minute, then try again.',
  signup_unavailable: 'Sign-up is temporarily unavailable. Try again in a minute.',
  demo_busy: 'The demo is busy right now. Try again in a moment.',
  demo_unavailable: 'The demo is temporarily unavailable. Try again in a minute.',
  network: 'Couldn’t reach the server. Check your connection and try again.',
  unknown: 'Something went wrong. Try again.',
}

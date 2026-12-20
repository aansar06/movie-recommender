/**
 * The auth calls the screens make, in one place so tests can replace them.
 * Session changes reach the app through AuthProvider's onAuthStateChange.
 */
import { api } from '@/api/api'
import { unwrap } from '@/api/client'
import { type AuthErrorKind, toAuthErrorKind } from '@/auth/auth-errors'
import { supabase } from '@/lib/supabase'

/** null on success, or the kind of failure. */
export type AuthResult = AuthErrorKind | null

/** Sign out of this browser only; other devices stay signed in (A47). */
export async function signOutLocally(): Promise<void> {
  await supabase.auth.signOut({ scope: 'local' })
}

/**
 * How finishing an email-link sign-in ended (A45). 'too_late' means Supabase
 * accepted the link, but the pending sign-in it was paired with had expired
 * (about 5 minutes locally), so the person needs a new link.
 */
export type ExchangeResult = 'ok' | 'too_late' | 'failed'

const TOO_LATE_CODES = new Set(['flow_state_expired', 'flow_state_not_found'])

/** Finish a PKCE sign-in from an email link (A45). */
export async function exchangeCodeForSession(code: string): Promise<ExchangeResult> {
  const { error } = await supabase.auth.exchangeCodeForSession(code)
  if (error === null) return 'ok'
  return error.code !== undefined && TOO_LATE_CODES.has(error.code) ? 'too_late' : 'failed'
}

/** Where email links land: the callback exchanges their one-time code (A44). */
export function callbackUrl(next = '/'): string {
  return `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`
}

/**
 * Email sign-up (plan Section 21, A52): our API makes sure an account exists,
 * with no password, then Supabase emails a sign-in link. The link leads to
 * /set-password, so whoever opens it is the one who chooses the password.
 * New and existing addresses get the same answer and an email either way (A49).
 * "Send again" calls this again.
 */
export async function signUp(email: string): Promise<AuthResult> {
  const address = email.trim()
  try {
    await unwrap(api.POST('/api/v1/auth/signup', { body: { email: address } }))
    const { error } = await supabase.auth.signInWithOtp({
      email: address,
      // The API created the account; never let this call create one (A52).
      options: { shouldCreateUser: false, emailRedirectTo: callbackUrl('/set-password') },
    })
    return error ? toAuthErrorKind(error) : null
  } catch (error) {
    return toAuthErrorKind(error)
  }
}

export async function signInWithPassword(email: string, password: string): Promise<AuthResult> {
  try {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return error ? toAuthErrorKind(error) : null
  } catch (error) {
    return toAuthErrorKind(error)
  }
}

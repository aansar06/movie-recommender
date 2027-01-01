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

/**
 * Where email links and Google sign-ins land: the callback exchanges their
 * one-time code (A44). Google returns are marked `via=google`, because Supabase
 * reports a cancelled Google sign-in as `error=access_denied`, which email
 * links also use, and the callback words the two differently.
 */
export function callbackUrl(next = '/', via?: 'google'): string {
  const marker = via ? `&via=${via}` : ''
  return `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}${marker}`
}

/**
 * Google sign-in (plan Section 13): supabase-js sends the browser to Google,
 * which returns through Supabase to /auth/callback with a one-time code (PKCE,
 * A45). A Google email that matches an existing account joins it (A55).
 * Resolves only if the browser could not be sent.
 */
export async function signInWithGoogle(next: string): Promise<AuthResult> {
  try {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: callbackUrl(next, 'google') },
    })
    return error ? toAuthErrorKind(error) : null
  } catch (error) {
    return toAuthErrorKind(error)
  }
}

/**
 * "Try the demo" (plan Section 13, A56): our API resets the shared demo
 * account and signs in to it server-side, so no demo password ever reaches the
 * browser; the browser only stores the session it hands back.
 */
export async function startDemo(): Promise<AuthResult> {
  try {
    const tokens = await unwrap(api.POST('/api/v1/demo/session'))
    const { error } = await supabase.auth.setSession(tokens)
    return error ? toAuthErrorKind(error) : null
  } catch (error) {
    return toAuthErrorKind(error)
  }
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

/**
 * Ask for a password-reset link, which leads to /set-password (A45, A52).
 *
 * Only a failed connection or a malformed address is reported. Every other
 * answer counts as sent, because Supabase's other refusals happen only for
 * addresses that have an account: a quick repeat gets 429 for an existing
 * account but 200 for an unknown one (checked locally 2026-12-21). Showing
 * them would reveal which emails have accounts (A49).
 */
export async function requestPasswordReset(email: string): Promise<AuthResult> {
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: callbackUrl('/set-password'),
    })
    return error ? onlyUnrevealing(toAuthErrorKind(error)) : null
  } catch (error) {
    return onlyUnrevealing(toAuthErrorKind(error))
  }
}

function onlyUnrevealing(kind: AuthErrorKind): AuthResult {
  return kind === 'network' || kind === 'invalid_email' ? kind : null
}

/** Set the signed-in user's password (A52). Needs the session from an emailed link. */
export async function choosePassword(password: string): Promise<AuthResult> {
  try {
    const { error } = await supabase.auth.updateUser({ password })
    return error ? toAuthErrorKind(error) : null
  } catch (error) {
    return toAuthErrorKind(error)
  }
}

/**
 * End every other session of this user (A52), such as one opened with a
 * password someone planted before the owner chose theirs. Resolves to whether
 * it worked.
 */
export async function signOutOtherSessions(): Promise<boolean> {
  try {
    const { error } = await supabase.auth.signOut({ scope: 'others' })
    return error === null
  } catch {
    return false
  }
}

/** Sign out in every browser, this one included. Resolves to whether it worked. */
export async function signOutEverywhere(): Promise<boolean> {
  try {
    const { error } = await supabase.auth.signOut({ scope: 'global' })
    return error === null
  } catch {
    return false
  }
}

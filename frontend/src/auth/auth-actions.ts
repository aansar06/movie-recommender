/**
 * The auth calls the screens make, in one place so tests can replace them.
 * Session changes reach the app through AuthProvider's onAuthStateChange.
 */
import { supabase } from '@/lib/supabase'

/** Sign out of this browser only; other devices stay signed in (A47). */
export async function signOutLocally(): Promise<void> {
  await supabase.auth.signOut({ scope: 'local' })
}

/** Finish a PKCE sign-in from an email link. Resolves to whether it worked (A45). */
export async function exchangeCodeForSession(code: string): Promise<boolean> {
  const { error } = await supabase.auth.exchangeCodeForSession(code)
  return error === null
}

import { createApiClient } from '@/api/client'
import { SESSION_EXPIRED, sessionExpired } from '@/auth/session-expired'
import { env } from '@/lib/env'
import { supabase } from '@/lib/supabase'

/** The app's API client, wired to supabase-js for its session (A40). */
export const api = createApiClient(env.apiUrl, {
  // getSession() refreshes the access token first if it has expired.
  async getAccessToken() {
    const { data } = await supabase.auth.getSession()
    return data.session?.access_token ?? null
  },
  async refreshAccessToken() {
    const { data, error } = await supabase.auth.refreshSession()
    return error ? null : (data.session?.access_token ?? null)
  },
  async onSessionExpired() {
    // "local": forget the session in this browser. The server already rejects
    // the token, so there is nothing to revoke there.
    await supabase.auth.signOut({ scope: 'local' })
    sessionExpired.dispatchEvent(new Event(SESSION_EXPIRED))
  },
})

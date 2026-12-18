import { createClient } from '@supabase/supabase-js'

import { env } from '@/lib/env'

/**
 * Supabase in the browser is for auth only: sign-in, sign-up, sessions and
 * token refresh (plan Section 3). All data goes through our API, never through
 * supabase-js queries; the tables have no policies for browser roles anyway.
 *
 * supabase-js keeps the session in localStorage and refreshes the access token
 * before it expires.
 */
export const supabase = createClient(env.supabaseUrl, env.supabasePublishableKey, {
  auth: {
    // Email links carry a one-time code, never tokens (plan Section 21, A45).
    flowType: 'pkce',
    // /auth/callback exchanges the code itself (A44), so supabase-js must not
    // also try on page load: the second exchange of a one-time code would fail.
    detectSessionInUrl: false,
  },
})

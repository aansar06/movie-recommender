import { createApiClient } from '@/api/client'
import { env } from '@/lib/env'
import { supabase } from '@/lib/supabase'

/**
 * The app's API client. getSession() returns the stored session and refreshes
 * the access token first if it has expired, so calls carry a valid token.
 */
export const api = createApiClient(env.apiUrl, async () => {
  const { data } = await supabase.auth.getSession()
  return data.session?.access_token ?? null
})

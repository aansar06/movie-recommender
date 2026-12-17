import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useEffect, useRef, useState } from 'react'

import { AuthContext, type AuthState } from '@/auth/auth-context'
import { supabase } from '@/lib/supabase'

/** The part of supabase-js the provider uses; tests pass a fake. */
export type SessionSource = Pick<SupabaseClient['auth'], 'onAuthStateChange'>

function stateFor(session: Session | null): AuthState {
  return session ? { status: 'signedIn', session } : { status: 'signedOut', session: null }
}

/**
 * Keeps the app's view of the session in sync with Supabase: sign-in, sign-out,
 * token refresh, and changes made in another tab.
 */
export function AuthProvider({
  children,
  auth = supabase.auth,
}: {
  children: ReactNode
  auth?: SessionSource
}) {
  const [state, setState] = useState<AuthState>({ status: 'loading', session: null })
  const queryClient = useQueryClient()
  const userIdRef = useRef<string | null>(null)

  useEffect(() => {
    // supabase-js calls back immediately with INITIAL_SESSION, then on every
    // change. Do not call supabase-js from inside this callback: it runs while
    // supabase-js holds its auth lock.
    const { data } = auth.onAuthStateChange((_event, session) => {
      const userId = session?.user.id ?? null
      // A different user (or none) must never see the previous user's cached
      // data, such as their likes.
      if (userIdRef.current !== null && userIdRef.current !== userId) {
        queryClient.clear()
      }
      userIdRef.current = userId
      setState(stateFor(session))
    })
    return () => {
      data.subscription.unsubscribe()
    }
  }, [auth, queryClient])

  return <AuthContext value={state}>{children}</AuthContext>
}

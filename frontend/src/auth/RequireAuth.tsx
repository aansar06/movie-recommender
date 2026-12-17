import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'

import { loginPathFor } from '@/auth/redirect'
import { useAuth } from '@/auth/useAuth'

/**
 * Wraps a page that needs a signed-in user. Signed-out visitors go to sign-in,
 * which brings them back here afterwards (plan Section 21, A42).
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const auth = useAuth()
  const location = useLocation()

  // Until Supabase reports the stored session, the user may well be signed in:
  // redirecting now would bounce them to sign-in on every page load.
  if (auth.status === 'loading') return null
  if (auth.status === 'signedOut') {
    return <Navigate to={loginPathFor(location)} replace />
  }
  return children
}

import { useState } from 'react'
import { Link, useLocation } from 'react-router'

import { signOutLocally } from '@/auth/auth-actions'
import { loginPathFor } from '@/auth/redirect'
import { useAuth } from '@/auth/useAuth'
import { Button, buttonVariants } from '@/components/ui/button'

// Pages where "Sign in" should not send people back to themselves afterwards.
const AUTH_PAGES = new Set(['/login', '/signup', '/forgot-password', '/reset-password', '/auth/callback'])

/**
 * Placeholder header until Milestone 4 restyles it (plan Section 21, A26, A47).
 */
export function AppHeader() {
  const auth = useAuth()
  const location = useLocation()
  const [signingOut, setSigningOut] = useState(false)

  const signInPath = AUTH_PAGES.has(location.pathname) ? '/login' : loginPathFor(location)

  async function signOut() {
    setSigningOut(true)
    try {
      await signOutLocally()
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <header className="border-b">
      <nav aria-label="Main" className="mx-auto flex max-w-5xl items-center justify-between gap-4 p-4">
        <Link to="/" className="font-semibold">
          Movie Recommender
        </Link>
        {auth.status === 'signedIn' && (
          <div className="flex items-center gap-3">
            <span className="text-sm text-muted-foreground">{auth.session.user.email}</span>
            <Button variant="outline" onClick={() => void signOut()} disabled={signingOut}>
              {signingOut ? 'Signing out…' : 'Sign out'}
            </Button>
          </div>
        )}
        {auth.status === 'signedOut' && (
          <div className="flex items-center gap-2">
            <Link to={signInPath} className={buttonVariants({ variant: 'ghost' })}>
              Sign in
            </Link>
            <Link to="/signup" className={buttonVariants()}>
              Sign up
            </Link>
          </div>
        )}
      </nav>
    </header>
  )
}

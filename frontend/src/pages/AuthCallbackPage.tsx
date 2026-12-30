import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'

import { exchangeCodeForSession } from '@/auth/auth-actions'
import { type LinkError, readGoogleError, readLinkError } from '@/auth/link-errors'
import { safeRedirectPath } from '@/auth/redirect'
import { buttonVariants } from '@/components/ui/button'

type Failure = LinkError | 'exchange_failed' | 'exchange_too_late' | 'google_cancelled' | 'google_failed'

const MESSAGES: Record<Failure, { title: string; body: string }> = {
  expired: {
    title: 'This link has expired or was already used',
    body: 'Each link works once and only for a limited time. Sign in, or ask for a new link.',
  },
  invalid: {
    title: 'This link isn’t valid',
    body: 'Sign in, or ask for a new link.',
  },
  // Supabase accepted the link, but the sign-in it starts had expired (about
  // 5 minutes). New email accounts have no password yet (A52), so the way on
  // is a new link, not signing in.
  exchange_too_late: {
    title: 'This link was opened too late',
    body:
      'Links only work for a few minutes after you ask for them. Ask for a new one: ' +
      'sign up again with the same email, or reset your password.',
  },
  exchange_failed: {
    title: 'We couldn’t sign you in with this link',
    body:
      'Links only work in the browser where you asked for them. Open it there, or ask ' +
      'for a new link.',
  },
  // Returns from Google sign-in (marked via=google) have no link to renew.
  google_cancelled: {
    title: 'Google sign-in was cancelled',
    body: 'You weren’t signed in. Try again, or sign in with your email.',
  },
  google_failed: {
    title: 'We couldn’t sign you in with Google',
    body: 'Try again, or sign in with your email.',
  },
}

/**
 * Finishes every sign-in that arrives by email link or returns from Google
 * (plan Section 21, A44, A45): exchanges the one-time code for a session, then
 * goes to `next`, which must stay on this site (A42). A return that carries an
 * error signs no one in.
 */
export function AuthCallbackPage() {
  const location = useLocation()
  const navigate = useNavigate()
  // Decided before any effect runs: a link that carries an error, or no code
  // at all, never reaches the exchange.
  const viaGoogle = new URLSearchParams(location.search).get('via') === 'google'
  const [failure, setFailure] = useState<Failure | null>(() => {
    if (viaGoogle) {
      const googleError = readGoogleError(location.search, location.hash)
      if (googleError) return `google_${googleError}`
    } else {
      const linkError = readLinkError(location.search, location.hash)
      if (linkError) return linkError
    }
    if (new URLSearchParams(location.search).get('code')) return null
    return viaGoogle ? 'google_failed' : 'invalid'
  })
  // A code works once; React's StrictMode runs effects twice in development.
  const started = useRef(false)
  const errorHeading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (failure !== null || started.current) return
    started.current = true

    const params = new URLSearchParams(location.search)
    const code = params.get('code') ?? ''
    void exchangeCodeForSession(code).then((result) => {
      if (result === 'ok') {
        void navigate(safeRedirectPath(params.get('next')), { replace: true })
      } else if (viaGoogle) {
        setFailure('google_failed')
      } else {
        setFailure(result === 'too_late' ? 'exchange_too_late' : 'exchange_failed')
      }
    })
  }, [failure, location.search, navigate, viaGoogle])

  // Move focus to the error so keyboard and screen-reader users land on it.
  useEffect(() => {
    if (failure !== null) errorHeading.current?.focus()
  }, [failure])

  if (failure === null) {
    return (
      <main className="mx-auto max-w-md p-6">
        <p role="status">Signing you in…</p>
      </main>
    )
  }

  const message = MESSAGES[failure]
  return (
    <main className="mx-auto flex max-w-md flex-col gap-4 p-6">
      <div role="alert" className="flex flex-col gap-2">
        <h1 ref={errorHeading} tabIndex={-1} className="text-2xl font-semibold tracking-tight">
          {message.title}
        </h1>
        <p className="text-muted-foreground">{message.body}</p>
      </div>
      <div className="flex gap-2">
        <Link to="/login" className={buttonVariants()}>
          Sign in
        </Link>
        {!viaGoogle && (
          <Link to="/forgot-password" className={buttonVariants({ variant: 'outline' })}>
            Reset password
          </Link>
        )}
      </div>
    </main>
  )
}

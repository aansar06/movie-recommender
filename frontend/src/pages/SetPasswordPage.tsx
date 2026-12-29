import type { Session } from '@supabase/supabase-js'
import { type SubmitEvent, useState } from 'react'
import { Link, useNavigate } from 'react-router'

import {
  choosePassword,
  signInWithPassword,
  signOutEverywhere,
  signOutOtherSessions,
} from '@/auth/auth-actions'
import { AUTH_ERROR_MESSAGES, type AuthErrorKind } from '@/auth/auth-errors'
import { signedInByRecentLink } from '@/auth/recent-link-sign-in'
import { useAuth } from '@/auth/useAuth'
import { AuthCard } from '@/components/auth/AuthCard'
import { FormAlert } from '@/components/auth/FormAlert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { settings } from '@/lib/settings'

/**
 * Choose a password, after opening a sign-up or reset link (plan Section 21,
 * A52). The link's session proves the person owns the inbox.
 *
 * Only a session that began with an emailed link in the last few minutes may
 * use it (A53), so someone at an unlocked, signed-in browser cannot change the
 * password without the inbox. After saving, the page signs in again with the
 * new password, so this browser's session no longer counts as a link session,
 * then signs out every other session: the old link session and any opened with
 * a password someone planted.
 */
export function SetPasswordPage() {
  const auth = useAuth()
  // Judged on arrival, so the form does not vanish mid-typing.
  const [arrivedAt] = useState(() => Date.now())
  // Once allowed, stay on the form for this visit: signing in again after
  // saving replaces the link session, which would otherwise hide the result.
  const [allowed, setAllowed] = useState(false)

  // Until Supabase reports the session, the visitor may well have one.
  if (auth.status === 'loading') {
    return (
      <AuthCard title="Choose a password">
        <p role="status">Checking your link…</p>
      </AuthCard>
    )
  }
  if (!allowed) {
    if (auth.status === 'signedOut' || !recentLink(auth.session, arrivedAt)) return <NeedsLink />
    // React's pattern for state derived from props: set during render, guarded.
    setAllowed(true)
    return null
  }
  return <ChoosePasswordForm email={auth.session?.user.email ?? ''} />
}

function recentLink(session: Session, nowMs: number): boolean {
  return signedInByRecentLink(session, nowMs, settings.setPasswordLinkWindowMinutes)
}

function NeedsLink() {
  return (
    <AuthCard title="Open the link from your email">
      <p>
        To choose a password, open a link we emailed you, in this browser. For your security, a
        link only lets you do this for a few minutes after you open it.
      </p>
      <p className="text-sm text-muted-foreground">
        Link expired or lost? Ask for a new one by signing up again with the same email, or by
        resetting your password.
      </p>
      <div className="flex flex-wrap gap-2">
        <Link to="/forgot-password" className="text-sm underline">
          Reset password
        </Link>
        <Link to="/signup" className="text-sm underline">
          Sign up
        </Link>
      </div>
    </AuthCard>
  )
}

function ChoosePasswordForm({ email }: { email: string }) {
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<AuthErrorKind | null>(null)
  // The password is saved but a sign-out failed, so sessions may still be
  // open: "others" after signing in again, "everywhere" when that failed too.
  const [stuckSignOut, setStuckSignOut] = useState<'others' | 'everywhere' | null>(null)

  async function signOutOthers() {
    setPending(true)
    const signedOut = await signOutOtherSessions()
    setPending(false)
    if (signedOut) {
      void navigate('/', { replace: true })
    } else {
      setStuckSignOut('others')
    }
  }

  async function signOutAll() {
    setPending(true)
    const signedOut = await signOutEverywhere()
    setPending(false)
    if (signedOut) {
      void navigate('/login', { replace: true, state: { passwordSaved: true } })
    } else {
      // A failed sign-out leaves the link session in this browser, still able
      // to change the password without the current one (A53): do not move on
      // as if it had ended.
      setStuckSignOut('everywhere')
    }
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError(null)
    const result = await choosePassword(password)
    if (result) {
      setPending(false)
      setError(result)
      return
    }
    // A link session keeps its link record for life; a password sign-in ends
    // that exemption from require_current_password (A53).
    if ((await signInWithPassword(email, password)) !== null) {
      // The password is saved, but this browser still holds the link session:
      // end every session and let the person sign in with the new password.
      await signOutAll()
      return
    }
    await signOutOthers()
  }

  if (stuckSignOut) {
    return (
      <AuthCard title="Password saved">
        <FormAlert
          id="sign-out-error"
          message={
            stuckSignOut === 'others'
              ? 'Your password is saved, but we couldn’t sign you out on your other devices.'
              : 'Your password is saved, but we couldn’t sign you out. Check your connection and try again.'
          }
        />
        <Button
          type="button"
          disabled={pending}
          onClick={() => void (stuckSignOut === 'others' ? signOutOthers() : signOutAll())}
        >
          {pending ? 'Trying again…' : 'Try again'}
        </Button>
      </AuthCard>
    )
  }

  const passwordProblem = error === 'weak_password' || error === 'same_password'

  return (
    <AuthCard title="Choose a password">
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
        <FormAlert id="set-password-error" message={error ? AUTH_ERROR_MESSAGES[error] : null} />
        <div className="flex flex-col gap-2">
          <Label htmlFor="new-password">New password</Label>
          <Input
            id="new-password"
            type="password"
            autoComplete="new-password"
            required
            minLength={settings.minPasswordLength}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value)
            }}
            aria-invalid={passwordProblem || undefined}
            aria-describedby={
              passwordProblem ? 'new-password-hint set-password-error' : 'new-password-hint'
            }
          />
          <p id="new-password-hint" className="text-sm text-muted-foreground">
            At least {settings.minPasswordLength} characters. Saving it signs you out on your other
            devices.
          </p>
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : 'Save password'}
        </Button>
      </form>
    </AuthCard>
  )
}

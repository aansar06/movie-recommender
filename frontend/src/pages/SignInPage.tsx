import { type SubmitEvent, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'

import { signInWithPassword } from '@/auth/auth-actions'
import { AUTH_ERROR_MESSAGES, type AuthErrorKind } from '@/auth/auth-errors'
import { safeRedirectPath } from '@/auth/redirect'
import { useAuth } from '@/auth/useAuth'
import { AuthCard } from '@/components/auth/AuthCard'
import { FormAlert } from '@/components/auth/FormAlert'
import { GoogleSignIn } from '@/components/auth/GoogleSignIn'
import { TryDemo } from '@/components/auth/TryDemo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

/**
 * Google first, then email and password (plan Section 12); afterwards, back to
 * a safe `next` (A42).
 */
export function SignInPage() {
  const auth = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const destination = safeRedirectPath(searchParams.get('next'))
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<AuthErrorKind | null>(null)
  // Sent here by /set-password when signing in again after saving failed (A53).
  const location = useLocation()
  const state: unknown = location.state
  const passwordSaved =
    typeof state === 'object' &&
    state !== null &&
    'passwordSaved' in state &&
    state.passwordSaved === true

  // Already signed in: nothing to do here. Not when /set-password sent us: it
  // is ending the session, which may not have been reported yet (A53).
  if (auth.status === 'signedIn' && !passwordSaved) return <Navigate to={destination} replace />

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError(null)
    const result = await signInWithPassword(email, password)
    setPending(false)
    if (result) {
      setError(result)
    } else {
      void navigate(destination, { replace: true })
    }
  }

  const emailProblem = error === 'invalid_email'

  return (
    <AuthCard title="Sign in">
      <GoogleSignIn next={destination} />
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
        {passwordSaved && !error && (
          <p role="status" className="text-sm">
            Your password is saved. Sign in with it to continue.
          </p>
        )}
        <FormAlert id="signin-error" message={error ? AUTH_ERROR_MESSAGES[error] : null} />
        <div className="flex flex-col gap-2">
          <Label htmlFor="signin-email">Email</Label>
          <Input
            id="signin-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => {
              setEmail(event.target.value)
            }}
            aria-invalid={emailProblem || undefined}
            aria-describedby={emailProblem ? 'signin-error' : undefined}
          />
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="signin-password">Password</Label>
            <Link to="/forgot-password" className="text-sm underline">
              Forgot password?
            </Link>
          </div>
          <Input
            id="signin-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => {
              setPassword(event.target.value)
            }}
          />
        </div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <TryDemo next={destination} />
      <p className="text-sm text-muted-foreground">
        No account yet?{' '}
        <Link to="/signup" className="underline">
          Create one
        </Link>
      </p>
    </AuthCard>
  )
}

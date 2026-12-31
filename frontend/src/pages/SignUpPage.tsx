import { type RefObject, type SubmitEvent, useEffect, useRef, useState } from 'react'
import { Link, Navigate } from 'react-router'

import { signUp } from '@/auth/auth-actions'
import { AUTH_ERROR_MESSAGES, type AuthErrorKind } from '@/auth/auth-errors'
import { useAuth } from '@/auth/useAuth'
import { AuthCard } from '@/components/auth/AuthCard'
import { FormAlert } from '@/components/auth/FormAlert'
import { GoogleSignIn } from '@/components/auth/GoogleSignIn'
import { TryDemo } from '@/components/auth/TryDemo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { settings } from '@/lib/settings'

/**
 * Sign-up asks only for an email; the password is chosen after opening the
 * emailed link (plan Section 21, A52). The notice replaces the form in place
 * (A44) and looks the same for new and existing addresses (A49).
 */
export function SignUpPage() {
  const auth = useAuth()
  const [email, setEmail] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<AuthErrorKind | null>(null)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const noticeHeading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (sentTo) noticeHeading.current?.focus()
  }, [sentTo])

  if (auth.status === 'signedIn') return <Navigate to="/" replace />

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError(null)
    const result = await signUp(email)
    setPending(false)
    if (result) {
      setError(result)
    } else {
      setSentTo(email.trim())
    }
  }

  if (sentTo) {
    return <CheckYourEmail email={sentTo} titleRef={noticeHeading} />
  }

  const emailProblem = error === 'invalid_email'

  return (
    <AuthCard title="Create an account">
      {/* A new Google user gets an account on first sign-in; an existing one
          just signs in (A55). Either way the person lands home. */}
      <GoogleSignIn next="/" />
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
        <FormAlert id="signup-error" message={error ? AUTH_ERROR_MESSAGES[error] : null} />
        <div className="flex flex-col gap-2">
          <Label htmlFor="signup-email">Email</Label>
          <Input
            id="signup-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => {
              setEmail(event.target.value)
            }}
            aria-invalid={emailProblem || undefined}
            aria-describedby={emailProblem ? 'signup-error' : 'signup-email-hint'}
          />
          <p id="signup-email-hint" className="text-sm text-muted-foreground">
            We’ll email you a link. You’ll choose a password after opening it.
          </p>
        </div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? 'Sending link…' : 'Continue'}
        </Button>
      </form>
      <TryDemo next="/" />
      <p className="text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link to="/login" className="underline">
          Sign in
        </Link>
      </p>
    </AuthCard>
  )
}

function CheckYourEmail({
  email,
  titleRef,
}: {
  email: string
  titleRef: RefObject<HTMLHeadingElement | null>
}) {
  // Counts down to a fixed moment rather than ticking a counter, so it stays
  // right when the browser slows timers in a background tab. The first email
  // has just been sent, so the cooldown starts right away (A52).
  const [sendableAt, setSendableAt] = useState(() => cooldownEnd())
  const [now, setNow] = useState(() => Date.now())
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<AuthErrorKind | null>(null)
  const [sentAgain, setSentAgain] = useState(false)
  const secondsLeft = Math.max(0, Math.ceil((sendableAt - now) / 1000))

  useEffect(() => {
    if (secondsLeft <= 0) return
    const timer = setInterval(() => {
      setNow(Date.now())
    }, 1000)
    return () => {
      clearInterval(timer)
    }
  }, [secondsLeft])

  async function sendAgain() {
    setPending(true)
    setError(null)
    setSentAgain(false)
    const result = await signUp(email)
    setPending(false)
    if (result) {
      setError(result)
    } else {
      setSentAgain(true)
      setSendableAt(cooldownEnd())
      setNow(Date.now())
    }
  }

  const waiting = secondsLeft > 0
  let label = 'Send again'
  if (pending) label = 'Sending…'
  else if (waiting) label = `Send again in ${String(secondsLeft)} s`

  return (
    <AuthCard title="Check your email" titleRef={titleRef}>
      <p>
        We sent a link to <strong>{email}</strong>. Open it in this browser to continue; you’ll
        choose a password next.
      </p>
      <p className="text-sm text-muted-foreground">
        Already have an account? The same link signs you in.
      </p>
      <p className="text-sm text-muted-foreground">
        Can’t find it? Check your spam folder. The link works once.
      </p>
      <FormAlert id="send-again-error" message={error ? AUTH_ERROR_MESSAGES[error] : null} />
      <p role="status" className="text-sm">
        {sentAgain ? 'We sent another link.' : ''}
      </p>
      <Button
        type="button"
        variant="outline"
        disabled={waiting || pending}
        onClick={() => void sendAgain()}
      >
        {label}
      </Button>
      <Link to="/login" className="text-sm underline">
        Back to sign in
      </Link>
    </AuthCard>
  )
}

function cooldownEnd(): number {
  return Date.now() + settings.sendAgainCooldownSeconds * 1000
}

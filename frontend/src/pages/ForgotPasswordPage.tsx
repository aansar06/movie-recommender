import { type SubmitEvent, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'

import { requestPasswordReset } from '@/auth/auth-actions'
import { AUTH_ERROR_MESSAGES, type AuthErrorKind } from '@/auth/auth-errors'
import { AuthCard } from '@/components/auth/AuthCard'
import { FormAlert } from '@/components/auth/FormAlert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

/**
 * Asks for a password-reset link (plan Section 13, A44). The notice is the same
 * whether or not the address has an account (A49), and says to open the link
 * on this device, since PKCE links only work in the browser that asked (A45).
 */
export function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<AuthErrorKind | null>(null)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const noticeHeading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (sentTo) noticeHeading.current?.focus()
  }, [sentTo])

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError(null)
    const result = await requestPasswordReset(email)
    setPending(false)
    if (result) {
      setError(result)
    } else {
      setSentTo(email.trim())
    }
  }

  if (sentTo) {
    return (
      <AuthCard title="Check your email" titleRef={noticeHeading}>
        <p>
          If an account uses <strong>{sentTo}</strong>, we sent it a link to choose a new
          password.
        </p>
        <p className="text-sm text-muted-foreground">
          Open the link on this device, in this browser: it won’t work anywhere else. Can’t find
          it? Check your spam folder.
        </p>
        <p className="text-sm text-muted-foreground">
          If it doesn’t arrive in a few minutes, request another.
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setSentTo(null)
          }}
        >
          Request another link
        </Button>
        <Link to="/login" className="text-sm underline">
          Back to sign in
        </Link>
      </AuthCard>
    )
  }

  const emailProblem = error === 'invalid_email'

  return (
    <AuthCard title="Reset your password">
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
        <FormAlert id="forgot-error" message={error ? AUTH_ERROR_MESSAGES[error] : null} />
        <div className="flex flex-col gap-2">
          <Label htmlFor="forgot-email">Email</Label>
          <Input
            id="forgot-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => {
              setEmail(event.target.value)
            }}
            aria-invalid={emailProblem || undefined}
            aria-describedby={emailProblem ? 'forgot-error' : 'forgot-email-hint'}
          />
          <p id="forgot-email-hint" className="text-sm text-muted-foreground">
            We’ll email you a link. Open it on this device.
          </p>
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? 'Sending link…' : 'Send link'}
        </Button>
      </form>
      <p className="text-sm text-muted-foreground">
        Remembered it?{' '}
        <Link to="/login" className="underline">
          Sign in
        </Link>
      </p>
    </AuthCard>
  )
}

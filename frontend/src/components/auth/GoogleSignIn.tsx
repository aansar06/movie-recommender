import { useState } from 'react'

import { signInWithGoogle } from '@/auth/auth-actions'
import { AUTH_ERROR_MESSAGES, type AuthErrorKind } from '@/auth/auth-errors'
import { FormAlert } from '@/components/auth/FormAlert'
import { Button } from '@/components/ui/button'

/**
 * The primary sign-in choice (plan Sections 12 and 13), shown above the email
 * form with a divider. `next` must already be a safe path (A42); the callback
 * checks it again on the way back.
 */
export function GoogleSignIn({ next }: { next: string }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<AuthErrorKind | null>(null)

  async function start() {
    setPending(true)
    setError(null)
    const result = await signInWithGoogle(next)
    // On success the browser is already leaving for Google; stay disabled.
    if (result) {
      setPending(false)
      setError(result)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <FormAlert id="google-error" message={error ? AUTH_ERROR_MESSAGES[error] : null} />
      <Button type="button" disabled={pending} onClick={() => void start()}>
        {pending ? 'Opening Google…' : 'Continue with Google'}
      </Button>
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <span className="h-px flex-1 bg-border" aria-hidden="true" />
        or use your email
        <span className="h-px flex-1 bg-border" aria-hidden="true" />
      </div>
    </div>
  )
}

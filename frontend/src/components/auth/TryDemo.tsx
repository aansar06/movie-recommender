import { useState } from 'react'
import { useNavigate } from 'react-router'

import { startDemo } from '@/auth/auth-actions'
import { AUTH_ERROR_MESSAGES, type AuthErrorKind } from '@/auth/auth-errors'
import { FormAlert } from '@/components/auth/FormAlert'
import { Button } from '@/components/ui/button'

/**
 * "Try the demo" for interviewers (plan Sections 12 and 13, A56): one click
 * signs in to the shared demo account. `next` must already be a safe path
 * (A42), as for Google sign-in, so both buttons on a page end in the same place.
 */
export function TryDemo({ next }: { next: string }) {
  const navigate = useNavigate()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<AuthErrorKind | null>(null)

  async function start() {
    setPending(true)
    setError(null)
    const result = await startDemo()
    setPending(false)
    if (result) {
      setError(result)
    } else {
      void navigate(next, { replace: true })
    }
  }

  return (
    <div className="flex flex-col gap-3 border-t pt-4">
      <FormAlert id="demo-error" message={error ? AUTH_ERROR_MESSAGES[error] : null} />
      <p className="text-sm text-muted-foreground">
        Just looking? Try the app with a shared demo account.
      </p>
      <Button type="button" variant="secondary" disabled={pending} onClick={() => void start()}>
        {pending ? 'Starting the demo…' : 'Try the demo'}
      </Button>
    </div>
  )
}

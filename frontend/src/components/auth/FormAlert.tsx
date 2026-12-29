import { useEffect, useRef } from 'react'

/**
 * A form's error: announced by screen readers (role="alert") and focused when
 * it appears, so keyboard users land on it after a failed submit.
 */
export function FormAlert({ id, message }: { id: string; message: string | null }) {
  const ref = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    if (message) ref.current?.focus()
  }, [message])

  if (!message) return null
  return (
    <p ref={ref} id={id} role="alert" tabIndex={-1} className="text-sm text-destructive">
      {message}
    </p>
  )
}

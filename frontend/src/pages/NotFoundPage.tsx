import { Link } from 'react-router'

import { buttonVariants } from '@/components/ui/button'

export function NotFoundPage() {
  return (
    <main className="mx-auto flex min-h-svh max-w-3xl flex-col justify-center gap-4 p-6">
      <h1 className="text-3xl font-semibold tracking-tight">Page not found</h1>
      <p className="text-muted-foreground">There is nothing at this address.</p>
      <div>
        {/* A real link styled as a button, not a Button rendering a link:
            Base UI would give the <a> role="button", so screen readers would
            announce navigation as an action (plan Section 12 quality floor). */}
        <Link to="/" className={buttonVariants()}>
          Back to home
        </Link>
      </div>
    </main>
  )
}

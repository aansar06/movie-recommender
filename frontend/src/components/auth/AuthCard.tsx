import type { ReactNode, RefObject } from 'react'

import { Card, CardContent, CardHeader } from '@/components/ui/card'

/** The frame every auth page shares: one centered card with the page heading. */
export function AuthCard({
  title,
  titleRef,
  children,
}: {
  title: string
  titleRef?: RefObject<HTMLHeadingElement | null>
  children: ReactNode
}) {
  return (
    <main className="mx-auto w-full max-w-sm p-6">
      <Card>
        <CardHeader>
          {/* tabIndex -1: focusable from code (e.g. after a form is replaced
              by a notice), but not a tab stop. */}
          <h1 ref={titleRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight">
            {title}
          </h1>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">{children}</CardContent>
      </Card>
    </main>
  )
}

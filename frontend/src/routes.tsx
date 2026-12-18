import type { RouteObject } from 'react-router'

import { AppLayout } from '@/components/layout/AppLayout'
import { AuthCallbackPage } from '@/pages/AuthCallbackPage'
import { HomePage } from '@/pages/HomePage'
import { NotFoundPage } from '@/pages/NotFoundPage'

// The app's routes (plan Section 12), kept separate from the browser router so
// tests can render them in a memory router. Later milestones add the rest.
export const routes: RouteObject[] = [
  {
    element: <AppLayout />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/auth/callback', element: <AuthCallbackPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]

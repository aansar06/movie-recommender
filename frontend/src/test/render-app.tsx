import type { Session } from '@supabase/supabase-js'
import { render } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'

import { AuthContext, type AuthState } from '@/auth/auth-context'
import { routes } from '@/routes'

export const SIGNED_OUT: AuthState = { status: 'signedOut', session: null }

export function signedInAs(email: string): AuthState {
  return {
    status: 'signedIn',
    session: { access_token: 'token', user: { id: 'user-1', email } } as Session,
  }
}

/** Render the real app routes at `path`, with a chosen sign-in state. */
export function renderApp(path: string, auth: AuthState = SIGNED_OUT) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  const view = render(
    <AuthContext value={auth}>
      <RouterProvider router={router} />
    </AuthContext>,
  )
  return { router, ...view }
}

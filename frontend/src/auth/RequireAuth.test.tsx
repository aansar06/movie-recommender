import type { Session } from '@supabase/supabase-js'
import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router'
import { describe, expect, it } from 'vitest'

import { AuthContext, type AuthState } from '@/auth/auth-context'
import { RequireAuth } from '@/auth/RequireAuth'

function LoginProbe() {
  const location = useLocation()
  return <p>login page, next={new URLSearchParams(location.search).get('next')}</p>
}

function renderGuarded(auth: AuthState, path: string) {
  const router = createMemoryRouter(
    [
      {
        path: '/liked',
        element: (
          <RequireAuth>
            <p>liked movies</p>
          </RequireAuth>
        ),
      },
      { path: '/login', element: <LoginProbe /> },
    ],
    { initialEntries: [path] },
  )
  render(
    <AuthContext value={auth}>
      <RouterProvider router={router} />
    </AuthContext>,
  )
  return router
}

const SIGNED_IN: AuthState = {
  status: 'signedIn',
  session: { access_token: 't', user: { id: 'u1' } } as Session,
}

describe('RequireAuth (A42)', () => {
  it('shows the page to a signed-in user', () => {
    renderGuarded(SIGNED_IN, '/liked')

    expect(screen.getByText('liked movies')).toBeInTheDocument()
  })

  it('sends a signed-out visitor to sign-in, remembering the full location', () => {
    const router = renderGuarded({ status: 'signedOut', session: null }, '/liked?page=2#top')

    expect(screen.getByText('login page, next=/liked?page=2#top')).toBeInTheDocument()
    expect(screen.queryByText('liked movies')).not.toBeInTheDocument()
    // replace: Back from sign-in must not return to a page that redirects again.
    expect(router.state.historyAction).toBe('REPLACE')
  })

  it('waits while the session is loading instead of redirecting', () => {
    const router = renderGuarded({ status: 'loading', session: null }, '/liked')

    expect(router.state.location.pathname).toBe('/liked')
    expect(screen.queryByText('liked movies')).not.toBeInTheDocument()
  })
})

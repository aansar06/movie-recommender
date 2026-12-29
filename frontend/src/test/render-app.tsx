import type { Session } from '@supabase/supabase-js'
import { render } from '@testing-library/react'
import { createMemoryRouter, parsePath, RouterProvider } from 'react-router'

import { AuthContext, type AuthState } from '@/auth/auth-context'
import { routes } from '@/routes'

export const SIGNED_OUT: AuthState = { status: 'signedOut', session: null }

/** An unsigned access token carrying only the claims a test needs. */
export function fakeAccessToken(claims: object): string {
  const encode = (value: object) =>
    btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${encode({ alg: 'none' })}.${encode(claims)}.`
}

export function signedInAs(email: string, accessToken = 'token'): AuthState {
  return {
    status: 'signedIn',
    session: { access_token: accessToken, user: { id: 'user-1', email } } as Session,
  }
}

/** Signed in through an emailed link (amr `method`) opened `minutesAgo`. */
export function signedInByLink(
  method: string,
  minutesAgo: number,
  email = 'reader@example.com',
): AuthState {
  const timestamp = Math.floor(Date.now() / 1000) - minutesAgo * 60
  return signedInAs(email, fakeAccessToken({ amr: [{ method, timestamp }] }))
}

/** Render the real app routes at `path`, with a chosen sign-in state. */
export function renderApp(path: string, auth: AuthState = SIGNED_OUT, state?: unknown) {
  const router = createMemoryRouter(routes, { initialEntries: [{ ...parsePath(path), state }] })
  const tree = (state: AuthState) => (
    <AuthContext value={state}>
      <RouterProvider router={router} />
    </AuthContext>
  )
  const view = render(tree(auth))
  /** Change the sign-in state, as Supabase does when a session changes. */
  function setAuth(state: AuthState) {
    view.rerender(tree(state))
  }
  return { router, setAuth, ...view }
}

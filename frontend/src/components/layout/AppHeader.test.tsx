import { fireEvent, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { renderApp, SIGNED_OUT, signedInAs } from '@/test/render-app'

const actions = vi.hoisted(() => ({ signOutLocally: vi.fn(), exchangeCodeForSession: vi.fn() }))
vi.mock('@/auth/auth-actions', () => actions)

beforeEach(() => {
  vi.resetAllMocks()
})

function header() {
  return within(screen.getByRole('navigation', { name: 'Main' }))
}

describe('AppHeader (A47)', () => {
  it('offers sign in and sign up when signed out', () => {
    renderApp('/', SIGNED_OUT)

    expect(header().getByRole('link', { name: 'Sign in' })).toBeInTheDocument()
    expect(header().getByRole('link', { name: 'Sign up' })).toHaveAttribute('href', '/signup')
    expect(header().queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()
  })

  it('brings the visitor back to this page after signing in', () => {
    renderApp('/movie/42?tab=cast', SIGNED_OUT)

    expect(header().getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/login?next=%2Fmovie%2F42%3Ftab%3Dcast',
    )
  })

  it('does not send people back to an auth page after signing in', () => {
    renderApp('/auth/callback?error=access_denied', SIGNED_OUT)

    expect(header().getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login')
  })

  it('shows the email and a sign-out button when signed in', () => {
    renderApp('/', signedInAs('reader@example.com'))

    expect(header().getByText('reader@example.com')).toBeInTheDocument()
    expect(header().getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
    expect(header().queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument()
  })

  it('signs out of this browser only, showing progress meanwhile', async () => {
    let finish: () => void = () => undefined
    actions.signOutLocally.mockImplementation(
      () => new Promise<void>((resolve) => (finish = resolve)),
    )
    renderApp('/', signedInAs('reader@example.com'))

    fireEvent.click(header().getByRole('button', { name: 'Sign out' }))

    expect(actions.signOutLocally).toHaveBeenCalledOnce()
    expect(await header().findByRole('button', { name: 'Signing out…' })).toBeDisabled()
    finish()
    expect(await header().findByRole('button', { name: 'Sign out' })).toBeEnabled()
  })

  it('shows neither option while the session is loading', () => {
    renderApp('/', { status: 'loading', session: null })

    expect(header().queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument()
    expect(header().queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()
  })
})

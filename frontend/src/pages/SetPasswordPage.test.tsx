import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { AuthState } from '@/auth/auth-context'
import { renderApp, signedInAs, signedInByLink } from '@/test/render-app'

const actions = vi.hoisted(() => ({
  choosePassword: vi.fn(),
  signInWithPassword: vi.fn(),
  signOutEverywhere: vi.fn(),
  signOutOtherSessions: vi.fn(),
  signOutLocally: vi.fn(),
}))
vi.mock('@/auth/auth-actions', () => actions)

// Fresh from a sign-up link, as on arrival from /auth/callback.
const SIGNED_IN = signedInByLink('magiclink', 1)
const LOADING: AuthState = { status: 'loading', session: null }

beforeEach(() => {
  vi.resetAllMocks()
})

function page() {
  return within(screen.getByRole('main'))
}

async function save(password = 'long-enough-1') {
  const user = userEvent.setup()
  await user.type(page().getByLabelText('New password'), password)
  await user.click(page().getByRole('button', { name: 'Save password' }))
  return user
}

describe('/set-password (A52)', () => {
  it('labels the field for password managers and states the rules', () => {
    renderApp('/set-password', SIGNED_IN)

    const field = page().getByLabelText('New password')
    expect(field).toHaveAttribute('autocomplete', 'new-password')
    expect(field).toHaveAttribute('minlength', '8')
    expect(field).toHaveAccessibleDescription(/at least 8 characters.*other devices/i)
  })

  it('saves, signs in again with the new password, signs out the rest, then goes home', async () => {
    const order: string[] = []
    actions.choosePassword.mockImplementation(() => (order.push('save'), Promise.resolve(null)))
    actions.signInWithPassword.mockImplementation(
      () => (order.push('sign in again'), Promise.resolve(null)),
    )
    actions.signOutOtherSessions.mockImplementation(
      () => (order.push('sign out others'), Promise.resolve(true)),
    )
    const { router } = renderApp('/set-password', SIGNED_IN)

    await save()

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/')
    })
    expect(actions.choosePassword).toHaveBeenCalledExactlyOnceWith('long-enough-1')
    // The session's sign-in method becomes "password" (A53).
    expect(actions.signInWithPassword).toHaveBeenCalledExactlyOnceWith(
      'reader@example.com',
      'long-enough-1',
    )
    expect(order).toEqual(['save', 'sign in again', 'sign out others'])
  })

  it('stays on the page while the new password session replaces the link session', async () => {
    actions.choosePassword.mockResolvedValue(null)
    actions.signInWithPassword.mockResolvedValue(null)
    actions.signOutOtherSessions.mockResolvedValue(false)
    const { setAuth } = renderApp('/set-password', SIGNED_IN)

    await save()
    // Supabase reports the new session, which no longer counts as a link sign-in.
    setAuth(signedInByLink('password', 0))

    expect(await screen.findByRole('alert')).toHaveTextContent(/password is saved, but/i)
    expect(page().queryByText(/open the link from your email/i)).not.toBeInTheDocument()
  })

  it('signs out everywhere and asks to sign in if signing in again fails', async () => {
    actions.choosePassword.mockResolvedValue(null)
    actions.signInWithPassword.mockResolvedValue('network')
    actions.signOutEverywhere.mockResolvedValue(true)
    const { router, setAuth } = renderApp('/set-password', SIGNED_IN)

    await save()

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login')
    })
    expect(actions.signOutEverywhere).toHaveBeenCalledOnce()
    expect(actions.signOutOtherSessions).not.toHaveBeenCalled()
    setAuth({ status: 'signedOut', session: null })
    expect(await page().findByRole('status')).toHaveTextContent(
      'Your password is saved. Sign in with it to continue.',
    )
  })

  it('stays put and retries if signing out everywhere fails too', async () => {
    // Regression (PR #11 review): a failed sign-out keeps the link session in
    // this browser, so the page must not go on as if it had ended (A53).
    actions.choosePassword.mockResolvedValue(null)
    actions.signInWithPassword.mockResolvedValue('network')
    actions.signOutEverywhere.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    const { router } = renderApp('/set-password', SIGNED_IN)

    const user = await save()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /password is saved, but we couldn’t sign you out\. check your connection/i,
    )
    expect(router.state.location.pathname).toBe('/set-password')
    await user.click(page().getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login')
    })
    expect(router.state.location.state).toEqual({ passwordSaved: true })
    expect(actions.choosePassword).toHaveBeenCalledOnce()
    expect(actions.signInWithPassword).toHaveBeenCalledOnce()
    expect(actions.signOutEverywhere).toHaveBeenCalledTimes(2)
    expect(actions.signOutOtherSessions).not.toHaveBeenCalled()
  })

  it.each([
    ['weak_password', /at least 8 characters/i],
    ['same_password', /different password/i],
  ] as const)('marks the field for %s and focuses the error', async (kind, message) => {
    actions.choosePassword.mockResolvedValue(kind)
    renderApp('/set-password', SIGNED_IN)

    await save()

    const alert = await page().findByRole('alert')
    expect(alert).toHaveTextContent(message)
    await waitFor(() => {
      expect(alert).toHaveFocus()
    })
    expect(page().getByLabelText('New password')).toHaveAttribute('aria-invalid', 'true')
    expect(actions.signOutOtherSessions).not.toHaveBeenCalled()
  })

  it('says so if other sessions stay open, and retries only the sign-out', async () => {
    actions.choosePassword.mockResolvedValue(null)
    actions.signInWithPassword.mockResolvedValue(null)
    actions.signOutOtherSessions.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    const { router } = renderApp('/set-password', SIGNED_IN)

    const user = await save()

    expect(await screen.findByRole('alert')).toHaveTextContent(/password is saved, but/i)
    await user.click(page().getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/')
    })
    expect(actions.choosePassword).toHaveBeenCalledOnce()
    expect(actions.signInWithPassword).toHaveBeenCalledOnce()
    expect(actions.signOutOtherSessions).toHaveBeenCalledTimes(2)
  })

  it('explains that the emailed link is needed when there is no session', () => {
    renderApp('/set-password')

    expect(page().getByRole('heading', { name: 'Open the link from your email' })).toBeVisible()
    expect(page().queryByLabelText('New password')).not.toBeInTheDocument()
    expect(page().getByRole('link', { name: 'Reset password' })).toHaveAttribute(
      'href',
      '/forgot-password',
    )
    expect(page().getByRole('link', { name: 'Sign up' })).toHaveAttribute('href', '/signup')
  })

  it('accepts a fresh reset link too', () => {
    renderApp('/set-password', signedInByLink('recovery', 2))

    expect(page().getByLabelText('New password')).toBeInTheDocument()
  })

  // Someone at an unlocked, signed-in browser must not be able to change the
  // password without the inbox (A53).
  it.each([
    ['a link session older than 15 minutes', signedInByLink('magiclink', 16)],
    ['an old reset-link session', signedInByLink('recovery', 60)],
    ['a password sign-in, however recent', signedInByLink('password', 0)],
    ['a Google sign-in', signedInByLink('oauth', 0)],
    ['a token without sign-in methods', signedInAs('reader@example.com')],
  ])('refuses %s and asks for the emailed link', (_name, auth) => {
    renderApp('/set-password', auth)

    expect(page().getByRole('heading', { name: 'Open the link from your email' })).toBeVisible()
    expect(page().queryByLabelText('New password')).not.toBeInTheDocument()
    expect(page().getByText(/only lets you do this for a few minutes/i)).toBeInTheDocument()
  })

  it('shows Supabase refusing a session that needs the current password', async () => {
    actions.choosePassword.mockResolvedValue('link_needed')
    renderApp('/set-password', SIGNED_IN)

    await save()

    expect(await page().findByRole('alert')).toHaveTextContent(/open a new link from your email/i)
    expect(actions.signOutOtherSessions).not.toHaveBeenCalled()
  })

  it('waits for the session instead of sending the visitor away', () => {
    renderApp('/set-password', LOADING)

    expect(page().getByRole('status')).toHaveTextContent('Checking your link…')
    expect(page().queryByText(/open the link from your email/i)).not.toBeInTheDocument()
  })
})

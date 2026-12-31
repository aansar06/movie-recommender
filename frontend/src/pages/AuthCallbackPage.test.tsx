import { screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { renderApp } from '@/test/render-app'

const actions = vi.hoisted(() => ({ signOutLocally: vi.fn(), exchangeCodeForSession: vi.fn() }))
vi.mock('@/auth/auth-actions', () => actions)

beforeEach(() => {
  vi.resetAllMocks()
})

describe('/auth/callback (A44, A45)', () => {
  it('exchanges the code once, then goes to a safe next', async () => {
    actions.exchangeCodeForSession.mockResolvedValue('ok')

    const { router } = renderApp('/auth/callback?code=one-time&next=%2Freset-password')

    expect(screen.getByRole('status')).toHaveTextContent('Signing you in…')
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/reset-password')
    })
    expect(actions.exchangeCodeForSession).toHaveBeenCalledExactlyOnceWith('one-time')
    expect(router.state.historyAction).toBe('REPLACE')
  })

  it('goes home after the exchange when next is missing', async () => {
    actions.exchangeCodeForSession.mockResolvedValue('ok')

    const { router } = renderApp('/auth/callback?code=one-time')

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/')
    })
  })

  it('never follows a next that leaves the site', async () => {
    actions.exchangeCodeForSession.mockResolvedValue('ok')

    const { router } = renderApp(
      `/auth/callback?code=one-time&next=${encodeURIComponent('https://evil.example/')}`,
    )

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/')
    })
  })

  it('explains an expired or used link, focuses the message, and signs no one in', async () => {
    renderApp('/auth/callback?error=access_denied&error_code=otp_expired&code=leftover')

    const heading = await screen.findByRole('heading', {
      name: 'This link has expired or was already used',
    })
    expect(screen.getByRole('alert')).toContainElement(heading)
    await waitFor(() => {
      expect(heading).toHaveFocus()
    })
    expect(actions.exchangeCodeForSession).not.toHaveBeenCalled()
  })

  it('explains an otherwise invalid link', async () => {
    renderApp('/auth/callback?error=server_error')

    expect(await screen.findByRole('heading', { name: 'This link isn’t valid' })).toBeInTheDocument()
    expect(actions.exchangeCodeForSession).not.toHaveBeenCalled()
  })

  it('treats a link with no code as invalid', async () => {
    renderApp('/auth/callback')

    expect(await screen.findByRole('heading', { name: 'This link isn’t valid' })).toBeInTheDocument()
    expect(actions.exchangeCodeForSession).not.toHaveBeenCalled()
  })

  it('explains a code that cannot be exchanged, e.g. opened in another browser', async () => {
    actions.exchangeCodeForSession.mockResolvedValue('failed')

    renderApp('/auth/callback?code=from-another-browser')

    expect(
      await screen.findByRole('heading', { name: 'We couldn’t sign you in with this link' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/only work in the browser where you asked for them/)).toBeInTheDocument()
  })

  // Regression: a confirmation link opened after the ~5 minute PKCE window was
  // accepted by Supabase, but the page only showed the general failure.
  it('says a link was opened too late and how to get a new one, focusing the message', async () => {
    actions.exchangeCodeForSession.mockResolvedValue('too_late')

    renderApp('/auth/callback?code=slow&next=%2F')

    const heading = await screen.findByRole('heading', { name: 'This link was opened too late' })
    expect(screen.getByText(/sign up again with the same email/)).toBeInTheDocument()
    await waitFor(() => {
      expect(heading).toHaveFocus()
    })
    expect(screen.queryByText(/only work in the browser/)).not.toBeInTheDocument()
  })

  it('offers ways to start again', async () => {
    renderApp('/auth/callback?error=access_denied&error_code=otp_expired')

    await screen.findByRole('alert')
    // Scoped to the page: the header has its own "Sign in" link.
    const page = within(screen.getByRole('main'))
    expect(page.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login')
    expect(page.getByRole('link', { name: 'Reset password' })).toHaveAttribute(
      'href',
      '/forgot-password',
    )
  })

  describe('returning from Google', () => {
    it('exchanges the code, then goes to a safe next', async () => {
      actions.exchangeCodeForSession.mockResolvedValue('ok')

      const { router } = renderApp('/auth/callback?code=one-time&next=%2Flikes&via=google')

      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/likes')
      })
      expect(actions.exchangeCodeForSession).toHaveBeenCalledExactlyOnceWith('one-time')
    })

    it.each(['https://evil.example/', '//evil.example', '/\\evil.example', 'javascript:alert(1)'])(
      'still never follows a next that leaves the site (A42): %s',
      async (next) => {
        actions.exchangeCodeForSession.mockResolvedValue('ok')

        const { router } = renderApp(
          `/auth/callback?code=one-time&next=${encodeURIComponent(next)}&via=google`,
        )

        await waitFor(() => {
          expect(router.state.location.pathname).toBe('/')
        })
        expect(router.state.location.search).toBe('')
      },
    )

    it('says a cancelled sign-in was cancelled, and signs no one in', async () => {
      renderApp('/auth/callback?error=access_denied&error_description=&next=%2F&via=google')

      const heading = await screen.findByRole('heading', { name: 'Google sign-in was cancelled' })
      await waitFor(() => {
        expect(heading).toHaveFocus()
      })
      const main = within(screen.getByRole('main'))
      expect(main.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login')
      // No link to renew, so no reset-password way out.
      expect(main.queryByRole('link', { name: 'Reset password' })).not.toBeInTheDocument()
      expect(actions.exchangeCodeForSession).not.toHaveBeenCalled()
    })

    it.each([
      ['an error from Supabase', '?error=server_error&error_code=unexpected_failure&via=google'],
      ['no code at all', '?next=%2F&via=google'],
    ])('says Google sign-in failed after %s', async (_, search) => {
      renderApp(`/auth/callback${search}`)

      expect(
        await screen.findByRole('heading', { name: 'We couldn’t sign you in with Google' }),
      ).toBeInTheDocument()
      expect(actions.exchangeCodeForSession).not.toHaveBeenCalled()
    })

    it.each(['failed', 'too_late'])(
      'says Google sign-in failed when the exchange ends %s',
      async (result) => {
        actions.exchangeCodeForSession.mockResolvedValue(result)

        renderApp('/auth/callback?code=one-time&via=google')

        expect(
          await screen.findByRole('heading', { name: 'We couldn’t sign you in with Google' }),
        ).toBeInTheDocument()
      },
    )
  })
})

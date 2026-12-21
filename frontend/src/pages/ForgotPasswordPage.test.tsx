import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { AuthResult } from '@/auth/auth-actions'
import { renderApp } from '@/test/render-app'

const actions = vi.hoisted(() => ({
  requestPasswordReset: vi.fn(),
  signOutLocally: vi.fn(),
}))
vi.mock('@/auth/auth-actions', () => actions)

beforeEach(() => {
  vi.resetAllMocks()
})

// Looked up on every call: the notice replaces the whole <main>.
function page() {
  return within(screen.getByRole('main'))
}

async function submit(email = 'a@example.com') {
  const user = userEvent.setup()
  await user.type(page().getByLabelText('Email'), email)
  await user.click(page().getByRole('button', { name: 'Send link' }))
}

describe('/forgot-password (A44, A45, A49)', () => {
  it('asks for an email and says to open the link on this device', () => {
    renderApp('/forgot-password')

    const email = page().getByLabelText('Email')
    expect(email).toHaveAttribute('autocomplete', 'email')
    expect(email).toHaveAccessibleDescription(/open it on this device/i)
  })

  it('shows the same notice whatever the address, and focuses it', async () => {
    actions.requestPasswordReset.mockResolvedValue(null)
    renderApp('/forgot-password')

    await submit()

    expect(actions.requestPasswordReset).toHaveBeenCalledExactlyOnceWith('a@example.com')
    const heading = await screen.findByRole('heading', { name: 'Check your email' })
    await waitFor(() => {
      expect(heading).toHaveFocus()
    })
    expect(page().getByText(/if an account uses/i)).toBeInTheDocument()
    expect(page().getByText(/on this device, in this browser/i)).toBeInTheDocument()
    // Rate-limited requests show this notice too, without an email (A49).
    expect(page().getByText(/doesn’t arrive in a few minutes, request another/i)).toBeInTheDocument()
  })

  it('brings the form back to request another link', async () => {
    actions.requestPasswordReset.mockResolvedValue(null)
    renderApp('/forgot-password')
    await submit()
    await screen.findByRole('heading', { name: 'Check your email' })

    const user = userEvent.setup()
    await user.click(page().getByRole('button', { name: 'Request another link' }))

    expect(page().getByRole('heading', { name: 'Reset your password' })).toBeInTheDocument()
    // The address is kept, so asking again is one click.
    expect(page().getByLabelText('Email')).toHaveValue('a@example.com')
    await user.click(page().getByRole('button', { name: 'Send link' }))
    expect(actions.requestPasswordReset).toHaveBeenCalledTimes(2)
  })

  it('disables the button while sending', async () => {
    let finish: (result: AuthResult) => void = () => undefined
    actions.requestPasswordReset.mockReturnValue(
      new Promise<AuthResult>((resolve) => (finish = resolve)),
    )
    renderApp('/forgot-password')

    await submit()

    expect(page().getByRole('button', { name: 'Sending link…' })).toBeDisabled()
    finish(null)
    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument()
  })

  it.each([
    ['network', /couldn’t reach the server/i],
    ['invalid_email', /enter a valid email address/i],
  ] as const)('reports %s and keeps the form', async (kind, message) => {
    actions.requestPasswordReset.mockResolvedValue(kind)
    renderApp('/forgot-password')

    await submit()

    expect(await page().findByRole('alert')).toHaveTextContent(message)
    expect(page().getByLabelText('Email')).toHaveValue('a@example.com')
  })

  it('links back to sign-in', () => {
    renderApp('/forgot-password')

    expect(page().getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login')
  })
})

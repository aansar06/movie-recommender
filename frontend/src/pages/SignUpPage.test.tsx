import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AuthResult } from '@/auth/auth-actions'
import { renderApp, signedInAs } from '@/test/render-app'

const actions = vi.hoisted(() => ({
  signUp: vi.fn(),
  signInWithPassword: vi.fn(),
  signInWithGoogle: vi.fn(),
  startDemo: vi.fn(),
  signOutLocally: vi.fn(),
  exchangeCodeForSession: vi.fn(),
}))
vi.mock('@/auth/auth-actions', () => actions)

beforeEach(() => {
  vi.resetAllMocks()
})

// Look the page up on every call: the notice replaces the whole <main>, so a
// reference taken before it appears points at the detached form.
function page() {
  return within(screen.getByRole('main'))
}

type User = ReturnType<typeof userEvent.setup>

async function fillAndSubmit(email = 'new@example.com', user: User = userEvent.setup()) {
  await user.type(page().getByLabelText('Email'), email)
  await user.click(page().getByRole('button', { name: 'Continue' }))
  return user
}

describe('/signup', () => {
  it('asks only for an email, labelled for password managers (A52)', () => {
    renderApp('/signup')

    const email = page().getByLabelText('Email')
    expect(email).toHaveAttribute('autocomplete', 'email')
    expect(email).toHaveAccessibleDescription(/choose a password after opening it/i)
    expect(page().queryByLabelText('Password')).not.toBeInTheDocument()
  })

  it('sends the link and shows the notice in place (A44, A52)', async () => {
    actions.signUp.mockResolvedValue(null)
    const { router } = renderApp('/signup')

    await fillAndSubmit()

    expect(actions.signUp).toHaveBeenCalledExactlyOnceWith('new@example.com')
    const heading = await screen.findByRole('heading', { name: 'Check your email' })
    expect(heading).toHaveFocus()
    expect(page().getByText('new@example.com')).toBeInTheDocument()
    expect(page().getByText(/choose a password next/i)).toBeInTheDocument()
    expect(page().getByText(/already have an account\? the same link signs you in/i)).toBeInTheDocument()
    expect(page().getByText(/check your spam folder/i)).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/signup')
  })

  it('disables the button while the link is being sent', async () => {
    let finish: (result: AuthResult) => void = () => undefined
    actions.signUp.mockReturnValue(new Promise<AuthResult>((resolve) => (finish = resolve)))
    renderApp('/signup')

    await fillAndSubmit()

    expect(page().getByRole('button', { name: 'Sending link…' })).toBeDisabled()
    finish(null)
    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument()
  })

  it('marks the email field when the address is refused, and focuses the error', async () => {
    actions.signUp.mockResolvedValue('invalid_email')
    renderApp('/signup')

    await fillAndSubmit()

    const alert = await page().findByRole('alert')
    expect(alert).toHaveTextContent('Enter a valid email address.')
    await waitFor(() => {
      expect(alert).toHaveFocus()
    })
    const email = page().getByLabelText('Email')
    expect(email).toHaveAttribute('aria-invalid', 'true')
    expect(email).toHaveAccessibleDescription('Enter a valid email address.')
  })

  it.each([
    ['rate_limited', /too many attempts/i],
    ['signup_unavailable', /^Sign-up is temporarily unavailable\. Try again in a minute\.$/],
    ['network', /couldn’t reach the server/i],
    ['unknown', /something went wrong/i],
  ] as const)('shows the %s error and keeps the form', async (kind, message) => {
    actions.signUp.mockResolvedValue(kind)
    renderApp('/signup')

    await fillAndSubmit()

    expect(await page().findByRole('alert')).toHaveTextContent(message)
    expect(page().getByLabelText('Email')).toHaveValue('new@example.com')
  })

  it('sends a signed-in visitor home', () => {
    const { router } = renderApp('/signup', signedInAs('reader@example.com'))

    expect(router.state.location.pathname).toBe('/')
  })

  it('links to sign-in', () => {
    renderApp('/signup')

    expect(page().getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login')
  })

  it('offers the demo, which goes home afterwards (A56)', async () => {
    actions.startDemo.mockResolvedValue(null)
    const { router } = renderApp('/signup')

    await userEvent.setup().click(page().getByRole('button', { name: 'Try the demo' }))

    expect(actions.startDemo).toHaveBeenCalledOnce()
    expect(actions.signUp).not.toHaveBeenCalled()
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/')
    })
  })
})

describe('/signup "Send again" (A52)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  async function reachNotice() {
    actions.signUp.mockResolvedValue(null)
    renderApp('/signup')
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) })
    await fillAndSubmit('new@example.com', user)
    await screen.findByRole('heading', { name: 'Check your email' })
    return user
  }

  async function wait(seconds: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(seconds * 1000)
    })
  }

  it('stays disabled for the 60-second cooldown, counting down', async () => {
    await reachNotice()

    // shouldAdvanceTime lets a little real time pass, so match the number loosely.
    expect(page().getByRole('button', { name: /^Send again in (60|59) s$/ })).toBeDisabled()
    await wait(30)
    expect(page().getByRole('button', { name: /^Send again in (30|29) s$/ })).toBeDisabled()
    await wait(31)
    expect(page().getByRole('button', { name: 'Send again' })).toBeEnabled()
  })

  it('sends the same email again, says so, and restarts the cooldown', async () => {
    const user = await reachNotice()
    await wait(61)

    await user.click(page().getByRole('button', { name: 'Send again' }))

    expect(actions.signUp).toHaveBeenCalledTimes(2)
    expect(actions.signUp).toHaveBeenLastCalledWith('new@example.com')
    expect(await page().findByRole('status')).toHaveTextContent('We sent another link.')
    expect(page().getByRole('button', { name: /^Send again in (60|59) s$/ })).toBeDisabled()
  })

  it('shows a failure and lets the person try again straight away', async () => {
    const user = await reachNotice()
    await wait(61)
    actions.signUp.mockResolvedValue('rate_limited')

    await user.click(page().getByRole('button', { name: 'Send again' }))

    expect(await page().findByRole('alert')).toHaveTextContent(/too many attempts/i)
    expect(page().getByRole('button', { name: 'Send again' })).toBeEnabled()
  })

  it('offers Google first, which goes home afterwards', async () => {
    actions.signInWithGoogle.mockReturnValue(new Promise(() => undefined))
    renderApp('/signup')

    const buttons = page().getAllByRole('button')
    expect(buttons[0]).toHaveAccessibleName('Continue with Google')
    await userEvent.setup().click(buttons[0])

    expect(actions.signInWithGoogle).toHaveBeenCalledExactlyOnceWith('/')
    expect(actions.signUp).not.toHaveBeenCalled()
  })
})

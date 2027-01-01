import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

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

function page() {
  return within(screen.getByRole('main'))
}

async function signIn(email = 'reader@example.com', password = 'correct-horse') {
  const user = userEvent.setup()
  await user.type(page().getByLabelText('Email'), email)
  await user.type(page().getByLabelText('Password'), password)
  await user.click(page().getByRole('button', { name: 'Sign in' }))
}

describe('/login', () => {
  it('labels both fields for password managers', () => {
    renderApp('/login')

    expect(page().getByLabelText('Email')).toHaveAttribute('autocomplete', 'email')
    expect(page().getByLabelText('Password')).toHaveAttribute('autocomplete', 'current-password')
  })

  it('signs in, then returns to next (A42)', async () => {
    actions.signInWithPassword.mockResolvedValue(null)
    const { router } = renderApp('/login?next=%2Fliked%3Fpage%3D2')

    await signIn()

    expect(actions.signInWithPassword).toHaveBeenCalledExactlyOnceWith(
      'reader@example.com',
      'correct-horse',
    )
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/liked')
    })
    expect(router.state.location.search).toBe('?page=2')
    expect(router.state.historyAction).toBe('REPLACE')
  })

  it('never follows a next that leaves the site', async () => {
    actions.signInWithPassword.mockResolvedValue(null)
    const { router } = renderApp(`/login?next=${encodeURIComponent('//evil.example')}`)

    await signIn()

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/')
    })
  })

  it('disables the button while signing in', async () => {
    let finish: (result: AuthResult) => void = () => undefined
    actions.signInWithPassword.mockReturnValue(
      new Promise<AuthResult>((resolve) => (finish = resolve)),
    )
    renderApp('/login')

    await signIn()

    expect(page().getByRole('button', { name: 'Signing in…' })).toBeDisabled()
    finish('invalid_credentials')
    expect(await page().findByRole('alert')).toBeInTheDocument()
  })

  it('gives one message for a wrong password or an unknown email, and focuses it (A49)', async () => {
    actions.signInWithPassword.mockResolvedValue('invalid_credentials')
    renderApp('/login')

    await signIn()

    const alert = await page().findByRole('alert')
    expect(alert).toHaveTextContent('Email or password is incorrect.')
    await waitFor(() => {
      expect(alert).toHaveFocus()
    })
  })

  it('says when the email still needs confirming (the accepted A49 exception)', async () => {
    actions.signInWithPassword.mockResolvedValue('email_not_confirmed')
    renderApp('/login')

    await signIn()

    expect(await page().findByRole('alert')).toHaveTextContent(/confirm your email first/i)
  })

  it('clears the previous error when trying again', async () => {
    actions.signInWithPassword.mockResolvedValueOnce('invalid_credentials')
    let finish: (result: AuthResult) => void = () => undefined
    actions.signInWithPassword.mockReturnValueOnce(
      new Promise<AuthResult>((resolve) => (finish = resolve)),
    )
    renderApp('/login')
    await signIn()
    expect(await page().findByRole('alert')).toBeInTheDocument()

    await userEvent.setup().click(page().getByRole('button', { name: 'Sign in' }))

    expect(page().queryByRole('alert')).not.toBeInTheDocument()
    finish(null)
  })

  it('sends an already signed-in visitor to next', () => {
    const { router } = renderApp('/login?next=%2Fliked', signedInAs('reader@example.com'))

    expect(router.state.location.pathname).toBe('/liked')
  })

  it('links to forgot-password and sign-up', () => {
    renderApp('/login')

    expect(page().getByRole('link', { name: 'Forgot password?' })).toHaveAttribute(
      'href',
      '/forgot-password',
    )
    expect(page().getByRole('link', { name: 'Create one' })).toHaveAttribute('href', '/signup')
  })

  it('shows the saved-password notice, even before the old session is gone (A53)', () => {
    const { router } = renderApp('/login', signedInAs('reader@example.com'), {
      passwordSaved: true,
    })

    expect(router.state.location.pathname).toBe('/login')
    expect(page().getByRole('status')).toHaveTextContent(
      'Your password is saved. Sign in with it to continue.',
    )
  })

  it('offers Google first, returning to next afterwards', async () => {
    actions.signInWithGoogle.mockReturnValue(new Promise(() => undefined))
    renderApp('/login?next=%2Flikes')

    const buttons = page().getAllByRole('button')
    expect(buttons[0]).toHaveAccessibleName('Continue with Google')
    await userEvent.setup().click(buttons[0])

    expect(actions.signInWithGoogle).toHaveBeenCalledExactlyOnceWith('/likes')
    // The browser is leaving for Google; no second click.
    expect(page().getByRole('button', { name: 'Opening Google…' })).toBeDisabled()
  })

  it('hands Google only a safe next (A42)', async () => {
    actions.signInWithGoogle.mockReturnValue(new Promise(() => undefined))
    renderApp(`/login?next=${encodeURIComponent('https://evil.example/')}`)

    await userEvent.setup().click(page().getByRole('button', { name: 'Continue with Google' }))

    expect(actions.signInWithGoogle).toHaveBeenCalledExactlyOnceWith('/')
  })

  it('says so if Google sign-in cannot start', async () => {
    actions.signInWithGoogle.mockResolvedValue('network' satisfies AuthResult)
    renderApp('/login')

    await userEvent.setup().click(page().getByRole('button', { name: 'Continue with Google' }))

    expect(await page().findByRole('alert')).toHaveTextContent(/connection/i)
    expect(page().getByRole('button', { name: 'Continue with Google' })).toBeEnabled()
  })

  it('turns the Google button back on when Back restores the page from the cache', async () => {
    actions.signInWithGoogle.mockReturnValue(new Promise(() => undefined))
    renderApp('/login')
    await userEvent.setup().click(page().getByRole('button', { name: 'Continue with Google' }))
    expect(page().getByRole('button', { name: 'Opening Google…' })).toBeDisabled()

    // A normal page load (persisted: false) changes nothing.
    act(() => {
      window.dispatchEvent(pageShow(false))
    })
    expect(page().getByRole('button', { name: 'Opening Google…' })).toBeDisabled()

    act(() => {
      window.dispatchEvent(pageShow(true))
    })
    expect(page().getByRole('button', { name: 'Continue with Google' })).toBeEnabled()
  })

  it('offers the demo, which signs in and returns to next (A56)', async () => {
    actions.startDemo.mockResolvedValue(null)
    const { router } = renderApp('/login?next=%2Fliked')

    await userEvent.setup().click(page().getByRole('button', { name: 'Try the demo' }))

    expect(actions.startDemo).toHaveBeenCalledOnce()
    expect(actions.signInWithPassword).not.toHaveBeenCalled()
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/liked')
    })
  })

  it('hands the demo only a safe next (A42)', async () => {
    actions.startDemo.mockResolvedValue(null)
    const { router } = renderApp(`/login?next=${encodeURIComponent('https://evil.example/')}`)

    await userEvent.setup().click(page().getByRole('button', { name: 'Try the demo' }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/')
    })
  })

  it('disables the demo button while the demo starts', async () => {
    let finish: (result: AuthResult) => void = () => undefined
    actions.startDemo.mockReturnValue(
      new Promise<AuthResult>((resolve) => {
        finish = resolve
      }),
    )
    renderApp('/login')

    await userEvent.setup().click(page().getByRole('button', { name: 'Try the demo' }))

    expect(page().getByRole('button', { name: 'Starting the demo…' })).toBeDisabled()
    act(() => {
      finish('demo_busy')
    })
    expect(await page().findByRole('button', { name: 'Try the demo' })).toBeEnabled()
  })

  it.each([
    ['demo_busy', /the demo is busy right now/i],
    ['demo_unavailable', /the demo is temporarily unavailable/i],
    ['rate_limited', /too many attempts/i],
    ['network', /couldn’t reach the server/i],
  ] as const)('explains a demo that fails with %s and stays on the page', async (kind, text) => {
    actions.startDemo.mockResolvedValue(kind)
    const { router } = renderApp('/login')

    await userEvent.setup().click(page().getByRole('button', { name: 'Try the demo' }))

    expect(await page().findByRole('alert')).toHaveTextContent(text)
    expect(router.state.location.pathname).toBe('/login')
  })
})

/** jsdom has no PageTransitionEvent constructor; build the event by hand. */
function pageShow(persisted: boolean): Event {
  const event = new Event('pageshow')
  Object.defineProperty(event, 'persisted', { value: persisted })
  return event
}

import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { server } from '@/test/msw'

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  signInWithOtp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  updateUser: vi.fn(),
  signInWithPassword: vi.fn(),
  signInWithOAuth: vi.fn(),
  signOut: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  setSession: vi.fn(),
}))
vi.mock('@/lib/supabase', () => ({ supabase: { auth } }))

const {
  callbackUrl,
  choosePassword,
  exchangeCodeForSession,
  requestPasswordReset,
  signInWithGoogle,
  signInWithPassword,
  signOutLocally,
  signOutEverywhere,
  signOutOtherSessions,
  signUp,
  startDemo,
} = await import('@/auth/auth-actions')

const SIGNUP = 'http://api.test/api/v1/auth/signup'
const DEMO = 'http://api.test/api/v1/demo/session'

beforeEach(() => {
  vi.resetAllMocks()
  // The API client asks for a token on every call; on /signup there is none.
  auth.getSession.mockResolvedValue({ data: { session: null } })
})

/** Answer POST /auth/signup, recording each request body. */
function signupEndpoint(status = 204, body?: object) {
  const bodies: unknown[] = []
  server.use(
    http.post(SIGNUP, async ({ request }) => {
      bodies.push(await request.json())
      return body ? HttpResponse.json(body, { status }) : new HttpResponse(null, { status })
    }),
  )
  return bodies
}

function demoEndpoint(status = 200, body: object = TOKENS) {
  server.use(http.post(DEMO, () => HttpResponse.json(body, { status })))
}

const TOKENS = { access_token: 'demo-access', refresh_token: 'demo-refresh' }

describe('auth actions', () => {
  it('starts the demo with the session the API returns (A56)', async () => {
    demoEndpoint()
    auth.setSession.mockResolvedValue({ data: {}, error: null })

    expect(await startDemo()).toBeNull()

    expect(auth.setSession).toHaveBeenCalledExactlyOnceWith(TOKENS)
  })

  it.each([
    [503, 'demo_busy', 'demo_busy'],
    [503, 'demo_unavailable', 'demo_unavailable'],
    [429, 'rate_limited', 'rate_limited'],
  ] as const)('reports a %i %s from the demo endpoint', async (status, code, kind) => {
    demoEndpoint(status, { code, message: 'refused' })

    expect(await startDemo()).toBe(kind)
    expect(auth.setSession).not.toHaveBeenCalled()
  })

  it('reports the demo endpoint being unreachable', async () => {
    server.use(http.post(DEMO, () => HttpResponse.error()))

    expect(await startDemo()).toBe('network')
  })

  it('reports Supabase refusing the demo session', async () => {
    demoEndpoint()
    auth.setSession.mockResolvedValue({
      data: {},
      error: { name: 'AuthRetryableFetchError', status: 0 },
    })

    expect(await startDemo()).toBe('network')
  })

  it('builds the callback URL on this site, with an encoded next', () => {
    expect(callbackUrl('/set-password')).toBe(
      `${window.location.origin}/auth/callback?next=%2Fset-password`,
    )
    expect(callbackUrl('/a?b=1', 'google')).toBe(
      `${window.location.origin}/auth/callback?next=%2Fa%3Fb%3D1&via=google`,
    )
  })

  it('sends Google sign-in back through the callback, marked as Google', async () => {
    auth.signInWithOAuth.mockResolvedValue({ data: { url: 'https://g.test' }, error: null })

    expect(await signInWithGoogle('/likes')).toBeNull()

    expect(auth.signInWithOAuth).toHaveBeenCalledExactlyOnceWith({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback?next=%2Flikes&via=google` },
    })
  })

  it('reports Google sign-in failing to start instead of crashing', async () => {
    auth.signInWithOAuth.mockRejectedValue({ name: 'AuthRetryableFetchError', status: 0 })

    expect(await signInWithGoogle('/')).toBe('network')
  })

  it('signs up through the API, then emails a link to /set-password (A52)', async () => {
    const bodies = signupEndpoint()
    auth.signInWithOtp.mockResolvedValue({ data: {}, error: null })

    expect(await signUp('  new@example.com ')).toBeNull()

    expect(bodies).toEqual([{ email: 'new@example.com' }])
    expect(auth.signInWithOtp).toHaveBeenCalledExactlyOnceWith({
      email: 'new@example.com',
      options: {
        shouldCreateUser: false,
        emailRedirectTo: `${window.location.origin}/auth/callback?next=%2Fset-password`,
      },
    })
  })

  it.each([
    [429, { code: 'rate_limited', message: 'slow down' }, 'rate_limited'],
    [422, { code: 'invalid_email', message: 'no' }, 'invalid_email'],
    [422, { code: 'validation_error', message: 'body.email: bad' }, 'invalid_email'],
    [503, { code: 'auth_unavailable', message: 'down' }, 'signup_unavailable'],
  ] as const)('reports an API %i %o as %s and sends no email', async (status, body, kind) => {
    signupEndpoint(status, body)

    expect(await signUp('new@example.com')).toBe(kind)
    expect(auth.signInWithOtp).not.toHaveBeenCalled()
  })

  it('reports an unreachable API as a network failure', async () => {
    server.use(http.post(SIGNUP, () => HttpResponse.error()))

    expect(await signUp('new@example.com')).toBe('network')
  })

  it('reports Supabase refusing to send the email as its kind', async () => {
    signupEndpoint()
    auth.signInWithOtp.mockResolvedValue({
      data: {},
      error: { code: 'over_email_send_rate_limit', status: 429 },
    })

    expect(await signUp('new@example.com')).toBe('rate_limited')
  })

  it('reports a thrown network failure instead of crashing', async () => {
    auth.signInWithPassword.mockRejectedValue({ name: 'AuthRetryableFetchError', status: 0 })

    expect(await signInWithPassword('a@example.com', 'x')).toBe('network')
  })

  it('reports wrong credentials as invalid_credentials', async () => {
    auth.signInWithPassword.mockResolvedValue({
      data: {},
      error: { code: 'invalid_credentials', status: 400 },
    })

    expect(await signInWithPassword('a@example.com', 'wrong')).toBe('invalid_credentials')
  })

  it('signs out of this browser only (A47)', async () => {
    auth.signOut.mockResolvedValue({ error: null })

    await signOutLocally()

    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('reports how the code exchange ended', async () => {
    auth.exchangeCodeForSession.mockResolvedValueOnce({ data: {}, error: null })
    auth.exchangeCodeForSession.mockResolvedValueOnce({
      data: {},
      error: { code: 'flow_state_expired' },
    })
    auth.exchangeCodeForSession.mockResolvedValueOnce({
      data: {},
      error: { code: 'flow_state_not_found' },
    })
    auth.exchangeCodeForSession.mockResolvedValueOnce({ data: {}, error: { code: 'bad_code' } })
    auth.exchangeCodeForSession.mockResolvedValueOnce({ data: {}, error: {} })

    expect(await exchangeCodeForSession('good')).toBe('ok')
    expect(await exchangeCodeForSession('late')).toBe('too_late')
    expect(await exchangeCodeForSession('gone')).toBe('too_late')
    expect(await exchangeCodeForSession('bad')).toBe('failed')
    expect(await exchangeCodeForSession('uncoded')).toBe('failed')
  })

  it('asks for a reset link that leads to /set-password (A45, A52)', async () => {
    auth.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null })

    expect(await requestPasswordReset(' a@example.com ')).toBeNull()
    expect(auth.resetPasswordForEmail).toHaveBeenCalledExactlyOnceWith('a@example.com', {
      redirectTo: `${window.location.origin}/auth/callback?next=%2Fset-password`,
    })
  })

  // Regression: a quick repeat gets 429 only for an existing account, so
  // reporting it would reveal which emails have accounts (A49).
  it.each([
    [{ code: 'over_email_send_rate_limit', status: 429 }],
    [{ status: 429 }],
    [{ code: 'unexpected_failure', status: 500 }],
  ])('reports a reset refusal %o as sent', async (error) => {
    auth.resetPasswordForEmail.mockResolvedValue({ data: {}, error })

    expect(await requestPasswordReset('a@example.com')).toBeNull()
  })

  it('still reports a failed connection or a malformed address on reset', async () => {
    auth.resetPasswordForEmail.mockRejectedValueOnce({ name: 'AuthRetryableFetchError', status: 0 })
    auth.resetPasswordForEmail.mockResolvedValueOnce({
      data: {},
      error: { code: 'email_address_invalid', status: 400 },
    })

    expect(await requestPasswordReset('a@example.com')).toBe('network')
    expect(await requestPasswordReset('a@example')).toBe('invalid_email')
  })

  it('sets the password, reporting Supabase refusals as kinds', async () => {
    auth.updateUser.mockResolvedValueOnce({ data: {}, error: null })
    auth.updateUser.mockResolvedValueOnce({ data: {}, error: { code: 'weak_password' } })
    auth.updateUser.mockResolvedValueOnce({ data: {}, error: { code: 'same_password' } })

    expect(await choosePassword('long-enough-1')).toBeNull()
    expect(auth.updateUser).toHaveBeenCalledWith({ password: 'long-enough-1' })
    expect(await choosePassword('short')).toBe('weak_password')
    expect(await choosePassword('long-enough-1')).toBe('same_password')
  })

  it('signs out every other session (A52)', async () => {
    auth.signOut.mockResolvedValueOnce({ error: null })
    auth.signOut.mockResolvedValueOnce({ error: { message: 'nope' } })
    auth.signOut.mockRejectedValueOnce(new Error('offline'))

    expect(await signOutOtherSessions()).toBe(true)
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'others' })
    expect(await signOutOtherSessions()).toBe(false)
    expect(await signOutOtherSessions()).toBe(false)
  })

  it('signs out in every browser when asked (A53)', async () => {
    auth.signOut.mockResolvedValueOnce({ error: null })
    auth.signOut.mockRejectedValueOnce(new Error('offline'))

    expect(await signOutEverywhere()).toBe(true)
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'global' })
    expect(await signOutEverywhere()).toBe(false)
  })
})

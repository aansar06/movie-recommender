import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { server } from '@/test/msw'

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  signInWithOtp: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  exchangeCodeForSession: vi.fn(),
}))
vi.mock('@/lib/supabase', () => ({ supabase: { auth } }))

const { callbackUrl, exchangeCodeForSession, signInWithPassword, signOutLocally, signUp } =
  await import('@/auth/auth-actions')

const SIGNUP = 'http://api.test/api/v1/auth/signup'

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

describe('auth actions', () => {
  it('builds the callback URL on this site, with an encoded next', () => {
    expect(callbackUrl('/set-password')).toBe(
      `${window.location.origin}/auth/callback?next=%2Fset-password`,
    )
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
})

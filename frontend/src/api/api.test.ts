import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { SESSION_EXPIRED, sessionExpired } from '@/auth/session-expired'
import { server } from '@/test/msw'

// api.ts wires the client to the supabase-js singleton; replace it with a fake.
const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  refreshSession: vi.fn(),
  signOut: vi.fn(),
}))
vi.mock('@/lib/supabase', () => ({ supabase: { auth } }))

const { api } = await import('@/api/api')
const { unwrap } = await import('@/api/client')

const ME = 'http://api.test/api/v1/me'

beforeEach(() => {
  vi.resetAllMocks()
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'stale' } } })
  auth.signOut.mockResolvedValue({ error: null })
  server.use(
    http.get(ME, () =>
      HttpResponse.json({ code: 'invalid_token', message: 'expired' }, { status: 401 }),
    ),
  )
})

describe('api wiring to supabase-js (A40)', () => {
  it('signs out locally and announces the expiry when the refresh fails', async () => {
    auth.refreshSession.mockResolvedValue({ data: { session: null }, error: new Error('nope') })
    const expired = vi.fn()
    sessionExpired.addEventListener(SESSION_EXPIRED, expired)

    await expect(unwrap(api.GET('/api/v1/me'))).rejects.toMatchObject({ code: 'invalid_token' })

    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(expired).toHaveBeenCalledOnce()
    sessionExpired.removeEventListener(SESSION_EXPIRED, expired)
  })

  it('uses the refreshed session’s token for the retry', async () => {
    auth.refreshSession.mockResolvedValue({ data: { session: { access_token: 'fresh' } }, error: null })
    server.use(
      http.get(ME, ({ request }) =>
        request.headers.get('Authorization') === 'Bearer fresh'
          ? HttpResponse.json({ user_id: '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b', is_demo: false })
          : HttpResponse.json({ code: 'invalid_token', message: 'expired' }, { status: 401 }),
      ),
    )

    await expect(unwrap(api.GET('/api/v1/me'))).resolves.toEqual({
      user_id: '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b',
      is_demo: false,
    })
    expect(auth.signOut).not.toHaveBeenCalled()
  })
})

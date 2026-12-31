import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { createApiClient, createSessionFetch, type SessionHooks, unwrap } from '@/api/client'
import { ApiError } from '@/api/errors'
import { createQueryClient } from '@/lib/query-client'
import { server } from '@/test/msw'

const API = 'http://api.test'
const ME = `${API}/api/v1/me`
const USER_ID = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b'

const INVALID_TOKEN = { code: 'invalid_token', message: 'Your session is invalid or has expired.' }

/**
 * A session whose stored token is "stale" until refreshed. `refreshTo` is the
 * token a refresh produces (null: the refresh fails).
 */
function fakeSession(refreshTo: string | null = 'fresh') {
  let token: string | null = 'stale'
  const hooks = {
    getAccessToken: vi.fn(() => Promise.resolve(token)),
    refreshAccessToken: vi.fn(async () => {
      // Resolve on a later tick, so concurrent 401s really overlap the refresh.
      await new Promise((resolve) => setTimeout(resolve, 10))
      token = refreshTo
      return refreshTo
    }),
    onSessionExpired: vi.fn(() => Promise.resolve()),
  } satisfies SessionHooks
  return hooks
}

/** /me accepts only the "fresh" token; every request is recorded. */
function meAcceptingOnlyFreshToken() {
  const seen: (string | null)[] = []
  server.use(
    http.get(ME, ({ request }) => {
      const authorization = request.headers.get('Authorization')
      seen.push(authorization)
      return authorization === 'Bearer fresh'
        ? HttpResponse.json({ user_id: USER_ID, is_demo: false })
        : HttpResponse.json(INVALID_TOKEN, { status: 401 })
    }),
  )
  return seen
}

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise
  } catch (error) {
    if (error instanceof ApiError) return error
    throw error
  }
  throw new Error('expected the request to fail')
}

describe('refresh once on 401 invalid_token (A40)', () => {
  it('refreshes, retries with the new token, and succeeds', async () => {
    const session = fakeSession()
    const seen = meAcceptingOnlyFreshToken()

    const me = await unwrap(createApiClient(API, session).GET('/api/v1/me'))

    expect(me).toEqual({ user_id: USER_ID, is_demo: false })
    expect(seen).toEqual(['Bearer stale', 'Bearer fresh'])
    expect(session.refreshAccessToken).toHaveBeenCalledOnce()
    expect(session.onSessionExpired).not.toHaveBeenCalled()
  })

  it('ends the session when the refresh fails, without retrying', async () => {
    const session = fakeSession(null)
    const seen = meAcceptingOnlyFreshToken()

    const error = await failure(unwrap(createApiClient(API, session).GET('/api/v1/me')))

    expect(error.code).toBe('invalid_token')
    expect(seen).toHaveLength(1)
    expect(session.onSessionExpired).toHaveBeenCalledOnce()
  })

  it('ends the session when the retry is rejected too, and retries only once', async () => {
    const session = fakeSession('also-rejected')
    const seen = meAcceptingOnlyFreshToken()

    const error = await failure(unwrap(createApiClient(API, session).GET('/api/v1/me')))

    expect(error.code).toBe('invalid_token')
    expect(seen).toEqual(['Bearer stale', 'Bearer also-rejected'])
    expect(session.refreshAccessToken).toHaveBeenCalledOnce()
    expect(session.onSessionExpired).toHaveBeenCalledOnce()
  })

  it('shares one refresh between requests rejected at the same time', async () => {
    const session = fakeSession()
    meAcceptingOnlyFreshToken()
    const client = createApiClient(API, session)

    const results = await Promise.all([1, 2, 3].map(() => unwrap(client.GET('/api/v1/me'))))

    expect(results).toHaveLength(3)
    expect(session.refreshAccessToken).toHaveBeenCalledOnce()
    expect(session.onSessionExpired).not.toHaveBeenCalled()
  })

  it('does not retry 401 not_authenticated', async () => {
    const session = fakeSession()
    server.use(
      http.get(ME, () =>
        HttpResponse.json({ code: 'not_authenticated', message: 'Sign in.' }, { status: 401 }),
      ),
    )

    const error = await failure(unwrap(createApiClient(API, session).GET('/api/v1/me')))

    expect(error.code).toBe('not_authenticated')
    expect(session.refreshAccessToken).not.toHaveBeenCalled()
    expect(session.onSessionExpired).not.toHaveBeenCalled()
  })

  it('never ends the session on 503 auth_unavailable', async () => {
    const session = fakeSession()
    server.use(
      http.get(ME, () =>
        HttpResponse.json({ code: 'auth_unavailable', message: 'Try again.' }, { status: 503 }),
      ),
    )

    const error = await failure(unwrap(createApiClient(API, session).GET('/api/v1/me')))

    expect(error.code).toBe('auth_unavailable')
    expect(session.refreshAccessToken).not.toHaveBeenCalled()
    expect(session.onSessionExpired).not.toHaveBeenCalled()
  })

  it('does not treat a 401 in another shape as an expired token', async () => {
    const session = fakeSession()
    server.use(http.get(ME, () => new HttpResponse('Unauthorized', { status: 401 })))

    await failure(unwrap(createApiClient(API, session).GET('/api/v1/me')))

    expect(session.refreshAccessToken).not.toHaveBeenCalled()
  })

  it('resends the request body on the retry', async () => {
    const session = fakeSession()
    const bodies: string[] = []
    server.use(
      http.put(`${API}/echo`, async ({ request }) => {
        bodies.push(await request.text())
        return request.headers.get('Authorization') === 'Bearer fresh'
          ? HttpResponse.json({ ok: true })
          : HttpResponse.json(INVALID_TOKEN, { status: 401 })
      }),
    )
    const sessionFetch = createSessionFetch(session)

    const response = await sessionFetch(
      new Request(`${API}/echo`, { method: 'PUT', body: '{"movie_id":42}' }),
    )

    expect(response.status).toBe(200)
    expect(bodies).toEqual(['{"movie_id":42}', '{"movie_id":42}'])
  })
})

describe('TanStack Query retries do not interfere with the refresh (A40)', () => {
  // The app's real retry policy, with no delay between retries so the test is fast.
  function renderMeQuery(session: SessionHooks) {
    const queryClient = createQueryClient()
    queryClient.setDefaultOptions({
      queries: { ...queryClient.getDefaultOptions().queries, retryDelay: 0 },
    })
    const client = createApiClient(API, session)
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )
    return renderHook(
      () => useQuery({ queryKey: ['me'], queryFn: () => unwrap(client.GET('/api/v1/me')) }),
      { wrapper },
    )
  }

  it('succeeds after one refresh, with exactly two API calls', async () => {
    const session = fakeSession()
    const seen = meAcceptingOnlyFreshToken()

    const { result } = renderMeQuery(session)

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true)
    })
    expect(seen).toEqual(['Bearer stale', 'Bearer fresh'])
    expect(session.refreshAccessToken).toHaveBeenCalledOnce()
  })

  it('does not repeat the refresh cycle when the session has expired', async () => {
    // Without the 4xx rule, TanStack would rerun the whole query 3 more times:
    // 8 API calls, 4 refreshes and 4 sign-outs instead of 2, 1 and 1.
    const session = fakeSession('also-rejected')
    const seen = meAcceptingOnlyFreshToken()

    const { result } = renderMeQuery(session)

    await waitFor(() => {
      expect(result.current.isError).toBe(true)
    })
    expect((result.current.error as ApiError).code).toBe('invalid_token')
    expect(seen).toHaveLength(2)
    expect(session.refreshAccessToken).toHaveBeenCalledOnce()
    expect(session.onSessionExpired).toHaveBeenCalledOnce()
  })

  it('retries a 503 auth_unavailable without refreshing or signing out', async () => {
    const session = fakeSession()
    let calls = 0
    server.use(
      http.get(ME, () => {
        calls += 1
        return HttpResponse.json({ code: 'auth_unavailable', message: 'x' }, { status: 503 })
      }),
    )

    const { result } = renderMeQuery(session)

    await waitFor(() => {
      expect(result.current.isError).toBe(true)
    })
    expect(calls).toBe(4) // the first try plus TanStack's 3 retries
    expect(session.refreshAccessToken).not.toHaveBeenCalled()
    expect(session.onSessionExpired).not.toHaveBeenCalled()
  })
})

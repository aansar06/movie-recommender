import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { createApiClient, unwrap } from '@/api/client'
import { ApiError } from '@/api/errors'
import { server } from '@/test/msw'

const API = 'http://api.test'
const ME = `${API}/api/v1/me`
const USER_ID = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b'

function clientWithToken(token: string | null) {
  return createApiClient(API, {
    getAccessToken: () => Promise.resolve(token),
    refreshAccessToken: () => Promise.resolve(null),
    onSessionExpired: () => Promise.resolve(),
  })
}

async function rejection(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise
  } catch (error) {
    if (error instanceof ApiError) return error
    throw error
  }
  throw new Error('expected the request to fail')
}

describe('API client token (A37)', () => {
  it('sends the access token when signed in', async () => {
    let authorization: string | null = null
    server.use(
      http.get(ME, ({ request }) => {
        authorization = request.headers.get('Authorization')
        return HttpResponse.json({ user_id: USER_ID, is_demo: false })
      }),
    )

    const me = await unwrap(clientWithToken('access-token-123').GET('/api/v1/me'))

    expect(authorization).toBe('Bearer access-token-123')
    expect(me).toEqual({ user_id: USER_ID, is_demo: false })
  })

  it('sends no Authorization header when signed out', async () => {
    let hasAuthorization = true
    server.use(
      http.get(`${API}/api/v1/health`, ({ request }) => {
        hasAuthorization = request.headers.has('Authorization')
        return HttpResponse.json({ status: 'ok' })
      }),
    )

    await unwrap(clientWithToken(null).GET('/api/v1/health'))

    expect(hasAuthorization).toBe(false)
  })

  it('asks for the token on every request, so a refreshed token is used', async () => {
    const tokens = ['first', 'second']
    const seen: (string | null)[] = []
    server.use(
      http.get(ME, ({ request }) => {
        seen.push(request.headers.get('Authorization'))
        return HttpResponse.json({ user_id: USER_ID, is_demo: false })
      }),
    )
    const client = createApiClient(API, {
      getAccessToken: () => Promise.resolve(tokens.shift() ?? null),
      refreshAccessToken: () => Promise.resolve(null),
      onSessionExpired: () => Promise.resolve(),
    })

    await unwrap(client.GET('/api/v1/me'))
    await unwrap(client.GET('/api/v1/me'))

    expect(seen).toEqual(['Bearer first', 'Bearer second'])
  })
})

describe('API errors keep the {code, message} shape (plan Section 11)', () => {
  it('turns an API error body into an ApiError', async () => {
    server.use(
      http.get(ME, () =>
        HttpResponse.json(
          { code: 'invalid_token', message: 'Your session is invalid or has expired.' },
          { status: 401 },
        ),
      ),
    )

    const error = await rejection(unwrap(clientWithToken('expired').GET('/api/v1/me')))

    expect(error.status).toBe(401)
    expect(error.code).toBe('invalid_token')
    expect(error.message).toBe('Your session is invalid or has expired.')
  })

  it('reports a response in another shape as unexpected_response', async () => {
    server.use(
      http.get(ME, () => new HttpResponse('<html>Bad Gateway</html>', { status: 502 })),
    )

    const error = await rejection(unwrap(clientWithToken('t').GET('/api/v1/me')))

    expect(error.status).toBe(502)
    expect(error.code).toBe('unexpected_response')
  })

  it('reports a failed connection as network_error', async () => {
    server.use(http.get(ME, () => HttpResponse.error()))

    const error = await rejection(unwrap(clientWithToken('t').GET('/api/v1/me')))

    expect(error.status).toBe(0)
    expect(error.code).toBe('network_error')
  })
})

import createClient from 'openapi-fetch'

import { ApiError, NETWORK_ERROR_CODE, toApiError } from '@/api/errors'
import type { paths } from '@/api/schema'

/** How the client gets tokens and ends a session; supabase-js in the app. */
export interface SessionHooks {
  /** The current access token, or null when signed out. */
  getAccessToken: () => Promise<string | null>
  /** Ask Supabase for a fresh session; resolve to its token, or null on failure. */
  refreshAccessToken: () => Promise<string | null>
  /** The session cannot be recovered: sign out and send the user to sign-in. */
  onSessionExpired: () => Promise<void>
}

const INVALID_TOKEN_CODE = 'invalid_token'

async function isInvalidToken(response: Response): Promise<boolean> {
  if (response.status !== 401) return false
  try {
    // Read a copy: the caller still needs the original body.
    const body: unknown = await response.clone().json()
    return typeof body === 'object' && body !== null && 'code' in body
      ? body.code === INVALID_TOKEN_CODE
      : false
  } catch {
    return false
  }
}

function withToken(request: Request, token: string | null): Request {
  const copy = new Request(request)
  if (token) {
    copy.headers.set('Authorization', `Bearer ${token}`)
  } else {
    copy.headers.delete('Authorization')
  }
  return copy
}

/**
 * fetch with the session rules of plan Section 21, A40:
 * - every request carries the current access token;
 * - on 401 invalid_token, refresh the session once and retry the request once;
 *   requests that fail together share that single refresh;
 * - if the refresh fails or the retry is rejected too, the session has expired;
 * - 401 not_authenticated is never retried, and other errors (such as 503
 *   auth_unavailable) never end the session.
 */
export function createSessionFetch(session: SessionHooks) {
  let refreshing: Promise<string | null> | null = null

  function refreshOnce(): Promise<string | null> {
    refreshing ??= session.refreshAccessToken().finally(() => {
      refreshing = null
    })
    return refreshing
  }

  return async function sessionFetch(request: Request): Promise<Response> {
    // Keep an unread copy for a possible retry: sending a request consumes its
    // body, so a PUT could not otherwise be sent twice.
    const spare = request.clone()
    // Look fetch up on each call instead of capturing it, so test tools that
    // replace fetch (MSW) see every request.
    const first = await globalThis.fetch(withToken(request, await session.getAccessToken()))
    if (!(await isInvalidToken(first))) return first

    const token = await refreshOnce()
    if (!token) {
      await session.onSessionExpired()
      return first
    }
    const retried = await globalThis.fetch(withToken(spare, token))
    if (await isInvalidToken(retried)) {
      await session.onSessionExpired()
    }
    return retried
  }
}

/**
 * A typed client for our API (plan Section 21, A37): paths, parameters and
 * response bodies come from the generated schema, so a call that does not
 * match the API fails `tsc`.
 */
export function createApiClient(baseUrl: string, session: SessionHooks) {
  return createClient<paths>({ baseUrl, fetch: createSessionFetch(session) })
}

export type ApiClient = ReturnType<typeof createApiClient>

interface FetchResult<T> {
  data?: T
  error?: unknown
  response: Response
}

/**
 * Resolve to the response body, or throw an ApiError. openapi-fetch returns
 * errors as values; throwing lets TanStack Query treat them as failures.
 */
export async function unwrap<T>(request: Promise<FetchResult<T>>): Promise<T> {
  let result: FetchResult<T>
  try {
    result = await request
  } catch {
    throw new ApiError(0, NETWORK_ERROR_CODE, 'Could not reach the server. Check your connection.')
  }
  if (!result.response.ok) {
    throw toApiError(result.response.status, result.error)
  }
  return result.data as T
}

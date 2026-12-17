import createClient, { type Middleware } from 'openapi-fetch'

import { ApiError, NETWORK_ERROR_CODE, toApiError } from '@/api/errors'
import type { paths } from '@/api/schema'

/** Returns the current access token, or null when signed out. */
export type GetAccessToken = () => Promise<string | null>

/**
 * A typed client for our API (plan Section 21, A37): paths, parameters and
 * response bodies come from the generated schema, so a call that does not
 * match the API fails `tsc`.
 */
export function createApiClient(baseUrl: string, getAccessToken: GetAccessToken) {
  const client = createClient<paths>({
    baseUrl,
    // Look fetch up on each call instead of capturing it now, so test tools
    // that replace fetch (MSW) see every request.
    fetch: (request) => globalThis.fetch(request),
  })

  const attachToken: Middleware = {
    async onRequest({ request }) {
      const token = await getAccessToken()
      if (token) {
        request.headers.set('Authorization', `Bearer ${token}`)
      }
      return request
    },
  }
  client.use(attachToken)
  return client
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

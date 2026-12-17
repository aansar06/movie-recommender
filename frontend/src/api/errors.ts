import type { components } from '@/api/schema'

/** The API's error body, as documented in its OpenAPI schema. */
export type ErrorResponse = components['schemas']['ErrorResponse']

/**
 * Every API failure becomes an ApiError with the API's `code` and `message`
 * (plan Section 11), so screens handle one shape.
 */
export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

/** The request never got a response: offline, DNS failure, CORS rejection. */
export const NETWORK_ERROR_CODE = 'network_error'
/** A response that is not in the API's error shape, e.g. a proxy's HTML page. */
export const UNEXPECTED_RESPONSE_CODE = 'unexpected_response'

// Checked at runtime even though the schema documents it: a proxy, CDN or
// gateway in front of the API can answer with something else entirely.
function isErrorBody(body: unknown): body is ErrorResponse {
  return (
    typeof body === 'object' &&
    body !== null &&
    'code' in body &&
    typeof body.code === 'string' &&
    'message' in body &&
    typeof body.message === 'string'
  )
}

/** Build an ApiError from a failed response's parsed body. */
export function toApiError(status: number, body: unknown): ApiError {
  if (isErrorBody(body)) {
    return new ApiError(status, body.code, body.message)
  }
  return new ApiError(status, UNEXPECTED_RESPONSE_CODE, 'Something went wrong. Try again.')
}

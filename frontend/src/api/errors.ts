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

function isErrorBody(body: unknown): body is { code: string; message: string } {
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

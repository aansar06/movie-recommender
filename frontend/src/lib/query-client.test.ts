import { describe, expect, it } from 'vitest'

import { ApiError } from '@/api/errors'
import { shouldRetry } from '@/lib/query-client'

describe('shouldRetry', () => {
  it.each([400, 401, 403, 404, 422])('does not retry a %i: the same request fails again', (status) => {
    expect(shouldRetry(0, new ApiError(status, 'x', 'x'))).toBe(false)
  })

  it.each([0, 500, 503])('retries a %i, which may be temporary', (status) => {
    expect(shouldRetry(0, new ApiError(status, 'x', 'x'))).toBe(true)
  })

  it('stops after three retries', () => {
    const error = new ApiError(503, 'auth_unavailable', 'x')

    expect(shouldRetry(2, error)).toBe(true)
    expect(shouldRetry(3, error)).toBe(false)
  })
})

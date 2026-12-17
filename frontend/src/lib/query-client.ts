import { QueryClient } from '@tanstack/react-query'

import { ApiError } from '@/api/errors'

// TanStack Query's own default number of retries.
const MAX_RETRIES = 3

/**
 * Retry failures that may be temporary (network errors, 5xx), but not 4xx
 * errors such as 401 or 404: repeating the same request will not change them.
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
    return false
  }
  return failureCount < MAX_RETRIES
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: shouldRetry },
    },
  })
}

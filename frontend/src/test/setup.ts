// Adds DOM matchers such as toBeInTheDocument() to Vitest's expect().
import '@testing-library/jest-dom/vitest'

import { cleanup } from '@testing-library/react'
import { afterAll, afterEach, beforeAll } from 'vitest'

import { server } from '@/test/msw'

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' })
})

// Unmount rendered components and drop per-test request handlers between tests
// so they cannot affect each other.
afterEach(() => {
  cleanup()
  server.resetHandlers()
})

afterAll(() => {
  server.close()
})

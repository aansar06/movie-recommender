import { setupServer } from 'msw/node'

/**
 * Intercepts every fetch in tests. Tests add handlers with `server.use(...)`;
 * an unhandled request fails the test, so nothing reaches a real network.
 */
export const server = setupServer()

/**
 * Announces that the session could not be recovered (plan Section 21, A40).
 *
 * The API client lives outside React and the router, so it cannot navigate.
 * It fires this event instead, and main.tsx sends the user to sign-in.
 */
export const sessionExpired = new EventTarget()

export const SESSION_EXPIRED = 'session-expired'

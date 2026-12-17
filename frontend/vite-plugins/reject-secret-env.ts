/**
 * Stops `vite` and `vite build` if a VITE_ variable holds a secret (plan
 * Section 21, A39).
 *
 * Vite copies every VITE_ variable into the JavaScript it serves, so anything
 * in one is readable by every visitor. A Supabase secret key pasted into the
 * wrong variable would hand out full database access; this check turns that
 * mistake into a failed build instead of a leak.
 */
import type { Plugin } from 'vite'

const SECRET_KEY_MARKER = 'sb_secret_'

/** True if `value` is a JWT whose payload says role "service_role". */
function isServiceRoleJwt(value: string): boolean {
  const parts = value.split('.')
  if (parts.length !== 3) return false
  try {
    const payload: unknown = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
    return (
      typeof payload === 'object' &&
      payload !== null &&
      'role' in payload &&
      payload.role === 'service_role'
    )
  } catch {
    return false // not JSON, so not a JWT payload
  }
}

/** The names (never the values) of VITE_ variables that look like secrets. */
export function findSecretEnvVars(env: Record<string, string | undefined>): string[] {
  return Object.entries(env)
    .filter(([name]) => name.startsWith('VITE_'))
    .filter(([, value]) => value !== undefined)
    .filter(([, value = '']) => value.includes(SECRET_KEY_MARKER) || isServiceRoleJwt(value.trim()))
    .map(([name]) => name)
    .sort()
}

export function rejectSecretEnv(): Plugin {
  return {
    name: 'reject-secret-env',
    // Runs for both `vite` (dev) and `vite build`, after Vite has loaded `.env`.
    configResolved(config) {
      const offenders = findSecretEnvVars(config.env)
      if (offenders.length > 0) {
        // Names only: printing the value would leak it into terminal and CI logs.
        throw new Error(
          `${offenders.join(', ')} looks like a secret key. VITE_ variables are ` +
            'shipped to every visitor; move it to a backend-only variable (plan A39).',
        )
      }
    },
  }
}

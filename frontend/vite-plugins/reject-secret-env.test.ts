import { describe, expect, it } from 'vitest'

import { findSecretEnvVars, rejectSecretEnv } from './reject-secret-env.ts'

function jwtWithPayload(payload: object): string {
  const encode = (data: object) => Buffer.from(JSON.stringify(data)).toString('base64url')
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.signature`
}

const CLEAN_ENV = {
  VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_example',
  VITE_API_URL: 'http://localhost:8000',
}

describe('findSecretEnvVars (A39)', () => {
  it('accepts the normal frontend variables', () => {
    expect(findSecretEnvVars(CLEAN_ENV)).toEqual([])
  })

  it('flags a Supabase secret key', () => {
    const env = { ...CLEAN_ENV, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_abc123' }

    expect(findSecretEnvVars(env)).toEqual(['VITE_SUPABASE_PUBLISHABLE_KEY'])
  })

  it('flags a legacy service-role JWT', () => {
    const env = { ...CLEAN_ENV, VITE_KEY: jwtWithPayload({ role: 'service_role' }) }

    expect(findSecretEnvVars(env)).toEqual(['VITE_KEY'])
  })

  it('allows a legacy anon JWT, which is public by design', () => {
    const env = { ...CLEAN_ENV, VITE_KEY: jwtWithPayload({ role: 'anon' }) }

    expect(findSecretEnvVars(env)).toEqual([])
  })

  it('ignores variables the browser never sees', () => {
    expect(findSecretEnvVars({ SUPABASE_SECRET_KEY: 'sb_secret_abc123' })).toEqual([])
  })

  it('does not crash on dotted values that are not JWTs', () => {
    expect(findSecretEnvVars({ VITE_VERSION: '1.2.3', VITE_HOST: 'a.b.c' })).toEqual([])
  })
})

describe('rejectSecretEnv plugin', () => {
  function runPlugin(env: Record<string, string>) {
    const hook = rejectSecretEnv().configResolved
    if (typeof hook !== 'function') throw new Error('expected a configResolved function')
    // Only `env` is read; the rest of Vite's resolved config is irrelevant here.
    return () => hook.call({} as never, { env } as never)
  }

  it('stops Vite, naming the variable but never printing its value', () => {
    const secret = 'sb_secret_do_not_print'
    const run = runPlugin({ ...CLEAN_ENV, VITE_OOPS: secret })

    expect(run).toThrow(/VITE_OOPS looks like a secret key/)
    expect(run).not.toThrow(new RegExp(secret))
  })

  it('lets a clean environment through', () => {
    expect(runPlugin(CLEAN_ENV)).not.toThrow()
  })
})

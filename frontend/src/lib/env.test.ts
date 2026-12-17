import { afterEach, describe, expect, it, vi } from 'vitest'

// env.ts reads import.meta.env when first imported, so each test re-imports it.
async function loadEnv() {
  vi.resetModules()
  return (await import('@/lib/env')).env
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('env', () => {
  it('reads the three VITE_ variables', async () => {
    expect(await loadEnv()).toEqual({
      supabaseUrl: 'http://supabase.test',
      supabasePublishableKey: 'sb_publishable_test',
      apiUrl: 'http://api.test',
    })
  })

  it('fails at startup, naming the variable, when one is missing', async () => {
    vi.stubEnv('VITE_API_URL', '')

    await expect(loadEnv()).rejects.toThrow('VITE_API_URL is not set')
  })
})

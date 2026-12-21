import type { Session } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'

import { signedInByRecentLink } from '@/auth/recent-link-sign-in'
import { fakeAccessToken } from '@/test/render-app'

const NOW = Date.UTC(2026, 11, 21, 12, 0, 0)
const NOW_S = NOW / 1000

function session(amr: unknown): Session {
  return { access_token: fakeAccessToken({ amr }) } as Session
}

describe('signedInByRecentLink (A53)', () => {
  it.each(['magiclink', 'recovery'])('accepts a %s sign-in inside the window', (method) => {
    expect(signedInByRecentLink(session([{ method, timestamp: NOW_S - 60 }]), NOW, 15)).toBe(true)
  })

  it('accepts a sign-in exactly at the edge of the window', () => {
    const edge = session([{ method: 'magiclink', timestamp: NOW_S - 15 * 60 }])

    expect(signedInByRecentLink(edge, NOW, 15)).toBe(true)
  })

  it('refuses a link sign-in older than the window', () => {
    const old = session([{ method: 'recovery', timestamp: NOW_S - 15 * 60 - 1 }])

    expect(signedInByRecentLink(old, NOW, 15)).toBe(false)
  })

  it.each(['password', 'oauth', 'otp'])('refuses a recent %s sign-in', (method) => {
    expect(signedInByRecentLink(session([{ method, timestamp: NOW_S }]), NOW, 15)).toBe(false)
  })

  it('accepts when any recorded method is a recent link', () => {
    const both = session([
      { method: 'password', timestamp: NOW_S - 3600 },
      { method: 'magiclink', timestamp: NOW_S - 30 },
    ])

    expect(signedInByRecentLink(both, NOW, 15)).toBe(true)
  })

  it.each([
    ['no amr', fakeAccessToken({})],
    ['amr not a list', fakeAccessToken({ amr: 'magiclink' })],
    ['malformed entries', fakeAccessToken({ amr: [{ method: 'magiclink' }, 'x'] })],
    ['not a JWT', 'token'],
    ['bad base64', 'a.@@@.b'],
  ])('refuses a token with %s', (_name, token) => {
    expect(signedInByRecentLink({ access_token: token } as Session, NOW, 15)).toBe(false)
  })
})

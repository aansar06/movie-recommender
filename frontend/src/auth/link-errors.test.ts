import { describe, expect, it } from 'vitest'

import { readGoogleError, readLinkError } from '@/auth/link-errors'

describe('readLinkError (A45)', () => {
  it('finds no error in a normal callback link', () => {
    expect(readLinkError('?code=abc&next=%2Freset-password', '')).toBeNull()
  })

  it.each(['otp_expired', 'flow_state_expired', 'flow_state_not_found'])(
    'reports %s as an expired or used link',
    (code) => {
      expect(readLinkError(`?error=access_denied&error_code=${code}`, '')).toBe('expired')
    },
  )

  it('reports any other error as an invalid link', () => {
    expect(readLinkError('?error=server_error&error_description=Oops', '')).toBe('invalid')
  })

  it('also reads errors from the #fragment', () => {
    expect(readLinkError('', '#error=access_denied&error_code=otp_expired')).toBe('expired')
  })
})

describe('readGoogleError', () => {
  it('finds no error in a normal return', () => {
    expect(readGoogleError('?code=abc&next=%2F&via=google', '')).toBeNull()
  })

  it('reports choosing Cancel on Google as cancelled', () => {
    // As Supabase sends it (checked locally 2026-12-30).
    expect(
      readGoogleError('?error=access_denied&error_description=&next=%2F', '#error=access_denied'),
    ).toBe('cancelled')
  })

  it.each([
    ['?error=server_error&error_description=boom', ''],
    ['?error=server_error&error_code=unexpected_failure', ''],
    ['?error=access_denied&error_code=signup_disabled', ''],
    ['', '#error=server_error'],
  ])('reports any other error as failed: %s%s', (search, hash) => {
    expect(readGoogleError(search, hash)).toBe('failed')
  })
})

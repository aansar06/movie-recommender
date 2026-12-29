import { describe, expect, it } from 'vitest'

import { readLinkError } from '@/auth/link-errors'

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

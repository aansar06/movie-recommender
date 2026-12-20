import { describe, expect, it } from 'vitest'

import { AUTH_ERROR_MESSAGES, toAuthErrorKind } from '@/auth/auth-errors'

describe('toAuthErrorKind', () => {
  it.each([
    ['invalid_credentials', 'invalid_credentials'],
    ['user_not_found', 'invalid_credentials'],
    ['email_not_confirmed', 'email_not_confirmed'],
    ['weak_password', 'weak_password'],
    ['email_address_invalid', 'invalid_email'],
    ['over_request_rate_limit', 'rate_limited'],
    ['over_email_send_rate_limit', 'rate_limited'],
  ])('maps the code %s to %s', (code, kind) => {
    expect(toAuthErrorKind({ code, status: 400 })).toBe(kind)
  })

  it('reports a failed connection as network', () => {
    expect(toAuthErrorKind({ name: 'AuthRetryableFetchError', status: 0 })).toBe('network')
  })

  it('reports an uncoded 429 as rate_limited', () => {
    expect(toAuthErrorKind({ status: 429 })).toBe('rate_limited')
  })

  it.each([null, 'boom', { code: 'something_new' }])('reports %o as unknown', (error) => {
    expect(toAuthErrorKind(error)).toBe('unknown')
  })

  it('gives a wrong password and an unknown email the same message (A49)', () => {
    const wrongPassword = AUTH_ERROR_MESSAGES[toAuthErrorKind({ code: 'invalid_credentials' })]
    const unknownEmail = AUTH_ERROR_MESSAGES[toAuthErrorKind({ code: 'user_not_found' })]

    expect(wrongPassword).toBe(unknownEmail)
  })
})

import { describe, expect, it } from 'vitest'

import { loginPathFor, safeRedirectPath } from '@/auth/redirect'

const ORIGIN = 'https://movies.example'

describe('safeRedirectPath (A42)', () => {
  it.each([
    ['/liked', '/liked'],
    ['/movie/42?tab=cast#top', '/movie/42?tab=cast#top'],
    // Encoded slashes stay a path on this site, so following it is safe.
    ['/%2F%2Fevil.example', '/%2F%2Fevil.example'],
  ])('follows the internal path %s', (next, expected) => {
    expect(safeRedirectPath(next, ORIGIN)).toBe(expected)
  })

  it.each([
    ['another site', 'https://evil.example/phish'],
    ['protocol-relative //', '//evil.example'],
    ['backslash /\\', '/\\evil.example'],
    ['tab hidden between the slashes', '/\t/evil.example'],
    ['newline hidden between the slashes', '/\n/evil.example'],
    ['javascript: URL', 'javascript:alert(1)'],
    ['same host on another port', 'https://movies.example:8443/liked'],
    ['empty value', ''],
    ['missing value', null],
  ])('goes to / for %s', (_label, next) => {
    expect(safeRedirectPath(next, ORIGIN)).toBe('/')
  })

  it('uses the current page’s origin by default', () => {
    expect(safeRedirectPath('/liked')).toBe('/liked')
    expect(safeRedirectPath('https://evil.example/')).toBe('/')
  })
})

describe('loginPathFor', () => {
  it('keeps the full location, encoded, in next', () => {
    const path = loginPathFor({ pathname: '/movie/42', search: '?tab=cast', hash: '#top' })

    expect(path).toBe('/login?next=%2Fmovie%2F42%3Ftab%3Dcast%23top')
  })

  it('round-trips through safeRedirectPath', () => {
    const path = loginPathFor({ pathname: '/liked', search: '?page=2', hash: '' })
    const next = new URL(path, ORIGIN).searchParams.get('next')

    expect(safeRedirectPath(next, ORIGIN)).toBe('/liked?page=2')
  })
})

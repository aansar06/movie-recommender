import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { renderApp } from '@/test/render-app'

function renderAt(path: string) {
  return renderApp(path).router
}

describe('routes', () => {
  it('renders the home page at /', () => {
    renderAt('/')

    expect(screen.getByRole('heading', { level: 1, name: 'Movie Recommender' })).toBeInTheDocument()
  })

  it('renders the not-found page for an unknown path', () => {
    renderAt('/no-such-page')

    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
  })

  // Regression test: a Base UI Button rendering a <Link> gave the <a>
  // role="button", so assistive technology announced a link as a button.
  it('links from the not-found page back to home as a real link', () => {
    renderAt('/no-such-page')

    const link = screen.getByRole('link', { name: 'Back to home' })
    expect(link).toHaveAttribute('href', '/')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})

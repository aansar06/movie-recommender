import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { AuthProvider, type SessionSource } from '@/auth/AuthProvider'
import { useAuth } from '@/auth/useAuth'

type Listener = (event: AuthChangeEvent, session: Session | null) => void

/** Stands in for supabase.auth: the test decides when sessions change. */
function fakeSessionSource() {
  let listener: Listener | null = null
  const unsubscribe = vi.fn()
  const source = {
    onAuthStateChange(callback: Listener) {
      listener = callback
      return { data: { subscription: { id: 'test', callback, unsubscribe } } }
    },
  } as unknown as SessionSource

  function emit(event: AuthChangeEvent, session: Session | null) {
    if (!listener) throw new Error('AuthProvider has not subscribed yet')
    const notify = listener
    act(() => {
      notify(event, session)
    })
  }
  return { source, emit, unsubscribe }
}

function sessionFor(userId: string): Session {
  return { access_token: `token-${userId}`, user: { id: userId } } as Session
}

function AuthStatus() {
  const auth = useAuth()
  return (
    <p>
      {auth.status === 'signedIn' ? `signed in as ${auth.session.user.id}` : auth.status}
    </p>
  )
}

function renderWithAuth(source: SessionSource, queryClient = new QueryClient()) {
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider auth={source}>
        <AuthStatus />
      </AuthProvider>
    </QueryClientProvider>,
  )
}

describe('AuthProvider', () => {
  it('is loading until Supabase reports the initial session', () => {
    const { source } = fakeSessionSource()

    renderWithAuth(source)

    expect(screen.getByText('loading')).toBeInTheDocument()
  })

  it('shows the initial session, then follows sign-out and sign-in', () => {
    const { source, emit } = fakeSessionSource()
    renderWithAuth(source)

    emit('INITIAL_SESSION', sessionFor('user-1'))
    expect(screen.getByText('signed in as user-1')).toBeInTheDocument()

    emit('SIGNED_OUT', null)
    expect(screen.getByText('signedOut')).toBeInTheDocument()

    emit('SIGNED_IN', sessionFor('user-2'))
    expect(screen.getByText('signed in as user-2')).toBeInTheDocument()
  })

  it('reports signed out when there is no initial session', () => {
    const { source, emit } = fakeSessionSource()
    renderWithAuth(source)

    emit('INITIAL_SESSION', null)

    expect(screen.getByText('signedOut')).toBeInTheDocument()
  })

  it('clears cached data on sign-out so the next user cannot see it', () => {
    const { source, emit } = fakeSessionSource()
    const queryClient = new QueryClient()
    renderWithAuth(source, queryClient)
    emit('INITIAL_SESSION', sessionFor('user-1'))
    queryClient.setQueryData(['likes'], ['movie-1'])

    emit('SIGNED_OUT', null)

    expect(queryClient.getQueryData(['likes'])).toBeUndefined()
  })

  it('clears cached data when a different user signs in', () => {
    const { source, emit } = fakeSessionSource()
    const queryClient = new QueryClient()
    renderWithAuth(source, queryClient)
    emit('INITIAL_SESSION', sessionFor('user-1'))
    queryClient.setQueryData(['likes'], ['movie-1'])

    emit('SIGNED_IN', sessionFor('user-2'))

    expect(queryClient.getQueryData(['likes'])).toBeUndefined()
  })

  it('keeps cached data when the same user’s token is refreshed', () => {
    const { source, emit } = fakeSessionSource()
    const queryClient = new QueryClient()
    renderWithAuth(source, queryClient)
    emit('INITIAL_SESSION', sessionFor('user-1'))
    queryClient.setQueryData(['likes'], ['movie-1'])

    emit('TOKEN_REFRESHED', sessionFor('user-1'))

    expect(queryClient.getQueryData(['likes'])).toEqual(['movie-1'])
  })

  it('stops listening when unmounted', () => {
    const { source, unsubscribe } = fakeSessionSource()
    const { unmount } = renderWithAuth(source)

    unmount()

    expect(unsubscribe).toHaveBeenCalledOnce()
  })

  it('useAuth outside the provider fails with a clear message', () => {
    // React logs the thrown error; silence it for this expected failure.
    vi.spyOn(console, 'error').mockImplementation(() => undefined)

    expect(() => render(<AuthStatus />)).toThrow('useAuth must be used inside <AuthProvider>')
  })
})

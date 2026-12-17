import type { Session } from '@supabase/supabase-js'
import { createContext } from 'react'

/** Where the browser's sign-in stands. "loading" until Supabase reports. */
export type AuthState =
  | { status: 'loading'; session: null }
  | { status: 'signedOut'; session: null }
  | { status: 'signedIn'; session: Session }

export const AuthContext = createContext<AuthState | null>(null)

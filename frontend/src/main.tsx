import './index.css'

import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'

import { AuthProvider } from '@/auth/AuthProvider'
import { loginPathFor } from '@/auth/redirect'
import { SESSION_EXPIRED, sessionExpired } from '@/auth/session-expired'
import { createQueryClient } from '@/lib/query-client'
import { routes } from '@/routes'

const router = createBrowserRouter(routes)
const queryClient = createQueryClient()

// The API client could not recover the session (A40): send the user to sign-in,
// bringing them back to this page afterwards.
sessionExpired.addEventListener(SESSION_EXPIRED, () => {
  void router.navigate(loginPathFor(router.state.location), { replace: true })
})

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('index.html is missing the #root element')
}

createRoot(rootElement).render(
  <StrictMode>
    {/* AuthProvider sits inside QueryClientProvider so it can clear cached
        data when the user changes. */}
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
)

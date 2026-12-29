import { Outlet } from 'react-router'

import { AppHeader } from '@/components/layout/AppHeader'

/** Every page: the header, then the page's own <main>. */
export function AppLayout() {
  return (
    <>
      <AppHeader />
      <Outlet />
    </>
  )
}

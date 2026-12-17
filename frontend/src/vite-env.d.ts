/// <reference types="vite/client" />

// The VITE_ variables the app reads (plan Section 21, A39). Typed as possibly
// undefined so src/lib/env.ts must check them.
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
  readonly VITE_API_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

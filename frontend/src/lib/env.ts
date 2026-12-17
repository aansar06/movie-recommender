/**
 * The frontend's configuration, read once from VITE_ variables (plan A39).
 *
 * A missing value fails at startup with a message saying how to fix it, rather
 * than surfacing later as a confusing network error.
 */

function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`${name} is not set. Copy .env.example to .env at the repo root and fill it in.`)
  }
  return value
}

// Each variable is read with a literal `import.meta.env.NAME`: that is the form
// Vite replaces at build time.
export const env = {
  supabaseUrl: required('VITE_SUPABASE_URL', import.meta.env.VITE_SUPABASE_URL),
  supabasePublishableKey: required(
    'VITE_SUPABASE_PUBLISHABLE_KEY',
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  ),
  apiUrl: required('VITE_API_URL', import.meta.env.VITE_API_URL),
}

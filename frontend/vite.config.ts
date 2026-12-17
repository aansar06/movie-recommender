/// <reference types="vitest/config" />
import { fileURLToPath, URL } from 'node:url'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

import { rejectSecretEnv } from './vite-plugins/reject-secret-env.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), rejectSecretEnv()],
  // One `.env` at the repo root serves the backend and the frontend; only
  // VITE_-prefixed variables reach the browser (plan Section 21, A39).
  envDir: fileURLToPath(new URL('..', import.meta.url)),
  resolve: {
    // Matches "paths" in tsconfig: "@/components/..." -> src/components/...
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: { port: 5173, strictPort: true },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    // Fixed values so tests never depend on a developer's `.env`. MSW serves
    // these hosts; nothing real is contacted.
    env: {
      VITE_SUPABASE_URL: 'http://supabase.test',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
      VITE_API_URL: 'http://api.test',
    },
  },
})

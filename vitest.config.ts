import { defineConfig } from 'vitest/config'
import path from 'path'

export default defineConfig({
  // extension/src/background.ts references these as esbuild-injected
  // `declare const` globals (see extension/build.mjs) — esbuild substitutes
  // them at extension-build time, but Vitest imports the source file
  // directly, so it needs its own substitution. Fake, obviously-not-real
  // values — tests never talk to an actual Supabase/app instance.
  define: {
    __SUPABASE_URL__: JSON.stringify('https://test-ref.supabase.co'),
    __SUPABASE_ANON_KEY__: JSON.stringify('test-anon-key'),
    __OERHUB_URL__: JSON.stringify('https://example.test'),
  },
  test: {
    environment: 'node',
    include: [
      'features/ai-chat/__tests__/**/*.test.ts',
      'lib/__tests__/**/*.test.ts',
      'app/api/snapshot/__tests__/**/*.test.ts',
      'app/api/documents/__tests__/**/*.test.ts',
      'components/**/__tests__/**/*.test.tsx',
      'tests/**/*.test.ts',
    ],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
})

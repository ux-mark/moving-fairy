import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { resolve } from 'path'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    exclude: ['e2e/**', 'node_modules/**'],
    coverage: {
      provider: 'v8',
      include: ['src/**'],
    },
  },
  resolve: {
    // The design system resolves React from its own package folder; one copy
    // for the whole test run, or its hooks see a null dispatcher.
    dedupe: ['react', 'react-dom'],
    alias: {
      '@': resolve(__dirname, './src'),
      '@thefairies/design-system/components': resolve(
        __dirname,
        './node_modules/@thefairies/design-system/src/components/index.ts'
      ),
      '@thefairies/design-system/styles/tokens.css': resolve(
        __dirname,
        './node_modules/@thefairies/design-system/src/styles/tokens.css'
      ),
      '@thefairies/design-system/styles/animations.css': resolve(
        __dirname,
        './node_modules/@thefairies/design-system/src/styles/animations.css'
      ),
    },
  },
})

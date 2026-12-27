import { defineConfig } from 'vitest/config'

// The tests that need Kiwitechnics' files in ref/.
export default defineConfig({
  test: { include: ['src/**/*.vendor.ts'], exclude: ['**/test/vendor.ts', '**/node_modules/**'] },
})

import { svelte } from '@sveltejs/vite-plugin-svelte'
import { configDefaults, defineConfig } from 'vitest/config'
import pkg from './package.json' with { type: 'json' }

// https://vite.dev/config/
export default defineConfig({
  plugins: [svelte()],
  // Relative paths, so one build works in the desktop app and under a sub-path such as GitHub Pages.
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  test: {
    // Worktrees under the repo carry their own copies of the tests.
    exclude: [...configDefaults.exclude, '.worktrees/**'],
  },
})

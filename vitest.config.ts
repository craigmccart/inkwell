import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Archived checkouts and generated build output can contain copies of the tests.
    exclude: [...configDefaults.exclude, '**/.worktrees/**', '**/.output/**'],
  },
});

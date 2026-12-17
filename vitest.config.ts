import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // An archived checkout must not duplicate or mask the current source tests.
    exclude: [...configDefaults.exclude, '**/.worktrees/**'],
  },
});

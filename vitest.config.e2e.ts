import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// The e2e tests empty tables, so they must run against a *_test database
// (test/global-setup.ts refuses anything else). Point DATABASE_URL at it with
// a .env.test file, or set it in the shell. Variables loaded here win over
// .env (process.loadEnvFile never overwrites a variable that is already set).
if (existsSync('.env.test')) process.loadEnvFile('.env.test');

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    globalSetup: ['./test/global-setup.ts'],
    // One shared test database: files must not run at the same time.
    fileParallelism: false,
  },
});

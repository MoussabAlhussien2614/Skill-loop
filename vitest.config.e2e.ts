import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// The e2e tests empty tables, so they run against the test database from
// .env.test, never the dev database in .env. Variables loaded here win over
// .env (process.loadEnvFile never overwrites a variable that is already set).
if (!existsSync('.env.test')) {
  throw new Error(
    'Missing .env.test: copy .env.test.example and point DATABASE_URL at a *_test database',
  );
}
process.loadEnvFile('.env.test');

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

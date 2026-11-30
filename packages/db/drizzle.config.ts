import { defineConfig } from 'drizzle-kit';

// Used by `drizzle-kit generate` (T3, run as `bunx --bun drizzle-kit generate`), which needs no
// database connection. No `dbCredentials` on purpose: migrations are applied with the
// programmatic migrator (ADR 0008), not with `drizzle-kit migrate`/`push`.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './migrations',
  strict: true,
  verbose: true,
});

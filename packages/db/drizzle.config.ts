import { defineConfig } from 'drizzle-kit';

// `bun run db:generate` (root) runs `drizzle-kit generate` in this folder with the root `.env`
// loaded; `generate` needs no database connection. Migrations are applied with the programmatic
// migrator (`bun run db:migrate`, ADR 0008), not with `drizzle-kit migrate`/`push`.
// `dbCredentials` is only set when `DATABASE_URL` is present, for the drizzle-kit commands that
// connect (e.g. `check`, `studio`). The URL is never hard-coded here.
const url = process.env.DATABASE_URL;

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './migrations',
  strict: true,
  verbose: true,
  ...(url ? { dbCredentials: { url } } : {}),
});

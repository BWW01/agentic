import { beforeAll, describe, expect, test } from 'bun:test';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import * as schema from '../src/schema/index.ts';

// Renders the schema with drizzle-kit's programmatic API (the same serializer `drizzle-kit
// generate` uses in T3), in memory: no database and no files are touched.
let ddl = '';

beforeAll(async () => {
  const empty = generateDrizzleJson({});
  const current = generateDrizzleJson(schema, empty.id);
  ddl = (await generateMigration(empty, current)).join('\n');
});

describe('generated DDL', () => {
  test('creates all 14 tables and 10 enum types', () => {
    expect(ddl.match(/CREATE TABLE /g)).toHaveLength(14);
    expect(ddl.match(/CREATE TYPE /g)).toHaveLength(10);
  });

  test('protected_paths default is the SPEC 7.7 array literal', () => {
    expect(ddl).toContain(
      `"protected_paths" text[] DEFAULT '{".env*","**/migrations/**",".github/workflows/**","docker-compose*.yml","Caddyfile"}' NOT NULL`,
    );
  });

  test('enum defaults', () => {
    expect(ddl).toContain(`"auth_mode" "auth_mode" DEFAULT 'subscription' NOT NULL`);
    expect(ddl).toContain(`"merge_policy" "merge_policy" DEFAULT 'auto_merge' NOT NULL`);
  });

  test('slug check constraints inline the pattern as a literal', () => {
    expect(ddl).toContain(
      `CONSTRAINT "projects_slug_kebab_case" CHECK ("projects"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')`,
    );
    expect(ddl).toContain(
      `CONSTRAINT "agents_slug_kebab_case" CHECK ("agents"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')`,
    );
  });

  test('credentials.encrypted_api_key is bytea', () => {
    expect(ddl).toContain(`"encrypted_api_key" "bytea" NOT NULL`);
  });

  test('required indexes', () => {
    expect(ddl).toContain(
      `CREATE INDEX "run_events_run_id_id_idx" ON "run_events" USING btree ("run_id","id")`,
    );
    expect(ddl).toContain(`CREATE INDEX "jobs_status_idx" ON "jobs" USING btree ("status")`);
  });
});

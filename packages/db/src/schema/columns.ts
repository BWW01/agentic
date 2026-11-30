import { sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { check, customType, timestamp } from 'drizzle-orm/pg-core';
import { SLUG_PATTERN_SOURCE } from '../constants.ts';

/** `timestamptz` column (all timestamps are stored with time zone). */
export const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/** `created_at timestamptz not null default now()` */
export const createdAt = () => timestamptz('created_at').notNull().defaultNow();

/**
 * `updated_at timestamptz not null default now()`. Drizzle also sets it on every update issued
 * through the query builder (`$onUpdate`); raw SQL updates must set it themselves.
 */
export const updatedAt = () =>
  timestamptz('updated_at')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/**
 * `bytea` column. drizzle-orm 0.45 has no built-in pg `bytea` builder, so this is the documented
 * `customType` approach; postgres.js reads and writes `bytea` as a Node `Buffer`.
 */
export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

/** Check constraint enforcing a kebab-case slug (see `SLUG_PATTERN_SOURCE`). */
export const slugCheck = (name: string, column: AnyPgColumn) =>
  // The pattern is a compile-time constant (no user input), so inlining it with sql.raw is safe;
  // DDL check constraints cannot use bind parameters.
  check(name, sql`${column} ~ ${sql.raw(`'${SLUG_PATTERN_SOURCE}'`)}`);

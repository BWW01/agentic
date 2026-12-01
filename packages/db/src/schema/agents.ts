import { integer, jsonb, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { DEFAULT_AGENT_MAX_TURNS } from '../constants.ts';
import { createdAt, slugCheck, updatedAt } from './columns.ts';

/** SPEC 4.1 Agent */
export const agents = pgTable(
  'agents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull().unique('agents_slug_unique'),
    name: text('name').notNull(),
    description: text('description').notNull(),
    systemPrompt: text('system_prompt').notNull(),
    tools: text('tools').array().notNull(),
    model: text('model'),
    maxTurns: integer('max_turns').notNull().default(DEFAULT_AGENT_MAX_TURNS),
    tags: text('tags').array().notNull(),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [slugCheck('agents_slug_kebab_case', t.slug)],
);

/**
 * SPEC 4.1 AgentVersion: a snapshot of the agent fields. A stage execution always references
 * one concrete version so that a run stays reproducible.
 */
export const agentVersions = pgTable(
  'agent_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    agentId: uuid('agent_id')
      .notNull()
      // ADR 0010: effectively only for unused agents; a used one is protected by RESTRICT on
      // workflow_stages.agent_id and stage_executions.agent_version_id.
      .references(() => agents.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    snapshot: jsonb('snapshot').notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique('agent_versions_agent_id_version_unique').on(t.agentId, t.version)],
);

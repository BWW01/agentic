import { boolean, foreignKey, index, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import {
  DEFAULT_MAX_AUTO_MERGE_LINES,
  DEFAULT_PROTECTED_PATHS,
  DEFAULT_STAGE_MAX_LOOPS,
} from '../constants.ts';
import { agents } from './agents.ts';
import { bytea, createdAt, slugCheck, updatedAt } from './columns.ts';
import { authModeEnum, mergePolicyEnum, workspaceTypeEnum } from './enums.ts';

/**
 * SPEC 4.1 Credential. `encrypted_api_key` is AES-256-GCM ciphertext (key: `MASTER_KEY`);
 * the plaintext key is never stored.
 */
export const credentials = pgTable('credentials', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  encryptedApiKey: bytea('encrypted_api_key').notNull(),
  last4: text('last4').notNull(),
  createdAt: createdAt(),
});

/** SPEC 4.1 Project */
export const projects = pgTable(
  'projects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique('projects_slug_unique'),
    description: text('description').notNull(),
    workspaceType: workspaceTypeEnum('workspace_type').notNull(),
    workspacePath: text('workspace_path').notNull(),
    defaultBranch: text('default_branch'),
    authMode: authModeEnum('auth_mode').notNull().default('subscription'),
    // Required in `api_key` mode (SPEC 4.1); enforced by the API, not by a DB constraint.
    credentialId: uuid('credential_id').references(() => credentials.id, { onDelete: 'set null' }),
    claudeMd: text('claude_md').notNull(),
    doneDefinition: text('done_definition').array().notNull(),
    mergePolicy: mergePolicyEnum('merge_policy').notNull().default('auto_merge'),
    protectedPaths: text('protected_paths')
      .array()
      .notNull()
      .default([...DEFAULT_PROTECTED_PATHS]),
    maxAutoMergeLines: integer('max_auto_merge_lines')
      .notNull()
      .default(DEFAULT_MAX_AUTO_MERGE_LINES),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [slugCheck('projects_slug_kebab_case', t.slug)],
);

/** SPEC 4.1 Workflow (one active workflow per project; 1:1 with the project in the MVP). */
export const workflows = pgTable(
  'workflows',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
  },
  (t) => [index('workflows_project_id_idx').on(t.projectId)],
);

/** SPEC 4.1 WorkflowStage */
export const workflowStages = pgTable(
  'workflow_stages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    workflowId: uuid('workflow_id')
      .notNull()
      .references(() => workflows.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    agentId: uuid('agent_id')
      .notNull()
      // ADR 0010: an agent used by a stage cannot be deleted.
      .references(() => agents.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    instructions: text('instructions').notNull(),
    requiresApproval: boolean('requires_approval').notNull().default(false),
    isReview: boolean('is_review').notNull().default(false),
    onRejectGotoStageId: uuid('on_reject_goto_stage_id'),
    maxLoops: integer('max_loops').notNull().default(DEFAULT_STAGE_MAX_LOOPS),
    runDoneChecks: boolean('run_done_checks').notNull().default(false),
  },
  (t) => [
    index('workflow_stages_workflow_id_position_idx').on(t.workflowId, t.position),
    foreignKey({
      name: 'workflow_stages_on_reject_goto_stage_id_fk',
      columns: [t.onRejectGotoStageId],
      foreignColumns: [t.id],
    }).onDelete('set null'),
  ],
);

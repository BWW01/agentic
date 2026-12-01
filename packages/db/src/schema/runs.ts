import {
  bigint,
  bigserial,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import type { IntegrationStatus } from '../constants.ts';
import { agentVersions } from './agents.ts';
import { createdAt, timestamptz, updatedAt } from './columns.ts';
import {
  approvalDecisionEnum,
  runEventTypeEnum,
  runStatusEnum,
  stageExecutionStatusEnum,
  taskStatusEnum,
  verdictEnum,
} from './enums.ts';
import { projects, workflowStages } from './projects.ts';

/**
 * SPEC 4.1 Run.integration. Field names follow the SPEC verbatim (snake_case inside the JSON).
 * Timestamps are ISO-8601 strings because the value round-trips through JSON.
 */
export interface RunIntegration {
  status: IntegrationStatus;
  merge_commit: string | null;
  title: string | null;
  body: string | null;
  blocked_reason?: string | null;
  merged_at: string | null;
  reverted_at?: string | null;
}

/** SPEC 4.1 Run.loop_count: stage id → number of review loops so far. */
export type RunLoopCount = Record<string, number>;

/** SPEC 4.1 Task */
export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    spec: text('spec').notNull(),
    status: taskStatusEnum('status').notNull().default('backlog'),
    branch: text('branch'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('tasks_project_id_idx').on(t.projectId)],
);

/** SPEC 4.1 Run: one execution of a task through the pipeline. */
export const runs = pgTable(
  'runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    status: runStatusEnum('status').notNull().default('queued'),
    currentStageId: uuid('current_stage_id').references(() => workflowStages.id, {
      onDelete: 'set null',
    }),
    loopCount: jsonb('loop_count').$type<RunLoopCount>().notNull().default({}),
    startedAt: timestamptz('started_at'),
    finishedAt: timestamptz('finished_at'),
    // numeric is returned as a string by the driver to avoid precision loss.
    totalCostUsd: numeric('total_cost_usd'),
    inputTokens: bigint('input_tokens', { mode: 'number' }).notNull().default(0),
    outputTokens: bigint('output_tokens', { mode: 'number' }).notNull().default(0),
    integration: jsonb('integration').$type<RunIntegration>(),
    createdAt: createdAt(),
  },
  (t) => [index('runs_task_id_idx').on(t.taskId)],
);

/** SPEC 4.1 StageExecution: one attempt of one stage. */
export const stageExecutions = pgTable(
  'stage_executions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    // ADR 0010: CASCADE along the project chain (project -> workflow -> stage). The API must not
    // delete a single stage that already has executions.
    stageId: uuid('stage_id')
      .notNull()
      .references(() => workflowStages.id, { onDelete: 'cascade' }),
    // ADR 0010: RESTRICT keeps the agent (and its versions) of every execution in history.
    agentVersionId: uuid('agent_version_id')
      .notNull()
      .references(() => agentVersions.id, { onDelete: 'restrict' }),
    attempt: integer('attempt').notNull(),
    status: stageExecutionStatusEnum('status').notNull(),
    verdict: verdictEnum('verdict'),
    summary: text('summary'),
    handoffPath: text('handoff_path'),
    sdkSessionId: text('sdk_session_id'),
    startedAt: timestamptz('started_at').notNull().defaultNow(),
    finishedAt: timestamptz('finished_at'),
  },
  (t) => [index('stage_executions_run_id_idx').on(t.runId)],
);

/** SPEC 4.1 RunEvent: the persisted live stream. `payload` is redacted before insert (8.1). */
export const runEvents = pgTable(
  'run_events',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    runId: uuid('run_id')
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    stageExecutionId: uuid('stage_execution_id').references(() => stageExecutions.id, {
      onDelete: 'cascade',
    }),
    ts: timestamptz('ts').notNull().defaultNow(),
    type: runEventTypeEnum('type').notNull(),
    payload: jsonb('payload').notNull(),
  },
  (t) => [index('run_events_run_id_id_idx').on(t.runId, t.id)],
);

/** SPEC 4.1 Approval: a human decision at a gate. */
export const approvals = pgTable(
  'approvals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    stageExecutionId: uuid('stage_execution_id')
      .notNull()
      .references(() => stageExecutions.id, { onDelete: 'cascade' }),
    decision: approvalDecisionEnum('decision').notNull(),
    // On reject this comment is sent back to the agent.
    comment: text('comment'),
    decidedAt: timestamptz('decided_at').notNull().defaultNow(),
  },
  (t) => [index('approvals_run_id_idx').on(t.runId)],
);

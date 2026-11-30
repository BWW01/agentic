// Domain value lists and defaults shared by the DB schema, the API (Zod) and the UI.
// This module must stay dependency-free (no drizzle import) so that the web app can import
// `@agent-studio/db/constants` without pulling in the database driver.
// Source of truth: SPEC.md 4.1 (entities), 7.7 (merge policy, protected paths), ADR 0005.

/** SPEC 4.1 Project.workspace_type */
export const WORKSPACE_TYPES = ['git', 'folder'] as const;
export type WorkspaceType = (typeof WORKSPACE_TYPES)[number];

/** SPEC 4.1 Project.auth_mode, 7.5 */
export const AUTH_MODES = ['subscription', 'api_key'] as const;
export type AuthMode = (typeof AUTH_MODES)[number];

/** SPEC 4.1 Project.merge_policy, 7.7 */
export const MERGE_POLICIES = ['manual', 'auto_merge', 'auto_merge_push'] as const;
export type MergePolicy = (typeof MERGE_POLICIES)[number];

/** SPEC 4.1 Task.status */
export const TASK_STATUSES = [
  'backlog',
  'queued',
  'running',
  'awaiting_approval',
  'changes_requested',
  'done',
  'failed',
  'cancelled',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** SPEC 4.1 Run.status, 4.2 */
export const RUN_STATUSES = [
  'queued',
  'running',
  'paused',
  'integrating',
  'succeeded',
  'failed',
  'cancelled',
] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

/** SPEC 4.1 StageExecution.status */
export const STAGE_EXECUTION_STATUSES = [
  'running',
  'succeeded',
  'failed',
  'rejected',
  'approved',
] as const;
export type StageExecutionStatus = (typeof STAGE_EXECUTION_STATUSES)[number];

/** SPEC 4.1 StageExecution.verdict (the column itself is nullable) */
export const VERDICTS = ['APPROVE', 'CHANGES_REQUESTED'] as const;
export type Verdict = (typeof VERDICTS)[number];

/** SPEC 4.1 RunEvent.type */
export const RUN_EVENT_TYPES = [
  'assistant_text',
  'tool_use',
  'tool_result',
  'system',
  'check_result',
  'status_change',
  'error',
] as const;
export type RunEventType = (typeof RUN_EVENT_TYPES)[number];

/** SPEC 4.1 Approval.decision */
export const APPROVAL_DECISIONS = ['approve', 'reject', 'cancel'] as const;
export type ApprovalDecision = (typeof APPROVAL_DECISIONS)[number];

/** SPEC 4.1 Job.status */
export const JOB_STATUSES = ['pending', 'processing', 'done', 'failed'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/**
 * SPEC 4.1 Job.type. The SPEC defines the column as `text`, so this list is not a Postgres
 * enum; the API/runner validate it.
 */
export const JOB_TYPES = ['start_run', 'resume_run', 'integrate', 'revert'] as const;
export type JobType = (typeof JOB_TYPES)[number];

/** SPEC 4.1 Run.integration.status (a field inside a jsonb column, not a Postgres enum) */
export const INTEGRATION_STATUSES = [
  'pending',
  'merged',
  'pushed',
  'conflict',
  'blocked',
  'reverted',
] as const;
export type IntegrationStatus = (typeof INTEGRATION_STATUSES)[number];

/** ADR 0005: the result of `claude auth status` stored in runner_heartbeat.claude_auth */
export const CLAUDE_AUTH_STATUSES = ['ok', 'not_logged_in', 'unsupported_method', 'error'] as const;
export type ClaudeAuthStatus = (typeof CLAUDE_AUTH_STATUSES)[number];

/** SPEC 7.7: default `protected_paths` of a project. */
export const DEFAULT_PROTECTED_PATHS = [
  '.env*',
  '**/migrations/**',
  '.github/workflows/**',
  'docker-compose*.yml',
  'Caddyfile',
] as const;

/** SPEC 4.1 Project.max_auto_merge_lines default */
export const DEFAULT_MAX_AUTO_MERGE_LINES = 1500;
/** SPEC 4.1 Agent.max_turns default */
export const DEFAULT_AGENT_MAX_TURNS = 30;
/** SPEC 4.1 WorkflowStage.max_loops default */
export const DEFAULT_STAGE_MAX_LOOPS = 3;

/** ADR 0005: the MVP has a single runner heartbeat row with this id. */
export const RUNNER_HEARTBEAT_ID = 'default';

/**
 * Kebab-case slug (SPEC 4.1 Agent.slug, Project.slug): lower-case ASCII letters and digits in
 * groups separated by single hyphens. The same source is used by the DB check constraint
 * (POSIX regex) and by JavaScript, so it must stay within the common subset of both dialects.
 */
export const SLUG_PATTERN_SOURCE = '^[a-z0-9]+(-[a-z0-9]+)*$';
export const SLUG_PATTERN = new RegExp(SLUG_PATTERN_SOURCE);

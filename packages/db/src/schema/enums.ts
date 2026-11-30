import { pgEnum } from 'drizzle-orm/pg-core';
import {
  APPROVAL_DECISIONS,
  AUTH_MODES,
  JOB_STATUSES,
  MERGE_POLICIES,
  RUN_EVENT_TYPES,
  RUN_STATUSES,
  STAGE_EXECUTION_STATUSES,
  TASK_STATUSES,
  VERDICTS,
  WORKSPACE_TYPES,
} from '../constants.ts';

// Postgres enums built from the value lists in `constants.ts` (SPEC 4.1).
export const workspaceTypeEnum = pgEnum('workspace_type', WORKSPACE_TYPES);
export const authModeEnum = pgEnum('auth_mode', AUTH_MODES);
export const mergePolicyEnum = pgEnum('merge_policy', MERGE_POLICIES);
export const taskStatusEnum = pgEnum('task_status', TASK_STATUSES);
export const runStatusEnum = pgEnum('run_status', RUN_STATUSES);
export const stageExecutionStatusEnum = pgEnum('stage_execution_status', STAGE_EXECUTION_STATUSES);
export const verdictEnum = pgEnum('verdict', VERDICTS);
export const runEventTypeEnum = pgEnum('run_event_type', RUN_EVENT_TYPES);
export const approvalDecisionEnum = pgEnum('approval_decision', APPROVAL_DECISIONS);
export const jobStatusEnum = pgEnum('job_status', JOB_STATUSES);

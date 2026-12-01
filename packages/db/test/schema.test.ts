import { describe, expect, test } from 'bun:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import type { PgTable } from 'drizzle-orm/pg-core';
import {
  APPROVAL_DECISIONS,
  AUTH_MODES,
  DEFAULT_PROTECTED_PATHS,
  JOB_STATUSES,
  MERGE_POLICIES,
  RUN_EVENT_TYPES,
  RUN_STATUSES,
  STAGE_EXECUTION_STATUSES,
  TASK_STATUSES,
  VERDICTS,
  WORKSPACE_TYPES,
} from '../src/constants.ts';
import * as schema from '../src/schema/index.ts';

const column = (table: PgTable, name: string) => {
  const col = getTableConfig(table).columns.find((c) => c.name === name);
  if (!col) throw new Error(`column ${getTableConfig(table).name}.${name} not found`);
  return col;
};

// Column lists from SPEC.md 4.1 (+ ADR 0005 / 0007), in SPEC order. `agent_versions.id` is not
// listed in the SPEC but is required because stage_executions.agent_version_id is a uuid FK.
// `created_at` on agent_versions, runs and jobs comes from ADR 0010.
const EXPECTED_COLUMNS: [PgTable, string[]][] = [
  [
    schema.agents,
    [
      'id',
      'slug',
      'name',
      'description',
      'system_prompt',
      'tools',
      'model',
      'max_turns',
      'tags',
      'version',
      'created_at',
      'updated_at',
    ],
  ],
  [schema.agentVersions, ['id', 'agent_id', 'version', 'snapshot', 'created_at']],
  [
    schema.projects,
    [
      'id',
      'name',
      'slug',
      'description',
      'workspace_type',
      'workspace_path',
      'default_branch',
      'auth_mode',
      'credential_id',
      'claude_md',
      'done_definition',
      'merge_policy',
      'protected_paths',
      'max_auto_merge_lines',
      'created_at',
      'updated_at',
    ],
  ],
  [schema.workflows, ['id', 'project_id', 'name']],
  [
    schema.workflowStages,
    [
      'id',
      'workflow_id',
      'position',
      'agent_id',
      'name',
      'instructions',
      'requires_approval',
      'is_review',
      'on_reject_goto_stage_id',
      'max_loops',
      'run_done_checks',
    ],
  ],
  [
    schema.tasks,
    ['id', 'project_id', 'title', 'spec', 'status', 'branch', 'created_at', 'updated_at'],
  ],
  [
    schema.runs,
    [
      'id',
      'task_id',
      'status',
      'current_stage_id',
      'loop_count',
      'started_at',
      'finished_at',
      'total_cost_usd',
      'input_tokens',
      'output_tokens',
      'integration',
      'created_at',
    ],
  ],
  [
    schema.stageExecutions,
    [
      'id',
      'run_id',
      'stage_id',
      'agent_version_id',
      'attempt',
      'status',
      'verdict',
      'summary',
      'handoff_path',
      'sdk_session_id',
      'started_at',
      'finished_at',
    ],
  ],
  [schema.runEvents, ['id', 'run_id', 'stage_execution_id', 'ts', 'type', 'payload']],
  [schema.approvals, ['id', 'run_id', 'stage_execution_id', 'decision', 'comment', 'decided_at']],
  [schema.credentials, ['id', 'name', 'encrypted_api_key', 'last4', 'created_at']],
  [
    schema.jobs,
    ['id', 'type', 'payload', 'status', 'locked_at', 'attempts', 'last_error', 'created_at'],
  ],
  [schema.runnerHeartbeat, ['id', 'pid', 'version', 'started_at', 'last_seen_at', 'claude_auth']],
  [schema.sessions, ['id', 'token_hash', 'created_at', 'expires_at']],
];

describe('tables and columns', () => {
  test('every SPEC 4.1 table plus runner_heartbeat and sessions exists', () => {
    expect(EXPECTED_COLUMNS.map(([t]) => getTableConfig(t).name).sort()).toEqual(
      [
        'agents',
        'agent_versions',
        'projects',
        'workflows',
        'workflow_stages',
        'tasks',
        'runs',
        'stage_executions',
        'run_events',
        'approvals',
        'credentials',
        'jobs',
        'runner_heartbeat',
        'sessions',
      ].sort(),
    );
  });

  test.each(EXPECTED_COLUMNS.map(([t, cols]) => [getTableConfig(t).name, t, cols] as const))(
    '%s has exactly the SPEC columns',
    (_name, table, cols) => {
      expect(getTableConfig(table).columns.map((c) => c.name)).toEqual(cols);
    },
  );

  test('every table has a single-column primary key named id', () => {
    for (const [table] of EXPECTED_COLUMNS) {
      expect(column(table, 'id').primary).toBe(true);
    }
  });

  test('all timestamps are timestamptz', () => {
    for (const [table] of EXPECTED_COLUMNS) {
      for (const col of getTableConfig(table).columns) {
        if (col.columnType === 'PgTimestamp') {
          expect(col.getSQLType()).toBe('timestamp with time zone');
        }
      }
    }
  });
});

describe('Postgres enums', () => {
  test.each([
    ['workspace_type', schema.workspaceTypeEnum, WORKSPACE_TYPES],
    ['auth_mode', schema.authModeEnum, AUTH_MODES],
    ['merge_policy', schema.mergePolicyEnum, MERGE_POLICIES],
    ['task_status', schema.taskStatusEnum, TASK_STATUSES],
    ['run_status', schema.runStatusEnum, RUN_STATUSES],
    ['stage_execution_status', schema.stageExecutionStatusEnum, STAGE_EXECUTION_STATUSES],
    ['verdict', schema.verdictEnum, VERDICTS],
    ['run_event_type', schema.runEventTypeEnum, RUN_EVENT_TYPES],
    ['approval_decision', schema.approvalDecisionEnum, APPROVAL_DECISIONS],
    ['job_status', schema.jobStatusEnum, JOB_STATUSES],
  ] as const)('%s uses the exported constant list', (name, pgEnum, values) => {
    expect(pgEnum.enumName).toBe(name);
    expect(pgEnum.enumValues).toEqual([...values]);
  });

  test.each([
    [schema.projects, 'workspace_type', 'workspace_type'],
    [schema.projects, 'auth_mode', 'auth_mode'],
    [schema.projects, 'merge_policy', 'merge_policy'],
    [schema.tasks, 'status', 'task_status'],
    [schema.runs, 'status', 'run_status'],
    [schema.stageExecutions, 'status', 'stage_execution_status'],
    [schema.stageExecutions, 'verdict', 'verdict'],
    [schema.runEvents, 'type', 'run_event_type'],
    [schema.approvals, 'decision', 'approval_decision'],
    [schema.jobs, 'status', 'job_status'],
  ] as const)('%#: column %s is typed with enum %s', (table, col, enumName) => {
    expect(column(table, col).getSQLType()).toBe(enumName);
  });

  test('jobs.type stays text (SPEC 4.1)', () => {
    expect(column(schema.jobs, 'type').getSQLType()).toBe('text');
  });
});

describe('SPEC defaults', () => {
  test.each([
    [schema.projects, 'auth_mode', 'subscription'],
    [schema.projects, 'merge_policy', 'auto_merge'],
    [schema.projects, 'max_auto_merge_lines', 1500],
    [schema.agents, 'max_turns', 30],
    [schema.workflowStages, 'max_loops', 3],
  ] as const)('%#: %s default is %p', (table, col, value) => {
    const c = column(table, col);
    expect(c.notNull).toBe(true);
    expect(c.default).toBe(value);
  });

  test('projects.protected_paths defaults to the SPEC 7.7 list', () => {
    const c = column(schema.projects, 'protected_paths');
    expect(c.notNull).toBe(true);
    expect(c.getSQLType()).toBe('text[]');
    expect(c.default).toEqual([...DEFAULT_PROTECTED_PATHS]);
  });
});

describe('nullability', () => {
  // Columns the SPEC marks as nullable, plus the ones that only get a value later in the
  // lifecycle (see the T2 developer handoff for the reasoning).
  const NULLABLE: [PgTable, string][] = [
    [schema.agents, 'model'],
    [schema.projects, 'default_branch'],
    [schema.projects, 'credential_id'],
    [schema.workflowStages, 'on_reject_goto_stage_id'],
    [schema.tasks, 'branch'],
    [schema.runs, 'current_stage_id'],
    [schema.runs, 'started_at'],
    [schema.runs, 'finished_at'],
    [schema.runs, 'total_cost_usd'],
    [schema.runs, 'integration'],
    [schema.stageExecutions, 'verdict'],
    [schema.stageExecutions, 'summary'],
    [schema.stageExecutions, 'handoff_path'],
    [schema.stageExecutions, 'sdk_session_id'],
    [schema.stageExecutions, 'finished_at'],
    [schema.runEvents, 'stage_execution_id'],
    [schema.approvals, 'comment'],
    [schema.jobs, 'locked_at'],
    [schema.jobs, 'last_error'],
    [schema.runnerHeartbeat, 'claude_auth'],
  ];

  test('exactly the documented columns are nullable', () => {
    const actual = EXPECTED_COLUMNS.flatMap(([table]) =>
      getTableConfig(table)
        .columns.filter((c) => !c.notNull)
        .map((c) => `${getTableConfig(table).name}.${c.name}`),
    ).sort();
    const expected = NULLABLE.map(([t, c]) => `${getTableConfig(t).name}.${c}`).sort();
    expect(actual).toEqual(expected);
  });
});

describe('constraints and indexes', () => {
  test.each([
    [schema.agents, 'slug', 'agents_slug_unique'],
    [schema.projects, 'slug', 'projects_slug_unique'],
    [schema.sessions, 'token_hash', 'sessions_token_hash_unique'],
  ] as const)('%#: %s is unique (%s)', (table, col, name) => {
    const c = column(table, col);
    expect(c.isUnique).toBe(true);
    expect(c.uniqueName).toBe(name);
  });

  test('agent_versions(agent_id, version) is unique', () => {
    const [u] = getTableConfig(schema.agentVersions).uniqueConstraints;
    expect(u?.columns.map((c) => c.name)).toEqual(['agent_id', 'version']);
  });

  test.each([
    [schema.agents, 'agents_slug_kebab_case'],
    [schema.projects, 'projects_slug_kebab_case'],
  ] as const)('%#: slug has kebab-case check %s', (table, name) => {
    expect(getTableConfig(table).checks.map((c) => c.name)).toEqual([name]);
  });

  const indexColumns = (table: PgTable) =>
    Object.fromEntries(
      getTableConfig(table).indexes.map((i) => [
        i.config.name,
        i.config.columns.map((c) => ('name' in c ? c.name : '?')),
      ]),
    );

  test('run_events(run_id, id) index for ordered replay', () => {
    expect(indexColumns(schema.runEvents)).toEqual({
      run_events_run_id_id_idx: ['run_id', 'id'],
    });
  });

  test('jobs(status) index for the queue', () => {
    expect(indexColumns(schema.jobs)).toEqual({ jobs_status_idx: ['status'] });
  });

  test('foreign keys and their ON DELETE actions (ADR 0010)', () => {
    const fks = EXPECTED_COLUMNS.flatMap(([table]) =>
      getTableConfig(table).foreignKeys.map((fk) => {
        const ref = fk.reference();
        return `${getTableConfig(table).name}.${ref.columns.map((c) => c.name).join(',')} -> ${
          getTableConfig(ref.foreignTable).name
        }.${ref.foreignColumns.map((c) => c.name).join(',')} on delete ${fk.onDelete ?? 'no action'}`;
      }),
    ).sort();
    expect(fks).toEqual(
      [
        'agent_versions.agent_id -> agents.id on delete cascade',
        'projects.credential_id -> credentials.id on delete set null',
        'workflows.project_id -> projects.id on delete cascade',
        'workflow_stages.workflow_id -> workflows.id on delete cascade',
        'workflow_stages.agent_id -> agents.id on delete restrict',
        'workflow_stages.on_reject_goto_stage_id -> workflow_stages.id on delete set null',
        'tasks.project_id -> projects.id on delete cascade',
        'runs.task_id -> tasks.id on delete cascade',
        'runs.current_stage_id -> workflow_stages.id on delete set null',
        'stage_executions.run_id -> runs.id on delete cascade',
        'stage_executions.stage_id -> workflow_stages.id on delete cascade',
        'stage_executions.agent_version_id -> agent_versions.id on delete restrict',
        'run_events.run_id -> runs.id on delete cascade',
        'run_events.stage_execution_id -> stage_executions.id on delete cascade',
        'approvals.run_id -> runs.id on delete cascade',
        'approvals.stage_execution_id -> stage_executions.id on delete cascade',
      ].sort(),
    );
  });
});

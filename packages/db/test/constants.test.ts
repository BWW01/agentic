import { describe, expect, test } from 'bun:test';
import {
  APPROVAL_DECISIONS,
  AUTH_MODES,
  CLAUDE_AUTH_STATUSES,
  DEFAULT_AGENT_MAX_TURNS,
  DEFAULT_MAX_AUTO_MERGE_LINES,
  DEFAULT_PROTECTED_PATHS,
  DEFAULT_STAGE_MAX_LOOPS,
  INTEGRATION_STATUSES,
  JOB_STATUSES,
  JOB_TYPES,
  MERGE_POLICIES,
  RUN_EVENT_TYPES,
  RUN_STATUSES,
  RUNNER_HEARTBEAT_ID,
  SLUG_PATTERN,
  STAGE_EXECUTION_STATUSES,
  TASK_STATUSES,
  VERDICTS,
  WORKSPACE_TYPES,
} from '../src/constants.ts';

// The expected lists are copied verbatim from SPEC.md (section in the test name). If the SPEC
// changes, this test must be updated together with the schema (and a new migration).
describe('enum value lists match SPEC.md', () => {
  test.each([
    ['4.1 Project.workspace_type', WORKSPACE_TYPES, ['git', 'folder']],
    ['4.1 Project.auth_mode', AUTH_MODES, ['subscription', 'api_key']],
    ['4.1 / 7.7 Project.merge_policy', MERGE_POLICIES, ['manual', 'auto_merge', 'auto_merge_push']],
    [
      '4.1 Task.status',
      TASK_STATUSES,
      [
        'backlog',
        'queued',
        'running',
        'awaiting_approval',
        'changes_requested',
        'done',
        'failed',
        'cancelled',
      ],
    ],
    [
      '4.1 Run.status',
      RUN_STATUSES,
      ['queued', 'running', 'paused', 'integrating', 'succeeded', 'failed', 'cancelled'],
    ],
    [
      '4.1 StageExecution.status',
      STAGE_EXECUTION_STATUSES,
      ['running', 'succeeded', 'failed', 'rejected', 'approved'],
    ],
    ['4.1 StageExecution.verdict', VERDICTS, ['APPROVE', 'CHANGES_REQUESTED']],
    [
      '4.1 RunEvent.type',
      RUN_EVENT_TYPES,
      [
        'assistant_text',
        'tool_use',
        'tool_result',
        'system',
        'check_result',
        'status_change',
        'error',
      ],
    ],
    ['4.1 Approval.decision', APPROVAL_DECISIONS, ['approve', 'reject', 'cancel']],
    ['4.1 Job.status', JOB_STATUSES, ['pending', 'processing', 'done', 'failed']],
    ['4.1 Job.type', JOB_TYPES, ['start_run', 'resume_run', 'integrate', 'revert']],
    [
      '4.1 Run.integration.status',
      INTEGRATION_STATUSES,
      ['pending', 'merged', 'pushed', 'conflict', 'blocked', 'reverted'],
    ],
    [
      'ADR 0005 claude auth status',
      CLAUDE_AUTH_STATUSES,
      ['ok', 'not_logged_in', 'unsupported_method', 'error'],
    ],
  ] as const)('%s', (_name, actual, expected) => {
    expect([...actual]).toEqual([...expected]);
  });
});

describe('defaults match SPEC.md', () => {
  test('7.7 default protected_paths', () => {
    expect([...DEFAULT_PROTECTED_PATHS]).toEqual([
      '.env*',
      '**/migrations/**',
      '.github/workflows/**',
      'docker-compose*.yml',
      'Caddyfile',
    ]);
  });

  test('4.1 numeric defaults', () => {
    expect(DEFAULT_MAX_AUTO_MERGE_LINES).toBe(1500);
    expect(DEFAULT_AGENT_MAX_TURNS).toBe(30);
    expect(DEFAULT_STAGE_MAX_LOOPS).toBe(3);
  });

  test('ADR 0005 single heartbeat row id', () => {
    expect(RUNNER_HEARTBEAT_ID).toBe('default');
  });
});

describe('SLUG_PATTERN (kebab-case)', () => {
  test.each(['dev', 'backend-developer', 'agent-studio', 'm0-t2', '2fa', 'a'])(
    'accepts %p',
    (slug) => {
      expect(SLUG_PATTERN.test(slug)).toBe(true);
    },
  );

  test.each([
    '',
    'Dev',
    'dev_tools',
    'dev tools',
    '-dev',
    'dev-',
    'dev--tools',
    '../etc',
    'dev/tools',
    'dev.md',
    'fejlesztő',
    'dev\n',
  ])('rejects %p', (slug) => {
    expect(SLUG_PATTERN.test(slug)).toBe(false);
  });
});

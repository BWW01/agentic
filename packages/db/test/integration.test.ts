import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { eq, sql } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { createDb } from '../src/client.ts';
import { RUNNER_HEARTBEAT_ID } from '../src/constants.ts';
import { applyMigrations } from '../src/migrate.ts';
import {
  agents,
  agentVersions,
  approvals,
  credentials,
  jobs,
  projects,
  runEvents,
  runnerHeartbeat,
  runs,
  stageExecutions,
  tasks,
  workflows,
  workflowStages,
} from '../src/schema/index.ts';
import { assertSafeTestDatabaseUrl, createTestDb, hasTestDb } from '../src/testing.ts';
import type { TestDb } from '../src/testing.ts';

// ADR 0006: runs only with TEST_DATABASE_URL (`bun run test:db`); createTestDb refuses anything
// but a separate *_test database, migrates it and empties every table.
if (!hasTestDb()) {
  console.info('[skip] packages/db integration tests: TEST_DATABASE_URL is not set');
}

describe.skipIf(!hasTestDb())('packages/db (integration)', () => {
  let testDb: TestDb;
  const db = () => testDb.db;

  beforeAll(async () => {
    testDb = await createTestDb();
  });

  beforeEach(async () => {
    await testDb.truncate();
  });

  afterAll(async () => {
    await testDb.truncate();
    await testDb.close();
  });

  test('migrations are idempotent', async () => {
    await applyMigrations(db());
    const [row] = await db().execute<{ count: number }>(
      sql`select count(*)::int as count from drizzle.__drizzle_migrations`,
    );
    expect(row?.count).toBeGreaterThanOrEqual(1);
  });

  test('createDb passes server notices to onNotice', async () => {
    const notices: string[] = [];
    const handle = createDb(assertSafeTestDatabaseUrl(), {
      max: 1,
      onNotice: (notice) => notices.push(String(notice.message)),
    });
    try {
      await handle.db.execute(sql.raw(`do $$ begin raise notice 't3-notice'; end $$`));
      expect(notices).toEqual(['t3-notice']);
    } finally {
      await handle.close();
    }
  });

  test('runner_heartbeat upsert and read back', async () => {
    const upsert = (pid: number) =>
      db()
        .insert(runnerHeartbeat)
        .values({ id: RUNNER_HEARTBEAT_ID, pid, version: 't3', startedAt: sql`now()` })
        .onConflictDoUpdate({
          target: runnerHeartbeat.id,
          set: { pid, lastSeenAt: sql`now()` },
        });
    await upsert(1);
    await upsert(2);
    const rows = await db().select().from(runnerHeartbeat);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: RUNNER_HEARTBEAT_ID, pid: 2, claudeAuth: null });
    expect(rows[0]?.lastSeenAt).toBeInstanceOf(Date);
  });

  test('created_at defaults on runs, jobs and agent_versions (ADR 0010)', async () => {
    const { run, version } = await seed();
    const [job] = await db().insert(jobs).values({ type: 'run', payload: {} }).returning();
    for (const value of [run.createdAt, version.createdAt, job?.createdAt]) {
      expect(value).toBeInstanceOf(Date);
    }
  });

  /** A project with one workflow stage, a task, a run, an execution, an event and an approval. */
  async function seed() {
    const [credential] = await db()
      .insert(credentials)
      .values({ name: 'c', encryptedApiKey: Buffer.from('fake'), last4: 'fake' })
      .returning();
    const [agent] = await db()
      .insert(agents)
      .values({
        slug: 'dev',
        name: 'Dev',
        description: '',
        systemPrompt: '',
        tools: [],
        tags: [],
      })
      .returning();
    if (!credential || !agent) throw new Error('seed failed');
    const [version] = await db()
      .insert(agentVersions)
      .values({ agentId: agent.id, version: 1, snapshot: {} })
      .returning();
    const [project] = await db()
      .insert(projects)
      .values({
        name: 'P',
        slug: 'p',
        description: '',
        workspaceType: 'folder',
        workspacePath: '/tmp/p',
        credentialId: credential.id,
        claudeMd: '',
        doneDefinition: [],
      })
      .returning();
    if (!version || !project) throw new Error('seed failed');
    const [workflow] = await db()
      .insert(workflows)
      .values({ projectId: project.id, name: 'W' })
      .returning();
    if (!workflow) throw new Error('seed failed');
    const [stage] = await db()
      .insert(workflowStages)
      .values({
        workflowId: workflow.id,
        position: 0,
        agentId: agent.id,
        name: 'S',
        instructions: '',
      })
      .returning();
    const [task] = await db()
      .insert(tasks)
      .values({ projectId: project.id, title: 'T', spec: '' })
      .returning();
    if (!stage || !task) throw new Error('seed failed');
    const [run] = await db()
      .insert(runs)
      .values({ taskId: task.id, currentStageId: stage.id })
      .returning();
    if (!run) throw new Error('seed failed');
    const [execution] = await db()
      .insert(stageExecutions)
      .values({
        runId: run.id,
        stageId: stage.id,
        agentVersionId: version.id,
        attempt: 1,
        status: 'succeeded',
      })
      .returning();
    if (!execution) throw new Error('seed failed');
    const event = { runId: run.id, stageExecutionId: execution.id, payload: {} };
    await db()
      .insert(runEvents)
      .values({ ...event, type: 'assistant_text' });
    await db()
      .insert(approvals)
      .values({ runId: run.id, stageExecutionId: execution.id, decision: 'approve' });
    return { credential, agent, version, project, stage, run };
  }

  const count = async (table: PgTable) =>
    (
      await db()
        .select({ n: sql<number>`count(*)::int` })
        .from(table)
    )[0]?.n;

  test('deleting a project cascades along the FK chain but keeps agents (ADR 0010)', async () => {
    const { project } = await seed();
    await db().delete(projects).where(eq(projects.id, project.id));
    for (const table of [workflows, workflowStages, tasks, runs, stageExecutions, runEvents]) {
      expect(await count(table)).toBe(0);
    }
    expect(await count(approvals)).toBe(0);
    expect(await count(agents)).toBe(1);
    expect(await count(agentVersions)).toBe(1);
    expect(await count(credentials)).toBe(1);
  });

  /** Drizzle wraps the driver error; RESTRICT surfaces as foreign_key_violation (23503). */
  async function expectForeignKeyViolation(query: PromiseLike<unknown>) {
    const error: unknown = await Promise.resolve(query).then(
      () => null,
      (err: unknown) => err,
    );
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).cause).toMatchObject({ code: '23503' });
  }

  test('an agent used by a stage or an execution cannot be deleted (ADR 0010)', async () => {
    const { agent, stage } = await seed();
    const deleteAgent = () => db().delete(agents).where(eq(agents.id, agent.id));
    await expectForeignKeyViolation(deleteAgent());
    // Still referenced through the execution's agent version once the stage is gone.
    await db()
      .delete(stageExecutions)
      .where(sql`true`);
    await db().delete(workflowStages).where(eq(workflowStages.id, stage.id));
    expect(await count(agents)).toBe(1);
    // Unused now: the agent and its versions are deleted together.
    await deleteAgent();
    expect(await count(agentVersions)).toBe(0);
  });

  test('an agent referenced only by a past execution cannot be deleted', async () => {
    const { agent } = await seed();
    await db()
      .update(workflowStages)
      .set({ agentId: (await otherAgent()).id });
    await expectForeignKeyViolation(db().delete(agents).where(eq(agents.id, agent.id)));
    expect(await count(agentVersions)).toBe(1);
  });

  async function otherAgent() {
    const [row] = await db()
      .insert(agents)
      .values({ slug: 'other', name: 'O', description: '', systemPrompt: '', tools: [], tags: [] })
      .returning();
    if (!row) throw new Error('seed failed');
    return row;
  }

  test('deleting a credential or a stage sets the references to null (ADR 0010)', async () => {
    const { credential, project, run } = await seed();
    await db().delete(credentials).where(eq(credentials.id, credential.id));
    const [p] = await db().select().from(projects).where(eq(projects.id, project.id));
    expect(p?.credentialId).toBeNull();

    // A stage without executions: runs.current_stage_id is cleared, the run stays.
    await db()
      .delete(stageExecutions)
      .where(sql`true`);
    await db()
      .delete(workflowStages)
      .where(sql`true`);
    const [r] = await db().select().from(runs).where(eq(runs.id, run.id));
    expect(r?.currentStageId).toBeNull();
  });

  test('truncate empties every table and restarts identities', async () => {
    await db().insert(jobs).values({ type: 'run', payload: {} });
    await testDb.truncate();
    expect(await count(jobs)).toBe(0);
    const [job] = await db().insert(jobs).values({ type: 'run', payload: {} }).returning();
    expect(job?.id).toBe(1);
  });
});

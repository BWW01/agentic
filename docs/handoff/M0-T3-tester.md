# M0-T3 – DB bootstrap – tester

Ellenőrzött commit: `8f496bb` (`feat/db-bootstrap`). Teszt vagy kód nem változott, csak ez a handoff.

## Összefoglaló
Minden T3 elfogadási feltétel teljesül, valódi PG16-on (Docker 29.9.1) is igazolva. Egy, a T3-hoz nem tartozó, ritkán előforduló flaky tesztet találtam (`apps/api/test/auth.test.ts`, lásd lent); ez nem blokkoló.

## Mit csináltam
Eldobható compose env-fájl a scratchpadben, véletlen jelszóval, külön projektnévvel (`-p qat3`); a DATABASE_URL és TEST_DATABASE_URL csak process-env-ben. Repo `.env` nem készült, nem olvastam.

Ellenőrzőlista:
- ✅ Compose: `postgres:16-alpine`, port `127.0.0.1:5432->5432/tcp` (`compose ps`), nevesített volume, `pg_isready` healthcheck, `--wait` után healthy. A jelszó nincs a compose fájlban (0 találat), a `${VAR:?}` formából jön. Az `agent_studio_test` adatbázis létrejött (`pg_database`).
- ✅ `db:migrate` kétszer: mindkétszer rc=0, "migrations are up to date"; 1 sor a `drizzle.__drizzle_migrations`-ben, 14 tábla a `public` sémában. Kimenetben jelszó nincs.
- ✅ `db:generate`: "No schema changes, nothing to migrate", a worktree tiszta maradt. A migráció a handoff szerint generált (a drift-tesztet a suite is futtatja).
- ✅ `test:db`: 1352 pass, 0 fail, 1 todo, 0 skip. JUnit-tal ellenőrizve, hogy a DB-s suite-ok tényleg lefutottak, skip nélkül: db integration 9, api HealthRepository 2, api session repository 1, runner repository 1.
- ✅ `test:db` TEST_DATABASE_URL nélkül: rc=1 ("is not set"); üres érték: rc=1; nem `_test` adatbázis: rc=1; azonos host/db különböző írásmóddal (`LOCALHOST` vs `localhost`, alapport): rc=1 "must differ". Egyik üzenet sem tartalmaz URL-t/jelszót.
- ✅ `createTestDb` visszautasítja: a dev DB-t (nem `_test`), a `TEST_DATABASE_URL == DATABASE_URL` esetet, és `DATABASE_URL` nélkül is a nem `_test` nevet. A dev DB-n nem történt truncate.
- ✅ ON DELETE (pg_constraint, mind a 16 FK egyezik az ADR 0010 táblával) és SQL próbák (tranzakcióban, visszagörgetve):
  - projekt törlése kaszkádol (workflows, stages, tasks, runs, stage_executions = 0), az agent, az agent_version és a credential megmarad;
  - használt agent törlése: foreign key violation (RESTRICT), az agent megmarad;
  - credential törlése: `projects.credential_id` NULL, a projekt megmarad.
- ✅ `.env.example`: mind a 14 változó szerepel, mind placeholder vagy üres (`CHANGE_ME`), nincs valódi titok; `ADMIN_PASSWORD_HASH`-nál `bun run hash-password` utalás.
- ✅ Compose `db` csak 127.0.0.1-re kötve.
- ✅ `bun test` DB nélkül: 1339 pass, 21 skip, 0 fail. `bun run lint` és `bun run typecheck` zöld.
- ✅ Takarítás: `compose -p qat3 down -v` lefutott, nincs maradék konténer vagy volume, az env-fájl `shred`-elve és törölve.

## Nyitott kérdések / kockázatok
1. **Flaky teszt (nem T3):** `apps/api/test/auth.test.ts:188` "a forged or modified cookie is 401" a `test:db` egyik JUnit-futásán egyszer elbukott (200 a várt 401 helyett, a 203. sor), majd 6 ismételt futásnál zöld volt. Valószínű ok: a "signature changed" eset az aláírás utolsó előtti base64 karakterét cseréli, ami a padding bitek miatt néha nem változtatja meg a dekódolt bájtokat. A T5 teszt hibája (a T5 már merge-elve van), a T3 diffet nem érinti, a T3 nem módosítja az `apps/api` kódját. Javasolt külön feladat; érdemes a tesztet a legkisebb jelentőségű bit nélküli pozícióra (pl. a 2. karakterre) cserélni.
2. A developer handoff kockázatai (jobs FK nélkül, migrációs advisory lock T9-ben, init script csak üres volume-nál) elfogadhatók, a T9-hez kötendők.
3. Védett fájlok (`migrations/**`, `docker-compose.yml`, `.env.example`): a merge emberi jóváhagyást igényel.

## Következő lépésnek
Reviewer és security-reviewer verdiktje után emberi jóváhagyás a védett fájlokra, majd integrator. A flaky T5 tesztet külön feladatként érdemes felvenni.

VERDICT: APPROVE

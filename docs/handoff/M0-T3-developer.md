# M0-T3 – DB bootstrap – developer

Branch: `feat/db-bootstrap` · Commitok: `1fbd1b4` (kód), `a34fa28` (ADR 0010), plusz ez a docs commit.
**Védett fájlokat érint** (`packages/db/migrations/**`, `docker-compose.yml`, `.env.example`), ezért a merge emberi jóváhagyást kér.

## Összefoglaló
Elkészült:
- az első migráció (`0000_init`);
- a `db:generate`, `db:migrate` és `test:db` script;
- a compose `db` szolgáltatás és a teszt-DB init script;
- a teljes `.env.example`;
- a biztonságos teszt-DB helper (`@agent-studio/db/testing`).

Előtte bekerültek a sémába az orchestrator döntései (ON DELETE, `created_at`), rögzítésük: `docs/decisions/0010-schema-delete-and-timestamps.md`.

**Docker ellenőrzés megtörtént** (Docker 29.9.1, Compose v5.6.0): `docker compose up -d --wait db` → healthy, `bun run db:migrate` (kétszer, idempotens) → `bun run test:db` → **1352 pass, 0 skip, 0 fail** → `docker compose down -v`. Mind a négy DB-s integrációs suite lefutott, JUnit-riporterrel ellenőrizve: db 9 teszt, api `HealthRepository` 2, api session repository 1, runner repository 1.

Eredmények:
- `bun test` (DB nélkül): 1339 pass / 21 skip / 0 fail;
- `bun run lint`: zöld;
- `bun run typecheck`: zöld.

## Mit csináltam
### Séma (ADR 0010)
- `onDelete` minden FK-n. A projektlánc CASCADE. `workflow_stages.agent_id` és `stage_executions.agent_version_id`: RESTRICT. `agent_versions.agent_id`: CASCADE. `projects.credential_id`, `runs.current_stage_id` és `on_reject_goto_stage_id`: SET NULL.
- `created_at` a `runs`, a `jobs` és az `agent_versions` táblán.
- A nem megadott FK-k saját döntéseit az ADR indokolja: `stage_executions.stage_id` CASCADE, `agent_version_id` RESTRICT, `on_reject_goto` SET NULL.
- `schema.test.ts`: az oszloplisták frissítve, az FK-teszt az `on delete` akciót is ellenőrzi.

### Migráció
- `packages/db/migrations/0000_init.sql` + `meta/`. Előállítás: `bunx --bun drizzle-kit generate --name init`, kézi szerkesztés nélkül.
- A `bun run db:generate` újrafuttatása: "No schema changes".
- A `migrate.test.ts` drift-tesztje ezt CI-ban is őrzi: az utolsó snapshot és a séma között a `generateMigration` üres.

### Scriptek (gyökér `package.json`)
- `db:generate`: `cd packages/db && bunx --bun --env-file ../../.env drizzle-kit generate`. Hiányzó `.env` mellett is lefut.
- `db:migrate`: `bun packages/db/src/migrate.ts`. A gyökér cwd miatt a Bun a gyökér `.env`-et tölti be. Programozott migrátor (`drizzle-orm/postgres-js/migrator`), a `migrationsFolder` az `import.meta.dir`-ből számolódik. Hibánál csak `name [code]: message` íródik ki, URL soha (teszt igazolja).
- `test:db`: `bun scripts/test-db.ts`. Ha a `TEST_DATABASE_URL` hiányzik vagy nem biztonságos, 1-es kóddal kilép, mielőtt bármi lefutna. Egyébként `bun test`-et indít, és a további argumentumokat továbbadja.

### `drizzle.config.ts`
- `dbCredentials: { url }` csak akkor, ha van `DATABASE_URL`; nincs beégetett érték.
- A `qa.test.ts` erről szóló tesztje és a `qa.test.ts:23` (a migrations mappa ne létezzen) teszt a T3-nak megfelelően átírva. Az URL-t boolean-ként hasonlítja, hogy hibánál ne íródjon ki.

### `packages/db/src/testing.ts` (export: `@agent-studio/db/testing`)
- `hasTestDb(env)`.
- `assertSafeTestDatabaseUrl(env)`. Hibát dob, ha:
  - az URL hiányzik vagy hibás;
  - az adatbázis neve nem `_test` végű;
  - a `TEST_DATABASE_URL` megegyezik a `DATABASE_URL`-lel. Ez nemcsak string-egyezést jelent, hanem ugyanazt a hostot (kisbetűsítve), portot (alapértelmezés 5432) és dekódolt adatbázisnevet is.

  A hibaüzenetek fix szövegek, URL-t nem tartalmaznak.
- `createTestDb(env)`:
  1. az ellenőrzés kapcsolat előtt fut (hamis TCP-listenerrel igazolva);
  2. utána a szerveren is ellenőrzi a `current_database()`-t;
  3. migrál;
  4. `TRUNCATE ... RESTART IDENTITY CASCADE` a séma összes tábláján.

  A `truncate()` minden hívásnál újra ellenőrzi a `current_database()`-t.
- Unit tesztek DB nélkül: `testing.test.ts`, 20 eset.

### `client.ts`
Új opcionális `onNotice` (postgres.js `onnotice`). A migrátor no-op-ot ad át, mert a `CREATE SCHEMA IF NOT EXISTS drizzle` minden futáskor NOTICE-t írt a konzolra. Integrációs teszt igazolja.

### Integrációs teszt (`packages/db/test/integration.test.ts`, `describe.skipIf`)
- migráció idempotens;
- `runner_heartbeat` upsert + visszaolvasás;
- `created_at` alapértékek;
- projekt törlése kaszkádol, de az agent, a verzió és a credential megmarad;
- használt agent törlése 23503;
- a csak múltbeli végrehajtásban hivatkozott agent sem törölhető;
- használatlan agent törlése viszi a verzióit;
- credential és stage törlésekor SET NULL;
- truncate.

### api/runner integrációs tesztek
A saját, másolt guardjuk helyett a `createTestDb()`-t használják. A guard egy helyen van, és a teszt migrált DB-t kap, akármilyen sorrendben futnak a fájlok.

### Compose (`docker-compose.yml`, csak `db`)
- `postgres:16-alpine`;
- `127.0.0.1:5432:5432`;
- nevesített volume `db-data` → `/var/lib/postgresql/data` (a PG ≤17 image dokumentált útvonala);
- init script mount;
- `pg_isready` healthcheck (`$$` escape, interval/timeout 5 s, 10 retry, 10 s start_period);
- `POSTGRES_*` a `.env`-ből `${VAR:?…}` formában. Hiányzó értéknél a compose érthető hibával megáll (kipróbálva).

`docker/postgres/init/01-test-db.sql`: `CREATE DATABASE agent_studio_test;`

### `.env.example`
Az összes "Közös technikai keretek"-beli változó szerepel, placeholderrel (`CHANGE_ME` vagy üres), kommentekkel:
- `POSTGRES_*`, `DATABASE_URL`, `TEST_DATABASE_URL`;
- `API_PORT`, `API_HOST` (a T3 jegyzet szerint);
- `ADMIN_PASSWORD_HASH`: a `bun run hash-password` kimenete, `"\$argon2id\$…"` formátum;
- `SESSION_SECRET`: `openssl rand -hex 32` vagy egy `bun -e` parancs;
- `COOKIE_SECURE`, `MASTER_KEY` (`openssl rand -base64 32`), `RUNNER_MAX_CONCURRENT`, `RUN_TIMEOUT_MINUTES`, `WORKSPACE_ROOTS`.

A fájl figyelmeztet a `$`-kifejtésre (Bun és Compose), és URL-biztos (hex) jelszót javasol.

### Méretek
- Diff a `bun.lock`, a `docs/` és a migráció nélkül: **972 +, 66 −** (23 fájl).
- Migráció külön: `0000_init.sql` 196 sor, `0000_snapshot.json` 1442 sor, `_journal.json` 13 sor.
- Új függőség nincs, a `bun.lock` nem változott.

### Az ellenőrzés módja
A Docker-futtatáshoz az env-et process-környezetben adtam át: egy véletlen jelszavas, eldobható compose env-fájl a scratchpadben (`-p agentstudio-t3`), utána `shred`. A repóban `.env` nem jött létre, és nem olvastam. A `test:db` kimenetében a jelszó 0-szor fordult elő (ellenőrizve).

## Nyitott kérdések / kockázatok
1. **Egyetlen stage törlése a végrehajtásait is törli.** A `stage_executions.stage_id` CASCADE (ADR 0010). Az M1 workflow-szerkesztő API-nak tiltania kell a már végrehajtott stage törlését.
2. **`jobs`-nak nincs FK-ja.** Projekt- vagy run-törléskor a jobok megmaradnak. A törlő API-nak és a runnernek kezelnie kell (ADR 0010); FK felvétele SPEC-módosítás lenne.
3. **Párhuzamos migráció.** A drizzle migrátor nem tart advisory lockot. Ha a T9-ben az api konténer induláskor migrál, és közben a hostról is fut a `db:migrate`, ütközhetnek. A T9-ben érdemes `pg_advisory_lock`-kal körbevenni, vagy csak egy helyről futtatni.
4. **A `test:db` a teljes suite-ot futtatja**, nemcsak a DB-s teszteket (~15 s). Ez szándékos, így a `bun test`-tel azonos a lefedettség.
5. **`.env` és a `DATABASE_URL` jelszava.** A `POSTGRES_PASSWORD`-öt kézzel kell szinkronban tartani a két URL-lel. Nem használtam `${VAR}`-kifejtést a `.env`-ben, mert a Bun és a Compose kifejtési szabályai eltérnek.
6. **Az init script csak üres volume-nál fut.** Meglévő volume esetén az `agent_studio_test`-et kézzel kell létrehozni. Ezt T9-ben a `docs/dev-setup.md`-be érdemes leírni.
7. **A `WORKSPACE_ROOTS` elválasztója** (több gyökér esetén) a SPEC-ben nincs definiálva. A `.env.example` ezt jelzi; M1-ben kell eldönteni.
8. **A `.env`-re hivatkozó parancsok.** A saját sandboxomban a `--env-file ../../.env`-et tartalmazó parancsot egyszer letiltotta az auto-mode classifier. A `bun run db:generate` végül lefutott, mert a worktree-ben nincs `.env`. Más környezetben ez emberi engedélyt kérhet.

## Következő lépésnek
- **Reviewer + security-reviewer:**
  - `packages/db/src/testing.ts` (guardok, `current_database()` ellenőrzés, truncate);
  - `scripts/test-db.ts`;
  - `migrate.ts` hibakiírása;
  - ADR 0010 és a FK-akciók;
  - `docker-compose.yml` (loopback port, `$$`);
  - `.env.example` (nincs valódi titok).
- **Ember:** a védett fájlok (migráció, compose, `.env.example`) jóváhagyása a merge előtt.
- **T9:** advisory lock a migrációhoz (3. pont), `docs/dev-setup.md` (6. pont), Compose `$`-kezelés az `ADMIN_PASSWORD_HASH`-ra.

Átnézett commit: 8f496bb38c801081c709272268eef60013f77afb

# M0-T3 – DB bootstrap – reviewer

Branch: `feat/db-bootstrap`. A branch csúcsa (`039a52985759f28e58172cebcfdbf1a95819cf67`) a fenti commithoz képest csak a `docs/handoff/M0-T3-tester.md`-t adja hozzá. A merge-bázis a jelenlegi `main` (`ee6b7c2`), a `git merge-tree` szerint ütközés nincs.

## Összefoglaló
A T3 minden elfogadási feltétele teljesül. A séma pontosan követi az ADR 0010 ON DELETE tábláját és `created_at` döntését; ezt a schema unit teszt, a migráció SQL-tesztje és a valódi PG16-on futó integrációs teszt is rögzíti. A teszt-DB helper guardjai helyesek, és a kapcsolatnyitás előtt futnak. Blokkoló problémát nem találtam. A védett fájlok (migráció, compose, `.env.example`) merge-éhez az ember előzetesen hozzájárult.

## Mit csináltam
- Átnéztem a teljes diffet (`git diff main...feat/db-bootstrap`), a generált `0000_init.sql`-t, az ADR 0010-et, a developer és a tester handoffját. Mércék: a `docs/plan/M0.md` T3 szakasza és "Nem cél" része, az ADR 0006/0008/0010, a SPEC 4.1 és 10. fejezete.
- Lefuttattam: `bun install` (változás nincs), `bun test` `TEST_DATABASE_URL`/`DATABASE_URL` nélkül (1339 pass, 21 skip, 1 todo, 0 fail), `bun run lint` (zöld), `bun run typecheck` (zöld). DB-vel nem futtattam; a valódi PG16-os futást a developer és a tester egymástól függetlenül igazolta (`test:db` 1352 pass, 0 skip).

### Elfogadási feltételek
- **Generált migráció, nincs drift:** a migráció 16 FK-ja és ON DELETE akciója egyezik az ADR 0010 táblájával. A `packages/db/test/migrate.test.ts` drift-tesztje (`generateDrizzleJson` + `generateMigration` üres) CI-ban is őrzi, hogy a `db:generate` újrafuttatása ne hozzon létre új migrációt.
- **`db:migrate`:** programozott migrátorral fut (`drizzle-orm/postgres-js/migrator`), a mappa független a cwd-től (`import.meta.dir`), a gyökér cwd miatt a gyökér `.env`-et olvassa. Hibánál csak `name [code]: message` íródik ki, ezt subprocess-teszt igazolja hiányzó, hibás és elérhetetlen URL-lel.
- **Compose:** `postgres:16-alpine`, `127.0.0.1:5432:5432`, nevesített volume, `pg_isready` healthcheck `$$`-escape-pel, `${VAR:?}` értékek beégetett jelszó nélkül, init script az `agent_studio_test`-hez.
- **`.env.example`:** a "Közös technikai keretek" mind a 14 változója szerepel placeholderrel, kommentekkel; az `ADMIN_PASSWORD_HASH`-nál a `bun run hash-password` utalás megvan.
- **`testing.ts`:** a `_test` utótag és a `DATABASE_URL`-lel való egyezés (string, illetve host/port/dekódolt név) ellenőrzése még a kapcsolat előtt fut; ezt hamis TCP-listeneres unit teszt igazolja. A `current_database()` szerveroldali ellenőrzése a `truncate` minden hívásakor megismétlődik. A hibaüzenetek fix szövegek, URL-t nem tartalmaznak.
- **Integrációs teszt:** a `runner_heartbeat` upsert és visszaolvasás működik, `describe.skipIf`-fel.
- **`bun test` és `test:db`:** a `bun test` DB nélkül zöld; a `test:db` 1-es kóddal kilép, mielőtt bármi futna (subprocess-teszt, `--no-env-file`).
- **Scope:** az `api`, `web` és `caddy` szolgáltatás és a seed nincs benne, a "Nem cél" teljesül. Az api és runner tesztek `createTestDb`-re állítása indokolt deduplikáció (a guard egy helyre került). Új függőség nincs, a `bun.lock` nem változott.

### Blokkoló problémák
Nincs.

### Nem blokkoló javaslatok
1. `packages/db/src/testing.ts:69`: a "ugyanaz az adatbázis" ellenőrzés hostnevet hasonlít, ezért a `localhost` és a `127.0.0.1` alakot különbözőnek veszi. Ez csak akkor lenne gond, ha maga a dev DB neve is `_test` végű lenne; ilyenkor is a `_test` szabály és a szerveroldali `current_database()` ellenőrzés a fő védelem. Elég dokumentálni, nem kell javítani.
2. `.env.example:24`: a `bun test` a Bun automatikus `.env`-betöltése miatt egy kitöltött `.env` mellett a DB-s teszteket is futtatja (és truncate-el a teszt-DB-n). A komment ezt jelzi („Leave it empty to skip…”); a T9-es `docs/dev-setup.md`-ben érdemes külön kiemelni.
3. `packages/db/test/integration.test.ts:239`: a `workflow_stages.on_reject_goto_stage_id` SET NULL viselkedését csak a schema unit teszt deklarációs szinten ellenőrzi; egy önhivatkozó stage törlésével valódi DB-n is lefedhető. Alacsony prioritás.
4. A tester által talált flaky `apps/api/test/auth.test.ts:188` nem a T3-hoz tartozik (T5). Külön kis feladatként javaslom.

### Ami jó
- A guardok rétegzettek: env-szintű ellenőrzés kapcsolat előtt, szerveroldali `current_database()`, és ismételt ellenőrzés minden truncate előtt.
- A drift-teszt a "nincs kézi SQL / újragenerálás üres" feltételt automatikusan őrzi.
- A titokkezelés gondos: fix hibaüzenetek, a jelszó nélküli kimenetet teszt bizonyítja, a `qa.test.ts` boolean összehasonlítást használ, és a compose-ban nincs beégetett érték.
- Az ADR 0010 a saját FK-döntéseket (`stage_id` CASCADE, `agent_version_id` RESTRICT, `on_reject_goto` SET NULL) indokolja és a következményeiket is leírja.

## Nyitott kérdések / kockázatok
A developer handoff nyitott pontjai közül egyik sem blokkolja a T3-at:
1. **A stage törlése a végrehajtásait is viszi (`stage_executions.stage_id` CASCADE):** nem blokkoló, az ADR 0010 indokolja (különben a projekt törlése a trigger-sorrendtől függően elbukhatna). Teendő az **M1 workflow-szerkesztő/stage API** feladatában: a végrehajtással rendelkező stage törlése legyen tiltott (409). Figyelem: ha a workflow mentése "töröl és újra beszúr" mintát használna, az a futási előzményt is törölné; ezt az M1 tervbe kifejezetten fel kell venni.
2. **A `jobs` táblának nincs FK-ja:** nem blokkoló, a SPEC 4.1 szerinti (a `payload` JSON). Teendő az **M1/M2 job-sor és runner** feladatában: a hiányzó run no-op legyen, a törlő API pedig kezelje a függő jobokat.
3. **Nincs migrátor-lock:** nem blokkoló, mert az M0-ban csak a hostról fut a `db:migrate`. Teendő a **T9**-ben: az ADR 0008 szerint az api konténer induláskor migrál, ezért ott kell `pg_advisory_lock` (vagy egyetlen futtatási hely).
4. **Az init script csak üres volume-nál fut:** nem blokkoló, a Postgres image dokumentált viselkedése. Teendő a **T9**-ben: a `docs/dev-setup.md` írja le a meglévő volume-nál szükséges kézi `CREATE DATABASE agent_studio_test`-et.
5. **A `POSTGRES_PASSWORD`-öt kézzel kell szinkronban tartani a két URL-lel:** nem blokkoló, a `.env.example` jelzi, és a Bun/Compose eltérő `$`-kifejtése miatt indokolt. Teendő a **T9**-ben: dokumentálni, illetve az api konténernek a compose a `POSTGRES_*`-ból is összeállíthatja a `DATABASE_URL`-t.
6. **A `WORKSPACE_ROOTS` elválasztója:** nem blokkoló, az M0-ban csak dokumentálva van. Teendő az **M1 projekt CRUD / workspace-validáció** feladatában: döntés (pl. `:` vagy `,`) és frissített `.env.example`-komment. Az utóbbi védett fájl, ezért emberi jóváhagyás kell hozzá.

## Következő lépésnek
- Security-reviewer (a T3 érinti az env-et és a truncate-elő DB helpert), majd az integrator merge-el. A védett fájlokhoz az emberi jóváhagyás már megvan.
- Az integrator ellenőrizze, hogy a `8f496bb` óta csak a tester handoffja változott.
- A fenti 1–6. pontot az M1, illetve a T9 tervébe kell felvenni, a flaky auth tesztet pedig külön feladatként.

VERDICT: APPROVE

# M0 T2 – Drizzle séma – reviewer handoff

Branch: `feat/db-schema`, ellenőrzött HEAD: `302cb55` (`git diff main...feat/db-schema`, 5 commit).

## Összefoglaló
A T2 mind a nyolc elfogadási feltétele teljesül. A séma mezőről mezőre követi a SPEC 4.1-et (a `projects.slug`-gal együtt), az alapértékek és a `protected_paths` megfelelnek a SPEC 7.7-nek, a `runner_heartbeat` az ADR 0005-nek, a `sessions` az ADR 0007-nek felel meg. A driver és a scope az ADR 0008 szerinti. A kód tiszta, nincs benne `any`, a tesztek alaposak. Blokkoló problémát nem találtam. A nyitott spec-kérdések (ON DELETE, nullability, `workflows` 1:1, `created_at` mezők) nem blokkolják a merge-et. Javaslom, hogy az ember lehetőleg a T3 (első migráció) előtt döntsön róluk, mert akkor még nem kell hozzájuk külön migráció.

## Mit csináltam
- Átnéztem a teljes diffet: `packages/db/**`, `bun.lock`, `PROGRESS.md`, `docs/plan/M0.md`, a developer és a tester handoffját.
- A diffet összevetettem a `CLAUDE.md`-vel, a `docs/plan/M0.md` T2 szakaszával és a "Közös technikai keretek" részével, a SPEC 4.1-gyel és 7.7-tel, valamint az ADR 0005–0008-cal.
- Parancsok:
  - `bun test`: 639 pass / 0 fail;
  - `bun run lint` (eslint + prettier): zöld;
  - `bun run typecheck` (gyökér + `shared` + `db`): zöld.
- `bunx --bun drizzle-kit export` (csak stdout, fájlt nem ír; utána `git status` tiszta). A generált DDL-t táblánként összevetettem a SPEC 4.1-gyel: 14 tábla, 10 enum, 16 FK, 8 index. Az enumértékek szó szerint egyeznek, a `protected_paths` tömb-literál helyesen escape-elt, a slug check constraint inline literál.
- A telepített `drizzle-orm@0.45.4`-ben valóban nincs beépített pg `bytea` builder (`pg-core/columns/` alatt csak `custom` van), ezért a `customType` indokolt. A lockfile szerint a feloldott verziók: `postgres@3.4.10`, `drizzle-kit@0.31.11`.
- Diffméret `bun.lock` és `docs/` nélkül (`git diff --stat main...feat/db-schema -- . ':!bun.lock' ':!docs/'`): 21 fájl, 1479 beszúrás, 4 törlés, összesen **1483 sor**. Ez az 1500-as limit alatt van, de csak 17 sorral. Ebből kb. 830 sor teszt. A `bun.lock` a "Emberi döntések" 1. pontja szerint nem számít bele.
- Fájlt nem módosítottam, csak ezt a handoffot írtam meg.

### Elfogadási feltételek
1. Táblák és mezők a SPEC 4.1 szerint, a defaultokkal (`subscription`, `auto_merge`, 1500, SPEC 7.7 lista, `max_turns` 30, `max_loops` 3): teljesül. Ezt a `schema.test.ts` oszlopszinten, a `ddl.test.ts` DDL-szinten rögzíti.
2. Postgres enumok pontosan a SPEC értékeivel: teljesül. A `jobs.type` a SPEC szerint `text`, az értékei a `JOB_TYPES`-ban vannak.
3. `runner_heartbeat` (ADR 0005, `id = 'default'` a `RUNNER_HEARTBEAT_ID`-ben, `last_seen_at default now()`, `claude_auth jsonb null`) és `sessions` (ADR 0007): teljesül.
4. `run_events(run_id, id)`, `jobs(status)`, `agents.slug unique`, `sessions.token_hash unique` és az FK-k: teljesül.
5. `createDb(url)`: postgres.js + `drizzle-orm/postgres-js`, van `close()`. Import-időben nem nyílik kapcsolat, ezt hamis TCP-listener és subprocess igazolja: teljesül.
6. Enum TS konstansok függőség nélküli `./constants` exporttal, és unit teszt a SPEC listáira: teljesül.
7. A `drizzle.config.ts` `out: './migrations'`-ra mutat, a mappa nem létezik: teljesül.
8. A teszt, a lint és a typecheck zöld: teljesül.

## Blokkoló problémák
Nincs.

## Nem blokkoló javaslatok
1. **`packages/db/test/qa.test.ts:23`**: a "migrations folder is NOT created by T2" teszt átmeneti állapotot rögzít, és a T3-ban (`drizzle-kit generate`) biztosan elbukik. A T3-nak ezt a tesztet törölnie vagy fordítottjára kell írnia. Ezt a T3 fejlesztőjének jelezni kell.
2. **`packages/db/test/qa.test.ts:43-44`**: a subprocess a PATH-ból hívja a `bun`-t. Robusztusabb a `process.execPath`, mert az ugyanazt a Bun binárist futtatja, amelyik a tesztet is. Apróság.
3. **Duplikáció**: a hibás URL-ek esetei részben kétszer szerepelnek (`client.test.ts` és `qa.test.ts:65` után). Nem hiba, de később érdemes egy helyre vonni őket.
4. **A konstansok függőségi iránya**: az enumlisták a `packages/db/src/constants.ts`-ben vannak, így ha a `shared` Zod-sémái használni akarják őket (T4 health-séma, M1 API), a `shared` függ majd a `db`-től. Ez most rendben van, mert a `db` nem függ a `shared`-től. Ha viszont a `db`-nek később kell valami a `shared`-ből, körkörös függőség lesz. Ilyenkor a `constants.ts`-t a `shared`-be kell költöztetni, a `db` pedig onnan importálja. A T4 tervezésekor érdemes eldönteni.
5. **`docs/plan/M0.md:68`** (a main-en már meglévő sor, nem ennek a branchnek a hibája): a "Lockfile: a `bun.lock` diffje beleszámít…" mondat ellentmond a 379. sor emberi döntésének, mert a `bun.lock` ki van zárva. A következő docs-commitban érdemes javítani.
6. **Diff-limit**: 17 sor maradt a limitig. Ha a T2-n még bármilyen kódjavítás kell, az valószínűleg túllépi. A fenti pontokat ezért a T3-ban vagy követő feladatban javaslom kezelni.

## Nyitott kérdések / kockázatok
A developer handoffjának nyitott kérdéseiről a véleményem:

| # | Kérdés | Blokkolja a merge-et? | Javaslat |
|---|---|---|---|
| 1 | FK `ON DELETE` (mindenhol `NO ACTION`) | Nem | A legóvatosabb alapállás, adat nem veszhet el. A `DELETE /projects/:id`, `/agents/:id` és `/credentials/:id` csak az M1-ben jelenik meg. Ha az ember még a T3 előtt dönt (pl. `projects → workflows/tasks → runs → …` kaszkád, `credential_id` `SET NULL` vagy tiltás), az az első migrációba kerül. Különben az M1-ben új, védett migráció kell. |
| 2 | Agent és stage törlése a futási előzmények mellett | Nem | A reprodukálhatóság miatt valószínűleg soft delete (`archived_at`) kell az `agents`-en és a `workflow_stages`-en. Ez additív, M1-es döntés. |
| 3 | Nullability (`run_events.stage_execution_id` nullable, `approvals.stage_execution_id` NOT NULL, `runs.current_stage_id` nullable) | Nem | A választások védhetők, és a SPEC-et követik. Az `approvals` lazítása (NOT NULL → nullable) később egyszerű, nem destruktív migráció. Az M3/M4 integrációs `paused` tervezésekor kell eldönteni. |
| 4 | Nincs `created_at` a `runs`, `jobs`, `agent_versions` táblán | Nem | A SPEC nem kéri. A developer helyesen nem töltötte ki önhatalmúlag. A run-lista rendezéséhez és a queue-diagnosztikához hasznos lenne. Additív oszlop (`default now()`), olcsón felvehető. Ha az ember jóváhagyja, a T3 előtt érdemes egy kis T2-követő feladatban felvenni. |
| 5 | `workflows` 1:1 a projekttel (nincs unique) | Nem | M1/M2-es döntés (unique vagy `is_active`). |
| 6 | `workflow_stages(workflow_id, position)` csak index | Nem | Egyetértek: unique-hoz deferrable constraint kellene az átrendezéshez. |
| 7 | Slug-regex, nincs maximális hossz | Nem | A regex ésszerű, és útvonal-bejárás ellen véd. A hosszlimit mehet a Zod-sémába (M1), a DB-hez nem kell nyúlni. |
| 8 | `postgres` 3.x | Nem | Egyetértek az indoklással (a drizzle 0.45 a 3.x-szel van tesztelve). |
| 9–11 | `updated_at` csak a query builderen át, `drizzle-kit/api`, TCP-socket a tesztben | Nem | Elfogadható és dokumentált. |

Kockázatok:
- A séma valódi PG16-on még nem futott, csak PGlite-on (developer) és DDL-generálással (én). A T3-ban (Docker) a `bun run test:db` futtatása kötelező (ADR 0006). **A `test:db` ebben a feladatban nem futott**, mert még nem létezik, és Docker sincs.
- Security-review ennél a feladatnál a terv szerint nem kell. Alapszinten ellenőriztem: nincs titok a kódban vagy a tesztekben. A `createDb` hibaüzenete nem idézi a bemenetet, és `cause`-t sem csatol. A `slugCheck`-ben lévő `sql.raw` fordítási idejű konstanst illeszt be, nincs benne felhasználói bemenet.

## Ami jó
- A séma pontosan a SPEC-et követi. A SPEC-en túli kiegészítések (`agent_versions.id`, `(agent_id, version)` unique, FK-indexek, slug check) indokoltak és dokumentáltak.
- A `constants.ts` függőségmentes, és ezt teszt is őrzi. A `pgEnum`-ok ugyanabból a listából épülnek, így a DB és a TS nem csúszhat el egymástól.
- Az `assertDatabaseUrl` gondos: fix hibaüzenet, nincs `cause`, a whitespace- és vezérlőkarakteres trükkök és az üres host is ki vannak zárva.
- A tesztek három szinten ellenőriznek: `getTableConfig`, generált DDL és viselkedés (hamis TCP-listener, subprocess).
- A függőségek (`postgres` 3.x, a stabil `drizzle-orm` RC helyett) indoklása forrásokra épül.

## Következő lépésnek
- Integrator: merge-elhető. Védett fájlt nem érint (`migrations/` nincs a diffben), a diff 1483 sor (`bun.lock` és `docs/` nélkül).
- Ember: lehetőleg a T3 előtt döntsön az 1. (ON DELETE) és a 4. (`created_at` mezők) kérdésről, hogy ezek az első migrációba kerülhessenek.
- T3 fejlesztő: a `qa.test.ts:23` tesztet a migrációs mappa létrehozásakor módosítani kell (lásd a nem blokkoló javaslatok 1. pontját). Valódi PG16-on a `test:db` futtatása kötelező.

VERDICT: APPROVE

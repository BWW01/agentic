# M0 T2 – Drizzle séma – developer handoff

Branch: `feat/db-schema` (a `main` `79f3a46`-ből; rajta van a `a0a8374` docs commit is)

## Összefoglaló
Elkészült a `packages/db` workspace:
- Drizzle séma a teljes SPEC 4.1-es domain modellel (12 tábla), valamint a `runner_heartbeat` (ADR 0005) és a `sessions` (ADR 0007) táblával;
- 10 Postgres enum, az értékek függőség nélküli TS konstansként is exportálva (`@agent-studio/db/constants`);
- `createDb(url)` kliens (postgres.js + `drizzle-orm/postgres-js`), `close()`-zal, import-időben nem nyit kapcsolatot;
- `drizzle.config.ts` a `./migrations` mappára mutat. A mappát nem hoztam létre, migrációt nem generáltam (az a T3).

Eredmények: `bun test` 586 pass / 0 fail (ebből 105 új a `packages/db`-ben), `bun run lint` zöld, `bun run typecheck` zöld. A diff a `bun.lock` és a `docs/` nélkül 1242 sor (ebből kb. 700 sor teszt).

## Mit csináltam

### Commitok
- `36357c0 feat(db): add Drizzle schema, client and enum constants`
- a handoffot és a `PROGRESS.md`-t egy külön `docs(handoff)` commit tartalmazza.

### Fájlok (mind új, a `bun.lock` kivételével)
- `packages/db/package.json`: exportok: `.` → `src/index.ts`, `./constants` → `src/constants.ts`; `typecheck` script a `shared` mintájára.
- `packages/db/tsconfig.json`: a `shared` mintája, plusz a `drizzle.config.ts`.
- `packages/db/drizzle.config.ts`: `dialect: 'postgresql'`, `schema: ./src/schema/index.ts`, `out: ./migrations`, `strict`, `verbose`. Szándékosan nincs `dbCredentials`, mert a `generate`-hez nem kell, és a migrációt a programozott migrátor futtatja (ADR 0008). Így a config nem olvas env-et.
- `packages/db/src/constants.ts`: enum-értéklisták (`as const`) és típusaik, `JOB_TYPES`, `INTEGRATION_STATUSES`, `CLAUDE_AUTH_STATUSES`, `DEFAULT_PROTECTED_PATHS` (SPEC 7.7), numerikus defaultok, `RUNNER_HEARTBEAT_ID = 'default'`, `SLUG_PATTERN(_SOURCE)`. **Nincs benne import**, hogy a UI a driver behúzása nélkül használhassa (teszt ellenőrzi).
- `packages/db/src/schema/`:
  - `enums.ts`: a `pgEnum`-ok a konstanslistákból;
  - `columns.ts`: `timestamptz`, `createdAt`, `updatedAt` (`$onUpdate`), `bytea` (customType), `slugCheck`;
  - `agents.ts`: `agents`, `agent_versions`;
  - `projects.ts`: `credentials`, `projects`, `workflows`, `workflow_stages`;
  - `runs.ts`: `tasks`, `runs`, `stage_executions`, `run_events`, `approvals`, valamint a `RunIntegration` és `RunLoopCount` típus;
  - `jobs.ts`: `jobs`;
  - `system.ts`: `runner_heartbeat`, `sessions` és a `ClaudeAuthState` típus;
  - `index.ts`: a drizzle-kit és a kliens ezt olvassa.
- `packages/db/src/client.ts`: `createDb(url, { max? }) → { db, close(timeoutSeconds = 5) }`. A `db` típusa `Database` (sémával, `$client: Sql`), így a `db.$client` az M3-ban a `LISTEN/NOTIFY`-hoz is elérhető.
- `packages/db/src/index.ts`: kliens, konstansok, séma.
- Tesztek (`packages/db/test/`):
  - `constants.test.ts`: az enum-tömbök **szó szerint** egyeznek a SPEC listáival, a defaultok a SPEC értékeivel, és a slug-minta pozitív/negatív esetei (`../etc`, nagybetű, `_`, dupla kötőjel, záró newline);
  - `schema.test.ts` (`getTableConfig`): táblánként a pontos oszloplista SPEC-sorrendben, a pontos nullable-lista, enum-típusok, SPEC defaultok, unique/check/index és a teljes FK-lista;
  - `ddl.test.ts`: a `drizzle-kit/api` memóriában (DB és fájl nélkül) előállítja a DDL-t, és ellenőrzi a kulcsrészleteket (14 tábla, 10 enum, a `protected_paths` tömb-literál, a check constraint, a `bytea`, az indexek);
  - `client.test.ts`: URL-validálás, az URL nem kerül a hibaüzenetbe; egy hamis TCP-listenerrel igazolja, hogy a `createDb` nem csatlakozik, csak az első lekérdezés; a `close()` kapcsolat nélkül is lefut;
  - `package-import.test.ts`: a `@agent-studio/db` és a `@agent-studio/db/constants` csomagnévvel importálható.

### Új függőségek (indoklás)
- `drizzle-orm@^0.45.4` (dependency): a SPEC 3. fejezete szerinti ORM. A legújabb **stabil** verzió. A Drizzle doksija már a `drizzle-orm@rc` (1.0 RC) telepítését mutatja, de RC-t nem vettem fel.
- `postgres@^3.4.10` (dependency): ADR 0008. **Szándékosan a 3.x ágon** (`v3-latest` dist-tag), nem a `latest` 4.2.0-n. A drizzle-orm 0.45 a 3.x-szel van fejlesztve és tesztelve (devDependency `^3.3.5`, peer `>=3`). A postgres.js 4.0 viselkedésváltozásokat hoz (szerveroldali paramétertípusok, `sql.array()` megszűnt, szigorúbb tranzakciók; README "Upgrading from v3"). A drizzle `postgres-js` drivere a kliens `options.parsers`/`serializers` belsőire támaszkodik, így a v4-gyel való kompatibilitás nincs igazolva. Frissíteni akkor érdemes, ha a Drizzle hivatalosan támogatja.
- `drizzle-kit@^0.31.11` (devDependency): a migráció-generáláshoz (T3) és a `ddl.test.ts`-hez. Hívása `bunx --bun drizzle-kit …` (Node nélkül működik: a `drizzle-kit export` is lefutott).

### API-ellenőrzés
- Az API-kat a telepített csomagok `.d.ts` fájljaiból és README-jéből ellenőriztem, nem memóriából:
  - `pgTable` harmadik paramétere tömb (az objektumos forma deprecated);
  - `pgEnum(name, values)`, `customType`, `foreignKey({ name, columns, foreignColumns })`, `$onUpdate`, `$type`, `getTableConfig`;
  - `drizzle({ client, schema })`, `Sql.end({ timeout })`;
  - postgres.js README: „Connections are created lazily once a query is created”.
- A Drizzle doksiból (get-started-postgresql) a `drizzle({ client })` minta.

### Egyszeri DDL-ellenőrzés (nincs commitolva)
A `bunx --bun drizzle-kit export` kimenetét (csak stdout, fájlt nem ír) egy ideiglenes, `/tmp`-be telepített PGlite-on lefuttattam. Ez nem projektfüggőség.
- A DDL hiba nélkül lefutott.
- A `projects` defaultjai visszaolvasva helyesek: `protected_paths` = SPEC 7.7, `subscription`, `auto_merge`, 1500.
- A `../evil` és a `My-Proj` slug elbukik a check constrainten, a duplikált slug a unique-on.
- Az `agents.max_turns` 30, a `version` 1. A `bytea` beszúrás működik.

Ez nem helyettesíti a valódi PG16-os ellenőrzést, az a T3-ban esedékes (Docker).

### Saját döntések, ahol a SPEC nem rendelkezik (felülvizsgálandó, lásd lent is)
- **Nullability-szabály:** ami a SPEC-ben „nullable” vagy „null”, az nullable. Ami csak később kap értéket az életciklusban, az is nullable:
  - `runs.current_stage_id`, `runs.started_at`, `runs.finished_at`;
  - `stage_executions.summary`, `handoff_path`, `finished_at`;
  - `run_events.stage_execution_id`;
  - `approvals.comment`;
  - `jobs.locked_at`, `jobs.last_error`;
  - `runner_heartbeat.claude_auth` (ADR 0005).

  Minden más `NOT NULL`. A pontos lista a `schema.test.ts`-ben van rögzítve.
- **Kitalált defaultok:**
  - `created_at`/`updated_at`/`ts`/`decided_at`/`last_seen_at`/`stage_executions.started_at`: `now()`;
  - bool mezők: `false`;
  - `agents.version`: 1;
  - `runs.input_tokens`/`output_tokens`: 0, `runs.loop_count`: `{}`, `jobs.attempts`: 0;
  - `tasks.status`: `backlog`, `runs.status`: `queued`, `jobs.status`: `pending`.

  A felhasználói tartalomnak nincs default értéke: `description`, `claude_md`, `instructions`, `spec`, `tools`, `tags`, `done_definition`. Ezeket az API-nak kell kitöltenie (akár üres értékkel).
- **Extra oszlop és constraintek:**
  - `agent_versions.id` (uuid PK): a SPEC nem sorolja fel, de a `stage_executions.agent_version_id` uuid FK-ja miatt kell;
  - `agent_versions(agent_id, version)` unique;
  - kebab-case check constraint az `agents.slug`-on és a `projects.slug`-on (`^[a-z0-9]+(-[a-z0-9]+)*$`). A slug fájlnévbe (`.claude/agents/<slug>.md`) és worktree-útvonalba kerül, így ez path traversal elleni védőháló is.
- **Indexek** (a kötelezőkön túl, az FK-k menti lekérdezésekhez): `workflows(project_id)`, `workflow_stages(workflow_id, position)`, `tasks(project_id)`, `runs(task_id)`, `stage_executions(run_id)`, `approvals(run_id)`.
- **FK `ON DELETE`:** mindenhol az alapértelmezett `NO ACTION`. Ez a legóvatosabb: semmi nem törlődik kaszkádban, de a törlés elbukik, ha van hivatkozó sor.
- **Típusok:**
  - `bigint`/`bigserial` `mode: 'number'` (tokenek, event/job ID: 2^53 alatt maradnak);
  - `numeric` a drivertől stringként jön (pontosság);
  - a timestampek `timestamptz`, `Date` módban;
  - `bytea` customType-pal (a drizzle-orm 0.45-ben nincs beépített pg `bytea`), postgres.js `Buffer`.
- **`runs.integration` JSON-mezőnevei** a SPEC-et szó szerint követik (`merge_commit`, `blocked_reason`, `merged_at`, `reverted_at`, snake_case), az időpontok ISO stringek.
- **`jobs.type`** a SPEC szerint `text`, nem enum. Az értéklista `JOB_TYPES` konstansként van meg.

## Nyitott kérdések / kockázatok
1. **`ON DELETE` viselkedés.** A SPEC 6. fejezetében van `DELETE /agents/:id`, `/projects/:id` és `/credentials/:id`, de nincs leírva, mi legyen a hivatkozó sorokkal. Most mindenhol `NO ACTION` van, tehát például egy projekt csak akkor törölhető, ha nincs feladata vagy workflow-ja. Kérdések:
   - Legyen-e kaszkád (`projects` → `workflows`/`tasks` → `runs` → `stage_executions`/`run_events`/`approvals`)?
   - Legyen-e soft delete?
   - Mi történjen a `credential_id`-vel (`SET NULL` vagy tiltás)?

   Ha változik, az M1-ben új migráció kell.
2. **Agent törlése és szerkesztése a futási előzmények mellett.** Az `agent_versions` és a `stage_executions` hivatkozik az agentre. Ha az agent törölhető, az előzmény (reprodukálhatóság) elveszhet. Ugyanez igaz a workflow-stage törlésére (`stage_executions.stage_id`, `runs.current_stage_id`, `on_reject_goto_stage_id`).
3. **Nullability, ahol a SPEC nem mondja ki.** A fenti szabály szerint döntöttem. Külön megnézendő:
   - `run_events.stage_execution_id` **nullable**: run-szintű `status_change`, például a sorba állításkor vagy az integrációs eredménynél (7.7/6), nem tartozik stage-hez;
   - `approvals.stage_execution_id` **NOT NULL** (SPEC szerint). Az integrációs konfliktus utáni `paused` (4.2) emberi döntése viszont nem stage-hez kötött. Ha ott is `approvals` sor keletkezik, ezt nullable-re kell lazítani;
   - `runs.current_stage_id` **nullable**: `queued` állapotban és az `integrating` alatt nincs értelmes stage.
4. **A `Run` táblának nincs `created_at` mezője** (a SPEC-ben csak `started_at`/`finished_at` van), a `jobs`-nak sincs `created_at`/`run_after` mezője, és az `agent_versions`-nek sincs `created_at` mezője. Nem vettem fel őket. A run lista rendezéséhez (5.4/5.5) hasznos lehet.
5. **Workflow 1:1 a projekttel (MVP).** Nincs unique a `workflows.project_id`-n, mert a SPEC „projektenként egy aktív” workflow-t ír (több is lehet, de nincs `is_active` mező). Döntés kell: unique, vagy `is_active` mező.
6. **`workflow_stages(workflow_id, position)`** csak sima index, nem unique. Unique constraint esetén az átrendezéshez deferrable constraint kellene.
7. **Slug-szabály:** a kebab-case regexet (`^[a-z0-9]+(-[a-z0-9]+)*$`: kisbetű, számjegy, egyszeres kötőjel, kezdődhet számmal) én értelmeztem. Maximális hossz nincs. A Zod-séma (M1) a `SLUG_PATTERN`-t használhatja, hogy a DB és az API ugyanazt ellenőrizze.
8. **`postgres` 3.x vs 4.x:** lásd fent. A v4-re való váltás külön feladat, ha a Drizzle támogatja.
9. **`updated_at`** csak a Drizzle query builderen keresztüli update-nél frissül automatikusan (`$onUpdate`). Nyers SQL-nél kézzel kell beállítani. DB-trigger nincs (az a migrációba kerülne).
10. **A `ddl.test.ts` a `drizzle-kit/api`-ra épül**, ami a drizzle-kit programozott, de kevéssé dokumentált felülete. Ha egy drizzle-kit frissítés eltöri, a teszt jelezni fogja. Ekkor a T3 generált migrációja veheti át a szerepét.
11. **A `client.test.ts`** valódi TCP-socketet nyit a `127.0.0.1` véletlen portján (DB nélkül). Sandboxolt CI-ban ez akadály lehet.

## Következő lépésnek
- Reviewer: különösen a „Saját döntések” és a „Nyitott kérdések” 1–5. pontja, valamint az, hogy a `schema.test.ts` oszloplistái tényleg a SPEC 4.1-et tükrözik-e.
- T3 (`feat/db-bootstrap`, védett, emberi jóváhagyás): `bunx --bun drizzle-kit generate` a `packages/db`-ben, majd `migrate.ts` és `testing.ts`. A `drizzle.config.ts`-hez valószínűleg nem kell hozzányúlni.
- T4/T6: a `createDb` és a `runnerHeartbeat`/`sessions` tábla már használható; a `/health` claudeAuth-sémája (T4) a `CLAUDE_AUTH_STATUSES`-ra építhet (plusz `unknown`).

## Javítás a tester után
A `docs/handoff/M0-T2-tester.md` két alacsony súlyú hibáját javítottam (`packages/db/src/client.ts`).

1. **Üres host.** A `createDb('postgres://')` és a `postgres://u:pw@/db` eddig átment, majd a postgres.js a `PG*` env-re vagy a localhostra esett vissza. Most hibát dob.
2. **Saját hibaüzenet minden elutasításnál.** Eddig a szintaktikailag hibás URL a postgres.js saját hibáját kapta. Most minden elutasítás ugyanazt a fix üzenetet adja: `Invalid database URL: expected postgres://[user[:password]@]host[:port]/database`. Az üzenet sosem tartalmazza a bemenetet. A parser hibáját szándékosan nem csatolom `cause`-ként, mert az idézheti az URL-t.

Az ellenőrzést az új, exportált `assertDatabaseUrl(url)` végzi:
- A bemenet csak string lehet, és csak a `postgres://`/`postgresql://` séma fogadható el.
- Szóköz és vezérlőkarakter nem lehet benne. A WHATWG URL parser ezeket csendben levágná vagy eltávolítaná, ezért ez az ellenőrzés fogja meg a záró `\n`-t is.
- Elutasítjuk, amit a `new URL()` nem tud feldolgozni, például a nem numerikus vagy tartományon kívüli portot, illetve a hibás IPv6-ot.
- A host nem lehet üres.
- A felhasználónévben, a jelszóban és az adatbázisnévben a `decodeURIComponent`-nek le kell futnia, mert a postgres.js is dekódolja ezeket.

Tesztek:
- A `client.test.ts` új esetei: 13 új elutasítandó URL, nem string bemenet, a `cause` hiánya és elfogadható URL-ek (`%40` a jelszóban, `?sslmode=`, IPv6, port nélküli host).
- A tester `qa.test.ts`-ében a malformed-URL tesztek mostantól a saját üzenetünket is elvárják. Két új eset került bele: `postgres://` és záró `\n`.

Eredmény: `bun test` 639 pass / 0 fail, a lint és a typecheck zöld. Slug-maximumhossz nem került be, mert az nyitott spec-kérdés.

**Ismert korlát:**
- A postgres.js többhostos URL-je (`postgres://u@h1:5432,h2:5432/db`) a WHATWG-parser miatt elutasításra kerül.
- A host nélküli, unix socketes forma (`postgres://u@/db?host=/var/run/postgresql`) sem fogadható el.

A SPEC egyiket sem kéri, a compose stack TCP-t használ.

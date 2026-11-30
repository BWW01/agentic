# M0 T4 – API váz és `/health` – developer handoff

Branch: `feat/api-health` (a `main` `7503f04`-ből). Commitok:
- `99c0d62 fix(shared): count the child msgPrefix when redacting format arguments`
- `030ac78 feat(shared): add the /health response schema`
- `95cd6ee feat(api): add the Hono api skeleton with GET /health`
- `25b1c58 test(shared): spell out the msgPrefix regression calls for pino's typed formats`

## Összefoglaló
Elkészült egy futtatható Hono api (`apps/api`) és a `GET /health`, amely a DB-t, a runner heartbeatet és a `claude` CLI állapotát mutatja (ADR 0005). A hibák a SPEC 6. szerinti formátumban mennek ki. Mellette javítottam a T1c security review 2. találatát: a `msgPrefix` most beleszámít a placeholderek számolásába.

Eredmények:
- `bun test`: 852 pass / 4 skip / 3 todo / 0 fail. A 4 skip a DB-s integrációs teszt két tesztje és a két hookja, mert nincs `TEST_DATABASE_URL`.
- `bun run lint`: zöld. `bun run typecheck` (gyökér, `db`, `shared`, `api`): zöld.
- Diff `bun.lock` és `docs/` nélkül: 24 fájl, 1403 sor (+1393 / −10). A `bun.lock` +16 sor.

## Mit csináltam

### Változott fájlok
- `apps/api/package.json`, `tsconfig.json`: új workspace (`@agent-studio/api`). Scriptek: `dev` (`bun --env-file=../../.env --watch src/index.ts`) és `typecheck`.
- `apps/api/src/app.ts`: a `createApp(deps)` factory. Injektálható: `healthRepository`, `logger`, `clock`, `healthTimeoutMs`.
- `apps/api/src/index.ts`: csak összedrótoz.
  - Env-validálás, `createDb`, Drizzle repository, `Bun.serve` (`API_PORT`, alapértelmezés 3001).
  - `development: false`, hogy soha ne jelenjen meg a Bun stack trace-es hibaoldala, és egy `error` fallback az `INTERNAL` válasszal.
  - SIGINT/SIGTERM esetén `server.stop()`, majd `close()`, majd `exit 0`.
- `apps/api/src/env.ts`: a `parseApiEnv(source)` függvény. Egy `{ variable, code, message }` listát ad vissza, a Zod hibaobjektumot nem. A `DATABASE_URL`-t a `@agent-studio/db` `assertDatabaseUrl` ellenőrzi, saját fix üzenettel.
- `apps/api/src/middleware/error.ts`:
  - `notFoundHandler` → 404 `NOT_FOUND`;
  - `createErrorHandler(logger)`: Zod-hiba → 400 `VALIDATION_ERROR` + `details` (`path`, `code`, `message`, input nélkül), minden más → 500 `INTERNAL`, logolva;
  - `normalizeThrown`: a Hono csak `Error`-t ad az `onError`-nak, így a dobott nem-`Error` érték (string, objektum) kiszökne az `app.fetch`-ből. Ez a middleware `Error`-rá alakítja, magát az értéket nem csatolja.
- `apps/api/src/health/evaluate.ts`: az `evaluateHealth(input)` tiszta függvény, a magyar üzenetek és a tárolt `claude_auth` whitelist-sémája.
- `apps/api/src/health/repository.ts`:
  - a `HealthRepository` interfész (`dbNow()`, `heartbeat()`);
  - a `createDrizzleHealthRepository(db)` implementáció: `select 1 as ok, now()`, és a heartbeat-sor query builderrel.
- `apps/api/src/routes/health.ts`: a `GET /health` handler. A két lekérdezés párhuzamosan fut, időkorláttal.
- `packages/shared/src/health.ts` (+ export az `index.ts`-ben): a `healthResponseSchema` és az állapotlisták.
- `packages/shared/package.json`: új függőség a `@agent-studio/db` (workspace), lásd lent.
- `packages/shared/src/logger.ts`: a `msgPrefix` javítása.
- Gyökér `package.json`: `"dev": "bun --filter @agent-studio/api dev"`.
- Tesztek:
  - `apps/api/test/`: `env`, `evaluate`, `errors`, `health-route`, `repository` (unit + `skipIf` integráció), `index` (folyamatszintű), `helpers.ts`;
  - `packages/shared/test/health.test.ts`, `logger.test.ts`.

### Elfogadási feltételek
- **`createApp(deps)`, `index.ts` csak drótoz:** teljesül. Az `index.test.ts` gyerekfolyamatként elindítja a valódi belépési pontot (`--no-env-file`, explicit env, a 127.0.0.1:1-re mutató, elérhetetlen DB). A teszt ellenőrzi:
  - a `/health` 503-at ad, egy ismeretlen útvonal 404-et;
  - SIGTERM után 0-s exit code;
  - hibás env esetén 1-es exit code, és a kimenetben csak a változók neve szerepel, az érték nem.
- **Env:** a `DATABASE_URL` kötelező, az `API_PORT` opcionális (1–65535, alapértelmezés 3001). A hibaüzenetek fix szövegek. A logban csak `variable` + `code` + `message` van, `reportInput` nélkül, env-objektumot nem logolunk. Tesztek: hiányzó és hibás értékek, az érték egyik esetben sem jelenik meg.
- **Hibakezelés:** a 404 `NOT_FOUND` (ismeretlen útvonal, `/health/`, `POST /health`), a 400 `VALIDATION_ERROR` + `details`, és az 500 `INTERNAL` (sync, async és nem-`Error` dobás) stack trace és hibaszöveg nélkül. Mindegyikhez van teszt.
- **`evaluateHealth`:** unit tesztek a feladatban felsorolt összes esetre:
  - friss heartbeat;
  - pontosan 15 s még `ok`, 15,001 s már `stale`;
  - nincs sor (`missing`);
  - `claude_auth` null (`unknown`);
  - `not_logged_in`, `unsupported_method` és `error` esetén az összesített `degraded`;
  - DB-hiba esetén `down` / 503.
  - Minden kimenetet a `healthResponseSchema` is validál.
  - Az aláírás egy `now` (api-óra) mezővel bővült a `time` mezőhöz, mert a függvény tiszta. A runner korát a DB `now()`-jából számolja (ADR 0005).
- **`GET /health` `app.request()`-tel, fake repository-val:** séma szerinti válasz. Tesztek:
  - a tárolt e-mail, `configDirectory` és útvonal nem jelenik meg a válaszban;
  - a `process.env` egyetlen (≥12 karakteres) értéke sem jelenik meg;
  - a DB hibaszövege csak a logba kerül, a válaszba nem;
  - egy nem válaszoló DB az időkorlát után 503-at kap.
- **Drizzle `HealthRepository`:** a unit teszt elérhetetlen DB-vel fut: mindkét metódus elutasít, és a valódi repository-val a `/health` 503-at ad. Az integrációs teszt `describe.skipIf(!process.env.TEST_DATABASE_URL)`-lel kimarad, és jól látható `[skip]` üzenetet ír ki.
- **`claudeAuth.message`:** státuszfüggő, fix magyar szöveg. `not_logged_in` esetén pontosan: ``Futtasd a `claude` parancsot a runner gépén, és jelentkezz be``.
- **`bun run dev`:** a gyökérből a `bun --filter @agent-studio/api dev` fut. A cwd így `apps/api`, ezért az api `dev` scriptje `--env-file=../../.env`-vel tölti be a gyökér `.env`-et. Egy külön scratch-könyvtárban ellenőriztem, hogy a `--env-file` a cwd-hez relatív útvonalat tölti be, és kikapcsolja a cwd-beli `.env` automatikus betöltését. A repóban nincs gyökér `.env`, ezért a `bun run dev` itt a várt `invalid environment: DATABASE_URL` sorral áll meg. Ezt kipróbáltam.

### A Hono API ellenőrzése
- Dokumentáció: https://hono.dev/docs/getting-started/bun, https://hono.dev/docs/api/hono, https://hono.dev/docs/api/exception.
- A telepített `hono@4.13.23` típusai és forrása (`hono-base.d.ts`, `types.d.ts`, `hono-base.js`, `compose.js`):
  - `onError(handler: ErrorHandler)`, `notFound(handler)`, `request(input, init?)`;
  - a nem-`Error` dobást a `#handleError` továbbdobja, ezért kell a `normalizeThrown`;
  - a HEAD kérést a Hono a GET handlerrel szolgálja ki, ezt teszt fedi.
- A Bun alatti kiszolgálás: a dokumentáció az `export default { port, fetch: app.fetch }` formát mutatja. Én explicit `Bun.serve({ port, fetch: app.fetch })`-et használok (a `bun-types` `serve.d.ts` alapján: `development`, `error`, `stop()`), hogy a leállítás és a DB-zárás kézben legyen.

### Logolási szabályok (`PROGRESS.md`, T1c security)
- Az URL az `url` mezőbe kerül (`c.req.url`), nem `msg`-be és nem `path`-ba. Teszt ellenőrzi, hogy a `?token=` értéke redaktálódik.
- Fejlécet nem logolunk.
- Env-hibánál csak a változó neve, a Zod `code` és a `message` kerül a logba.
- Access log nincs. Logolunk viszont: kezeletlen hiba (`error`), a `/health` DB-hibája (`warn`), indulás és leállás (`info`), hibás env (`fatal`).

### `msgPrefix` javítás (T1c security, 2. találat)
- `redactLogArgs(args, msgPrefix?)`: a placeholder-számolás a `prefix + msg` szövegen fut. A hook `this.msgPrefix`-et ad át. A pino a child prefixeket összefűzi, a getter az összefűzött értéket adja.
- Nem string üzenetnél továbbra is a fail-closed ág fut (minden objektum redaktált).
- Regressziós tesztek: `[%j] ` + `call %s`, `repo-100%o `, `[%s] ` + `call %j`, egymásba ágyazott child prefixek, valamint a `redactLogArgs` közvetlen esetei. A hook javítását ideiglenesen visszaállítva 3 logger-teszt elbukik. Ezt ellenőriztem.

### Új függőségek
- `hono@^4.13.23` (`apps/api`): a SPEC 3. fejezetében rögzített backend-keretrendszer.
- `zod@^4.6.7` és `drizzle-orm@^0.45.4` (`apps/api`): a lockfile-ban már meglévő verziók, új csomag nem került be. A Bun izolált linkere miatt minden workspace-nek deklarálnia kell, amit közvetlenül importál (`z`, `sql`, `eq`).
- `@agent-studio/db` (workspace) a `shared` függőségeként: a `healthResponseSchema` a `CLAUDE_AUTH_STATUSES`-t a `@agent-studio/db/constants`-ból veszi (a T2 reviewer 4. pontja a T4-re hagyta ezt a döntést). Ma nincs körkörös függőség, mert a `db` nem függ a `shared`-től. Ha valaha függene, a `constants.ts`-t át kell költöztetni a `shared`-be.

## Javítás a review után
A `docs/handoff/M0-T4-security.md` és a `M0-T4-reviewer.md` / `M0-T4-tester.md` alapján (commit `fix(api): bind to API_HOST ...`):
- **Security 1. (közepes):** új, opcionális `API_HOST` env (Zod: host név vagy IP, alapértelmezés `127.0.0.1`), a `Bun.serve` `hostname`-jeként átadva (`index.ts`). Teszt: az alapértelmezés és a `0.0.0.0` az `env.test.ts`-ben, valamint egy érvénytelen érték (az értéke nem jelenik meg). Az `index.test.ts` a `127.0.0.1`-en éri el a szervert.
- **Security 7. (alacsony):** a `health-route.test.ts` env-szivárgás-tesztje csak a változók *nevét* hasonlítja össze, így egy hibás futás sem írja ki a valódi `.env`-értéket.
- **Reviewer/tester (kozmetikai):** a `DATABASE_URL` fix env-üzenete `expected a postgres:// connection URL` lett. A korábbi URL-szerű mintát a tartalomalapú redakció `[REDACTED]`-re csonkította. Erre a szövegre teszt nem hivatkozott.
- Diff `bun.lock` és `docs/` nélkül: 1486 sor (+1479 / −7), a limit 1500.
- **T3/T9 teendő:**
  - az `API_HOST` kerüljön a `.env.example`-be (alapértelmezés `127.0.0.1`, kommenttel);
  - a T9 compose-ban az `api` konténer `API_HOST=0.0.0.0`-t kapjon, mert a konténeren belül a Caddynek el kell érnie, de a port **ne legyen publikálva** a hostra (védett fájl, emberi jóváhagyás).

## Nyitott kérdések / kockázatok
1. **Backtick a `not_logged_in` üzenetben.** A SPEC 7.5 és a terv forrásszövegében a `claude` backtickek között áll, és a „pontosan” szó miatt a backtickeket is meghagytam a stringben. Ha a markdown-renderelés utáni szöveg a cél (backtick nélkül), az egy sor módosítás. A T8 (UI) vagy jelenítse meg kódként, vagy döntsünk most.
2. **A runner által tárolt `message`-et az api nem adja tovább.** Státuszonként fix magyar szöveget ad, mert a tárolt üzenet tartalmazhat útvonalat (pl. ENOENT). Emiatt az `error` altípusai (nincs bináris, timeout, érvénytelen JSON) nem különböznek a `/health`-ben. Ha kell, a T6 tároljon egy whitelistelt `errorKind` mezőt (szerződésbővítés).
3. **Stale runner mellett a `claudeAuth` az utolsó tárolt állapotot mutatja** (a `checkedAt`-tel együtt), nem `unknown`-t. Az összesített állapot így is `degraded`. Kérem megerősíteni.
4. **Hibás alakú tárolt `claude_auth`** (ismeretlen státusz, szabad szöveg az `authMethod`-ban, nem ISO `checkedAt`) → `unknown`, a tartalom visszaadása nélkül. A `checkedAt`-et ISO datetime-nak várom, a `loginExpiresAt`-et legfeljebb 64 karakteres stringnek. A T6-nak ehhez kell igazodnia.
5. **DB időkorlát a `/health`-en: 3 s** (`DEFAULT_HEALTH_TIMEOUT_MS`, injektálható). Enélkül egy nem válaszoló DB-nél a kérés a postgres.js 30 s-os connect timeoutjáig lógna. A T9 Docker healthcheck timeoutja ennél legyen nagyobb.
6. **A Hono `HTTPException` jelenleg 500 `INTERNAL`** (teszt rögzíti), mert a T4-ben egyetlen útvonal sem dob ilyet, a 4xx kódok leképezése pedig spec-rés. A T5-nek el kell döntenie: a Hono `csrf` middleware 403 `HTTPException`-t dob, a 401 és a 429 kódokat pedig a T5 terve rögzíti.
7. **Az API hibaüzenetei magyarok** (`Belső szerverhiba`, `A kért útvonal nem található`, `Érvénytelen bemenet`). A SPEC nem rögzíti az API-üzenetek nyelvét. A Zod `details[].message` angol (Zod alapértelmezés).
8. **Üres `API_PORT=`** hibának számít, nem kap alapértelmezést. Ha a T3 `.env.example`-je üresen hagyná, ez megállítja az api-t.
9. **A `/health` DB-hibája minden kérésnél `warn` logot ír.** Egy DB-kiesés alatt a Docker healthcheck és a UI 10 s-os pollingja miatt ez zajos lehet. Ritkítás vagy állapotváltás-alapú logolás később.
10. **Az integrációs teszt nem futott** (nincs Docker/teszt-DB). Migrált teszt-DB-t feltételez, és a T3 `testing.ts` védelmét helyben ismétli (`_test` végződés, ≠ `DATABASE_URL`). A T3 merge után cserélendő a `createTestDb()`-re. A Drizzle `timestamptz` → `Date` leképezését így csak az integrációs teszt igazolná.
11. **`bun --watch`:** hibás env esetén a watcher nem lép ki (Bun-viselkedés), a következő fájlmentéskor újraindul.
12. **`eslint-disable-next-line preserve-caught-error`** a `normalizeThrown`-ban, indoklással. A dobott nem-`Error` értéket szándékosan nem csatoljuk `cause`-ként, mert bármi lehet (pl. titok), és a pino a `cause` láncot is kiírná.
13. **Diffméret:** 1403 sor a 1500-ból. Ha a tester QA-tesztekkel bővíti a branchet, a limit szűkös lesz.

## Következő lépésnek
- Reviewer:
  - a `normalizeThrown` és az `onError` együttműködése (`compose.js`);
  - a `withTimeout` (`routes/health.ts`);
  - a tárolt `claude_auth` whitelist-sémája (`evaluate.ts`);
  - a `shared` → `db` függőségi irány.
- Security-reviewer (REST felület):
  - a `/health` hitelesítés nélküli, csak fix szövegeket, ISO időket és whitelistelt mezőket ad vissza;
  - az env-hiba útvonala (`env.ts`, `index.ts`);
  - az `INTERNAL` válasz tartalma;
  - a `Bun.serve` `development: false`;
  - a `msgPrefix` javítás.
- T5: a `HTTPException` 4xx leképezése (6. pont). Az auth middleware a `/health`-et engedje át (ADR 0007).
- T6: a `claude_auth` mezők formátuma a 4. pont szerint, a `checkedAt` ISO stringként.
- T7: a gyökér `dev` script bővítése a webbel (pl. második `--filter`).
- T3 után: a `repository.test.ts` integrációs része a `createTestDb()`-vel, és a `bun run test:db` futtatása.

# M0 T4 – API váz és `/health` – reviewer handoff

Branch: `feat/api-health`, 6 commit a `main` fölött (`99c0d62` … `ce4e837`). Diff `bun.lock` és `docs/` nélkül: 1477 sor (+1470 / −7), a limit 1500, a tartalék 23 sor.

## Összefoglaló
A T4 elfogadási feltételei teljesülnek. A `/health` a ADR 0005 szerződését követi: a runner korát a DB órájából számolja, a tárolt `claude_auth`-ot whitelist-sémán engedi át, és csak fix szövegeket ad vissza. A hibakezelés a SPEC 6. formátumát adja, a `msgPrefix` javítás pedig helyes és tesztelt. Blokkoló hibát nem találtam. A nyitott kérdések egyike sem igényel változtatást a merge előtt, mindegyik egy későbbi feladathoz rendelhető (lásd lent).

## Mit csináltam
- Átnéztem a teljes diffet (`git diff main...feat/api-health`) a következőkkel összevetve: `CLAUDE.md`, a `docs/plan/M0.md` T4 szakasza és a "Közös technikai keretek", a SPEC 6. és 7.5, az ADR 0005–0007, valamint a `PROGRESS.md` T4 logolási szabályai.
- Saját futtatás a `feat/api-health` branchen:
  - `bun test`: 856 pass / 4 skip / 3 todo / 0 fail. A 4 skip a Drizzle-integrációs teszt, `TEST_DATABASE_URL` nincs.
  - `bun run lint`: zöld.
  - `bun run typecheck` (gyökér, `db`, `shared`, `api`): zöld.
- Diffméret: `git diff --numstat main...feat/api-health -- . ':!bun.lock' ':!docs'` → 1477.
- Kódszinten ellenőriztem:
  - a Hono `compose` és a `normalizeThrown` + `onError` együttműködését: `Error` esetén a belső dispatch kezeli, nem-`Error` esetén a middleware alakítja át, és egyszer logol;
  - a `withTimeout`-ot: a timer mindig törlődik, és a késő elutasítás nem lesz kezeletlen, mert a `Promise.race` kezelőt csatol rá;
  - a postgres.js `float8` → `number` leképezését a `dbNow()`-ban;
  - a tárolt `claude_auth` strip-sémáját;
  - a `msgPrefix` számolását a pino formázásával összevetve.
  - Tesztlefedettség: az elfogadási feltételek minden pontjához van teszt.

### Elfogadási feltételek
- `createApp(deps)` factory, az `index.ts` csak drótoz (`API_PORT`, alapértelmezés 3001): teljesül. Folyamatszintű teszt is van rá (`index.test.ts`).
- Env Zod-séma (`DATABASE_URL` kötelező, `API_PORT` opcionális), leállás az értékek kiírása nélkül: teljesül (`env.ts`, `index.ts:40-47`).
- Hibakezelés (500 `INTERNAL` stack nélkül, 404 `NOT_FOUND`, Zod → 400 `VALIDATION_ERROR` + `details`), mindhez teszt: teljesül.
- `evaluateHealth` tiszta függvény, a felsorolt unit tesztekkel: teljesül. A plusz `now` mezőről lásd lent.
- `GET /health` `app.request()`-tel és fake repository-val tesztelve, e-mail, útvonal és env-érték nélkül: teljesül.
- Drizzle `HealthRepository` (`select 1`, heartbeat, DB `now()`), `skipIf` integrációs teszttel: teljesül. Az integrációs teszt nem futott (ADR 0006, lásd kockázatok).
- `claudeAuth.message` státuszfüggő magyar szöveg, `not_logged_in` esetén pontosan a SPEC 7.5 szövege: teljesül.
- `bun run dev` a gyökér `.env`-vel (`--env-file=../../.env`, a cwd az `apps/api`): teljesül.
- Nem cél (auth, heartbeat-írás, WebSocket): a diff nem nyúl hozzájuk. Scope rendben, a `msgPrefix` javítást a `PROGRESS.md` kifejezetten ide ütemezte.
- Logolási szabályok (`PROGRESS.md`): az URL az `url` mezőben van, fejléc nincs, env-hibánál csak név + `code` + `message` kerül a logba, `reportInput` nélkül: teljesül.
- `PROGRESS.md` frissítve.

### Blokkoló problémák
Nincs.

### A handoffokban felvetett nyitott kérdések: blokkol-e, és hová kerüljön
1. **`shared` → `db` függőség** (`packages/shared/package.json`, `packages/shared/src/health.ts:2`): **nem blokkoló, elfogadom.** A `shared` csak a `@agent-studio/db/constants` alútvonalat importálja. Ez a modul a T2 óta szándékosan függőségmentes, és a `packages/db/test/package-import.test.ts` őrzi. Körkörös függőség ma nincs. Teendő csak akkor van, ha a `db`-nek valaha kellene valami a `shared`-ből: akkor a `constants.ts` átköltözik a `shared`-be (a T2 reviewer 4. pontja szerint). Ide tartozik egy kapcsolódó, de már meglévő kérdés is (nem a T4 hozta be): a `@agent-studio/shared` egyetlen `.` exportja a pino-s loggert is behúzza. A T7/T8-nak a webből a health-sémát érdemes egy alútvonalról (`@agent-studio/shared/health`) importálnia. Ezt a **T7/T8** döntse el.
2. **A plusz `now` bemenet az `evaluateHealth`-ben** (`apps/api/src/health/evaluate.ts:20-29`): **nem blokkoló, elfogadom.** A tiszta függvénynek a válasz `time` mezőjéhez kell egy óra, és DB-hiba esetén nincs `dbNow`, amiből dolgozhatna. A runner kora továbbra is a DB `now()`-jából jön (ADR 0005). Ez a terv aláírásának pontosítása, a SPEC-től nem tér el, ADR nem kell.
3. **3 s-os DB-időkorlát** (`apps/api/src/app.ts:7`, injektálható): **nem blokkoló.** Nélküle egy nem válaszoló DB mellett a kérés a postgres.js 30 s-os connect timeoutjáig lógna. Teendő a **T9**-ben: a Docker healthcheck `timeout` értéke legyen nagyobb 3 s-nál.
4. **`HTTPException` → 500** (`apps/api/src/middleware/error.ts:49-60`): **nem blokkoló a T4-ben**, mert egyetlen útvonal sem dob ilyet. A **T5**-ben viszont kötelező kezelni, mert a Hono `csrf` middleware 403-as `HTTPException`-t dob, és ez 500 `INTERNAL`-ként jelenne meg. A T5-ben az `errors.test.ts` `HTTPException` tesztjét az új leképezésre kell átírni.
5. **Hibás JSON törzs → 500** (`health-edge.test.ts`, utolsó teszt): **nem blokkoló a T4-ben**, mert nincs törzset olvasó útvonal. A **T5**-ben (`POST /auth/login`) kötelező: a `c.req.json()` `SyntaxError`-ja 400 legyen (`VALIDATION_ERROR` vagy egy új kód, pl. `INVALID_JSON`), és a parser szövege ne kerüljön a válaszba. A 4. és 5. pontot az orchestrator vegye fel a `PROGRESS.md` T5-re vonatkozó blokkolói közé (vagy a `docs/plan/M0.md` T5 elfogadási feltételei közé), hogy ne csak a handoffokban szerepeljen.

A developer további nyitott kérdései:
- **Backtick a `not_logged_in` szövegben:** a SPEC szövegét betű szerint követi. A megjelenítést (kódként renderelés vagy backtick nélkül) a **T8** döntse el.
- **Stale runner mellett az utolsó tárolt `claudeAuth`:** elfogadható, mert a `checkedAt` mutatja az adat korát, az összesített állapot pedig úgyis `degraded`.
- **A tárolt `claude_auth` formátuma:** a `checkedAt` ISO datetime, a `loginExpiresAt` legfeljebb 64 karakter. Ez kötelező bemenet a **T6**-nak.

### Nem blokkoló javaslatok
Mindegyik belefér a 23 soros tartalékba, de egyik sem feltétele a merge-nek. Ha a developer nem nyúl hozzájuk, a T5 branchen pótolhatók.
1. `apps/api/src/env.ts:19`: a fix üzenet (`postgres://[user[:password]@]host…`) a logban `[user[:[REDACTED]@]host` alakban jelenik meg, mert ráillik a tartalomalapú URL-redakció. Titok nem szivárog, de az üzenet félrevezető. Javaslat: `'expected a postgres:// connection URL'`. Ez 1 soros csere (2 diff-sor).
2. `apps/api/test/health-edge.test.ts:17`: `Record<string, any>` eslint-disable-lel. A `CLAUDE.md` engedi a kommentezett `any`-t, de itt nincs rá szükség: a `healthResponseSchema.parse(await res.json())`, ahogy a `health-route.test.ts` is csinálja, típusos és még a szerződést is ellenőrzi. Kb. 2 sor.
3. `packages/shared/src/health.ts:38`: a válaszsémában a `checkedAt` csak `z.string().nullable()`, holott az api mindig ISO datetime-ot ad (`evaluate.ts` ezt ki is kényszeríti). Az `isoDateTime.nullable()` szigorúbb szerződést adna a T8 UI-nak. 1 sor.
4. `apps/api/src/index.ts:27-36`: ha a `server.stop()` vagy a `close()` elutasít, a `void shutdown(...)` miatt kezeletlen rejection lesz, és a kilépési kód nem 0 lesz. Egy `try/finally` a `process.exit`-tel kb. 4 sor. Ráér a T5-ig vagy a T9-ig.
5. `apps/api/src/routes/health.ts:39`: DB-kiesés alatt minden `/health` kérés `warn` logot ír, ami a healthcheck és a UI pollingja mellett zajos lesz. Ráér: állapotváltás-alapú logolás a T9-ben vagy később.
6. Üres `API_PORT=` esetén az api hibával leáll (a developer 8. pontja). A **T3** `.env.example`-je ezért vagy hagyja ki a változót, vagy adjon neki értéket (`API_PORT=3001`).

### Ami jó
- Tiszta rétegezés: `evaluateHealth` (tiszta) → `HealthRepository` (interfész + Drizzle) → handler → `createApp(deps)`. Óra és időkorlát injektálható (ADR 0006).
- Biztonságos alapértelmezések:
  - a tárolt `message` nem megy tovább, helyette fix szövegek szerepelnek;
  - az `authMethod` szigorú regexet kap;
  - a `development: false` miatt nincs Bun hibaoldal;
  - a `normalizeThrown` a dobott értéket nem csatolja `cause`-ként;
  - az env-hibánál nincs `input`.
- Erős tesztek: 15 000 / 15 001 ms határ, órakülönbség, jövőbeli heartbeat, részleges DB-hiba, folyamatszintű indítás és leállítás, és env-érték-szivárgás a válaszban.
- A `msgPrefix` javítás minimális, és pontosan a pino viselkedését követi (a prefix a formázás előtt fűződik a `msg` elé), egymásba ágyazott prefixekre is tesztelve.

## Nyitott kérdések / kockázatok
- **A Drizzle-integrációs teszt nem futott** (nincs Docker, nincs `TEST_DATABASE_URL`). A valódi SQL-t (`extract(epoch from now())`, `float8`) és a `timestamptz` → `Date` leképezést ez igazolná. A T3 után kötelező: `bun run test:db`, és a `repository.test.ts` helyi guardjának cseréje a `createTestDb()`-re (ADR 0006).
- **Diff-tartalék: 23 sor.** Ha a developer a fenti javaslatokból többet is beépít, figyeljen a limitre. Az 1–3. együtt kb. 5 sor.
- A security-reviewer döntése még hiányzik (REST felület, a tervben `igen`).

## Következő lépésnek
- Security-reviewer: a `/health` és a hibaválaszok felülete, az env-hiba útvonala és a `msgPrefix` javítás.
- Orchestrator: a 4. (`HTTPException` 4xx) és az 5. (hibás JSON → 400) pont felvétele a T5 kötelező tételei közé a `PROGRESS.md`-ben.
- T3 után `bun run test:db`, a T6-ban a `claude_auth` formátum, a T8-ban a backtick-megjelenítés, a T9-ben a healthcheck timeoutja.

VERDICT: APPROVE

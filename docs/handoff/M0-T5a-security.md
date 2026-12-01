# M0 T5a – API hibakezelés és redakció keményítése – security handoff

Átnézett commit: 56317c3bef524d87b5b65af1f1015477e11f8f90 (`feat/api-hardening`)

## Összefoglaló
Nincs kritikus és nincs magas súlyosságú találat. A branch lezárja a következő pontokat:
- a T4 security 2. pontját: hibás JSON, `HTTPException`-leképezés, törzslimit;
- a T4 security 3. pontját: csak a kérés-validáció ad 400-at;
- a T4 security 8. pontját: process-szintű fatal kezelők;
- a T1c security 1. és 3. pontját, a terv elfogadási listája szerint.

A T1c listáiból két elem maradt nyitva: az `accessToken2fa` és a `SMTPPASS`/`DBPASS`/`PGPASS`. Mindkettőt a developer is jelezte, a T5a terve nem követelte meg őket.

Három alacsony és öt info szintű találatom van. Egyiket sem kell ezen a branchen javítani: az 1. és a 2. a T5-be való, a 3. legkésőbb az M3 elé, a többi a T5 vagy a T9 szabálya.

Futtatások: `bun test` 1051 pass / 4 skip / 1 todo / 0 fail, `bun run lint` zöld, `bun run typecheck` zöld. Új függőség nincs (`hono/body-limit` és `hono/http-exception` a meglévő `hono@4.13.23` része). Védett fájl nem változott.

## Mit csináltam
- Elolvastam a teljes diffet: `apps/api/src/{app,fatal,index}.ts`, `middleware/error.ts`, `packages/shared/src/redact.ts` és a tesztek. Elolvastam a developer és a tester handoffját, a `M0-T4-security.md`, a `M0-T1c-security.md` és a `docs/plan/M0.md` T5a szakaszát.
- Átnéztem a Hono `bodyLimit` forrását (`node_modules/.bun/hono@4.13.23/.../body-limit/index.js`):
  - deklarált `Content-Length` esetén olvasás nélkül dönt;
  - `Transfer-Encoding` mellett, vagy ha nincs hossz, streamelve olvas, a limit fölött megáll, és legfeljebb `maxSize` bájtot pufferel.
- Próbák valódi `Bun.serve`-vel (Bun 1.4.5), nyers socketen, repón kívüli szkriptekkel (`/home/richrd/.claude/jobs/c407262a/tmp/`):
  - **`Content-Length` trükkök:** `abc`, `-5`, `1e9`, duplikált CL, CL+TE együtt. Mindet a Bun utasítja el 400-zal, még a Hono előtt. A `parseInt`-alapú ellenőrzés tehát nem kerülhető meg; request smuggling nincs.
  - **Chunked törzs a limit fölött:** 413 `PAYLOAD_TOO_LARGE` a SPEC 6. formátumban.
  - **Gzip-bomba:** 20 KiB tömörítve, 20 MiB kibontva, `Content-Encoding: gzip`. Sem a Bun, sem a Hono nem bontja ki, az eredmény 400 „nem érvényes JSON”. Tömörítéssel a limit nem kerülhető meg.
  - **Megszakított feltöltés** (chunked és rövid CL): a process életben marad, a `/health` utána 200. Viszont minden ilyen kérés egy `error` logsort ír (1. találat).
  - **Hibás JSON:** `parseJsonBody`-n át 400. Közvetlen `c.req.json()`-nal 500, a logban csak `err: { type: 'SyntaxError' }`, a kamu jelszó nem jelenik meg.
  - **Egyéb törzsek:** hibás `formData` esetén 500, a log csak a Bun saját üzenetét tartalmazza („missing final boundary”), a törzset nem. 500 000 mélységű tömb és `__proto__` törzs esetén 400, összeomlás nélkül.
  - **Hibás JSON `Error` `cause`-ába csomagolva:** a parser szövege a kamu jelszóval együtt a logba kerül (2. találat).
- **Redakció:**
  - kb. 130 kulcsnév besorolása, köztük a T1c 1. és 3. pontjának összes példája;
  - URL-kulcsok dekorációval: `DATABASE_URL_OLD`, `databaseUrlBackup`, `DATABASE_URL_V2`, `DB_DSN_OLD`, `redisUrlPrev`. Mindegyik URL-redakciót kap, a userinfo-jelszó `[REDACTED]` (próbával);
  - időmérés 100k, 400k és 1,6M karakteres adverzális kulcsokkal (`v1`, `_old`, `value`, `Pass`, számjegyek, pontok, `_999…` ismétlések). 4× hossz mellett 3–4× idő, a leglassabb 1,6M karakteren 300 ms. Lineáris, ReDoS nincs. A `WORD_BOUNDARY_SENSITIVE` végre horgonyzott, fix hosszú alternációja pozíciónként konstans költségű.
- **Tesztadatok:** csak nyilvánvalóan hamis értékek vannak bennük (`fake-pw-t5a`, `fake-pw-qa`, `sk-ant-fakeT5aKey`, `sk-ant-fakeQaKey`, `${FAKE_PW}`). Valódinak látszó vagy nagy entrópiájú titok nincs.

### A lezárni kívánt pontok állapota
- **T4 security 2. – zárva.**
  - A hibás JSON 400, a parser szövege sem a válaszban, sem a logban nincs. Még `cause`-ként sem marad meg.
  - Az `HTTPException` 4xx státusza alapján fix kódot és fix magyar üzenetet kap. Az `err.message` és az `err.res` nem kerül a válaszba, log nem készül.
  - A törzslimit 1 MiB, globális.
- **T4 security 3. – zárva.** Csak a `RequestValidationError` ad 400-at. A belső `ZodError` 500, `details` nélkül.
- **T4 security 8. – zárva.**
  - `uncaughtException` és `unhandledRejection` esetén redaktált pino `fatal` sor íródik, utána egyszer `exit(1)`, a stderr üres.
  - Nem-`Error` ok esetén csak a típus kerül a logba.
  - A kezelők a logger után azonnal települnek, így az `API_HOST=999.1.1.1` hibát is ezek kezelik.
- **T1c security 1. – zárva** a felsorolt nevekre. Kivétel az `accessToken2fa`, ez nyitott (3. találat).
- **T1c security 3. – zárva:** `pw`, `dbPw`, `adminPw`, `creds`, `dbCreds`, `csrf`, `_csrf`, `as_csrf`, `sid`, `connect.sid`, `otp`, `totp`, `pin`. A `smtppass`/`dbpass`/`pgpass` nyitott (3. találat).

### Kérdésekre adott válaszok
- **Kerülhet-e a parser szövege vagy a törzs a logba nem tesztelt úton?**
  - A közvetlen `c.req.json()` védett.
  - A `c.req.text()` és a `formData` hibaszövege nem idézi a törzset (próba).
  - Igen, ha a `SyntaxError` csomagolva (`cause`), vagy kezeletlen elutasításként a fatal kezelőhöz jut (2. találat).
- **Megkerülhető-e a törzslimit?**
  - Chunked törzzsel, `Content-Length` nélkül, tömörítéssel, hamis vagy duplikált CL-lel, CL+TE-vel nem.
  - A `maxRequestBodySize` a Bun alapértéke, 128 MiB. Nem kerülőút, mert a Hono-limit minden kérésre fut, de mélységi védelemnek érdemes beállítani (4. találat).
  - Az 1 MiB a mostani és a tervezett JSON végpontokra bőven elég. A `/agents/import` multipart útvonalnak majd útvonalszintű limit kell (developer 2. kérdés).
- **Szivárogtat-e valamit az `HTTPException`-leképezés?**
  - Nem: fix kódot és szöveget ad vissza, a fejléceket nem viszi át.
  - A `Retry-After` elvesztése funkcionális kérdés, nem biztonsági (6. találat). Az 5xx `HTTPException` üzenete az error logba kerül. Ezt a fejlesztő írja, nem a kliens, ezért rendben van.
- **Fatal kezelők:**
  - A log redaktált: a pino-logger redakciója a `err.message`-re és a stackre is fut (`sk-ant-`, URL-jelszó; teszt és próba).
  - Kérésből most nem lehet kezeletlen elutasítást kiváltani. A `/health` `Promise.race`/`Promise.all` minden ágat kezel, a megszakított feltöltés a Hono-láncban marad. A jövőbeli lebegő promise-ok viszont távoli DoS-t jelentenének (7. találat).
- **Redakció:**
  - Lineáris.
  - Valószerű rések maradtak (3. találat).
  - A túlredaktálás operatívan fontos mezőt nem rejt el: `runId`, `taskId`, `sessionId`, `keyId`, `commitHash`, `commitHashValue`, `input_tokens_old` és `tokenCount` látható marad (8. találat).
  - A `DATABASE_URL_OLD` URL-redakciót kap.

### Találatok

1. **Alacsony – megszakított feltöltéssel bárki teleírhatja az error logot** – `apps/api/src/middleware/error.ts:125-126`, `apps/api/src/app.ts:29`
   - A `bodyLimit` streamelt olvasása vagy a `c.req.json()` megszakadt kapcsolatnál `DOMException AbortError`-t dob. Ez 500-ként, `error` szinten logolódik, a teljes `DOMException` konstanslistával együtt (kb. 1 KB soronként).
   - Forgatókönyv: egy hitelesítés nélküli kliens, mert a limit az auth előtt fut, félbehagyott POST-okkal tetszőleges számú `error` sort ír. Ez a T4 security szándéka („kliens ne tölthesse a hibalogot”) ellen megy, és elfedheti a valódi hibákat. Amplifikáció nincs: egy kérés egy sort ír.
   - Javítás: az error handlerben az `err.name === 'AbortError'` (vagy `DOMException` 20-as kóddal) eset ne `error` szinten logolódjon, legfeljebb `debug`-on, a típuson kívül semmi. A válasz amúgy sem jut el a klienshez. Teszt egy megszakított streammel.
   - **Halasztható a T5-be** (a login útvonallal együtt), legkésőbb a T9 elé.

2. **Alacsony – a `SyntaxError`-védelem csak a legfelső szintű hibát nézi** – `apps/api/src/middleware/error.ts:125`, `apps/api/src/fatal.ts:24`
   - Próbával: `try { await c.req.json() } catch (e) { throw new Error('bad body', { cause: e }) }` esetén a log `message` és `stack` mezője `JSON Parse error: Unexpected identifier "FAKEpw123"`, mert a pino a cause-láncot is szerializálja.
   - Ugyanez a helyzet, ha egy body-parse elutasítás kezeletlen marad. A `createFatalHandler` az `Error`-t teljes egészében logolja.
   - Forgatókönyv: egy T5+ útvonal saját hibába csomagolja a parse-hibát. A hibás JSON-ként beküldött jelszó vagy token minta nélküli része ekkor a logba kerül, mert a tartalomalapú redakció csak ismert mintákat (`sk-ant-`, URL) fog meg.
   - Javítás:
     - egy `containsSyntaxError(err)` segédfüggvény bejárja a `cause`-láncot (korlátos mélységig), és találat esetén csak a típusok kerülnek a logba;
     - ugyanezt kell alkalmazni a fatal kezelőben is;
     - a T5 reviewer szabálya: törzset csak `parseJsonBody` olvashat (opcionálisan lint-szabállyal: `no-restricted-syntax` a `c.req.json` és a `c.req.text` hívásra a `middleware/error.ts`-en kívül).
   - **Halasztható a T5-be.** Most nincs törzset olvasó éles útvonal.

3. **Alacsony – maradék redakciós rések** – `packages/shared/src/redact.ts:39-48` (utótagok), `:81-117` (`KEY_DECORATIONS`), `:128-129` (`BOUNDARY_WORDS`)
   - Próbával nem redaktált:
     - többes számú dekorációk: `authHeaders`, `auth_headers`, `keyValues` (a tester is jelezte);
     - verzió-szavak: `MASTER_KEY_ROTATED`, `MASTER_KEY_LEGACY`;
     - a T1c-ből nyitva maradt elemek: `accessToken2fa`, `SMTPPASS`/`DBPASS`/`PGPASS`;
     - kódok: `passcode`, `otpCode`, `pinCode`, `mfaCode`, `recoveryCode`;
     - munkamenet-nevek: `session_id`, `sessId`.
   - Forgatókönyv: egy T5/M3 auth middleware `log.debug({ authHeaders: c.req.header() })` hívása, vagy a `MASTER_KEY` rotációjánál egy `MASTER_KEY_LEGACY` mező a nyers értéket logolja. Ha a T5 a nyers session tokent `session_id` néven logolná, az munkamenet-átvételt tenne lehetővé.
   - Javítás:
     - a `headers`, `values`, `legacy`, `rotated` (esetleg `fallback`) kerüljön a `KEY_DECORATIONS` közé;
     - a `code` csak `otp`/`pin`/`mfa`/`pass`/`recovery` előtag után legyen dekoráció;
     - kerüljön be pontos egyezéssel a `smtppass`, `dbpass`, `pgpass` (T1c 3. javaslata);
     - a `2fa` dekoráció legyen.
   - **Halasztható, legkésőbb az M3 (`MASTER_KEY` rotáció) elé.** A T5-höz elég a szabály: a nyers session token és a CSRF token semmilyen néven ne kerüljön logba, a session azonosítót csak hash-elve tároljuk és logoljuk.

4. **Info – a Bun `maxRequestBodySize` alapértéke (128 MiB) maradt** – `apps/api/src/index.ts:16-26`
   - A Hono-limit minden kérésre érvényes, kerülőutat nem találtam. Mélységi védelemként és a Hono előtti pufferelés ellen viszont érdemes a `Bun.serve({ maxRequestBodySize })`-t a legnagyobb útvonal-limit fölé állítani (pl. 2 MiB, vagy az import limitje).
   - **T9.**

5. **Info – a `parseJsonBody` nem követeli meg a `Content-Type: application/json`-t**
   - Próbával: `text/plain` törzzsel is 200. Ez CSRF-szempontból „simple request”: egy idegen oldal preflight nélkül POST-olhat. A T5 CSRF-védelme (Origin/token) ezt fedje le, vagy a helper utasítsa el a nem JSON content-type-ot 415-tel (a developer 3. kérdése).
   - **T5.**

6. **Info – a 4xx `HTTPException` fejlécei (`Retry-After`, `WWW-Authenticate`) elvesznek** – `apps/api/src/middleware/error.ts:119-121`
   - Biztonsági kockázat nincs, sőt így nem szivároghat semmi az `err.res`-ből. A T5 rate limitje a `Retry-After`-t maga állítsa be. A legegyszerűbb, ha a leképezés kizárólag a `Retry-After`-t engedélyezi.
   - **T5.**

7. **Info – kezeletlen elutasítás = a process kilép**
   - Fail-closed és helyes. Ha viszont egy jövőbeli útvonalban lebegő promise marad (`void someAsync()`, `.then` `catch` nélkül), egyetlen kérés leállítja az api-t, ami a T9 `restart`-ig távoli DoS.
   - Javítás: a `@typescript-eslint/no-floating-promises` és a `no-misused-promises` bekapcsolása (most nincs az `eslint.config.js`-ben), illetve a T5+ review ellenőrzőlistáján. A T4 reviewer 4. pontja (`void shutdown(...)`) ide tartozik.
   - **T5 vagy T9.**

8. **Info – túlredaktálás**
   - Redaktálódik: `idempotencyKey`, `cacheKey`, `sortKey`, `primaryKey`, `monkey`/`hockey` (meglévő `key` utótag-szabály), `AccountSid`, `sessionData`, `passData`, `keyText`.
   - Ezek egyike sem operatívan fontos mező az M0–M2 tervében, és ez a biztonságos hibairány. Javítás nem szükséges. Ha a runnernél `idempotencyKey` kell a logba, kapjon kivételt.

### Ellenőrzőlista 1–8
- **1. Titkok:** a redakció a fentiek szerint működik, tesztekkel fedve. A fatal és az error log redaktált. A válaszok fix szöveget tartalmaznak, kliens- vagy hibaszöveget nem. Tesztben, fixture-ben és commitban nincs valódi titok (ellenőriztem). A titkosított tárolás nem része a diffnek.
- **2. Hitelesítési mód elkülönítése:** a diff nem érinti (ellenőriztem).
- **3. Fájlrendszer:** a diff nem érinti (ellenőriztem).
- **4. Parancsfuttatás:** a diff nem érinti (ellenőriztem).
- **5. Agent jogosultságok:** a diff nem érinti (ellenőriztem).
- **6. API/WS/CSRF:** session és CSRF a T5 feladata. A hibaleképezés felkészült rá (403/401/429). A content-type kérdés az 5. találatban van.
- **7. Bemenetek:** a `parseJsonBody` Zod-dal validál, a `details` nem tartalmaz bemeneti értéket. SQL nincs a diffben.
- **8. Függőségek:** új függőség nincs.

## Nyitott kérdések / kockázatok
- Az 1. és a 2. találatot a T5-ben kell javítani, mert ott jelenik meg az első törzset olvasó, hitelesítés előtti útvonal (`POST /auth/login`).
- A 3. találat a `MASTER_KEY` rotációjának elnevezésével ütközik. Az M3 tervében ez legyen előfeltétel.
- A hibakód-lista és a törzslimit értéke SPEC-rés (developer 1. és 2. kérdés), az architect döntse el. Biztonsági szempontból az 1 MiB és a fix kód/szöveg leképezés megfelelő.

## Következő lépésnek
- Integrator: biztonsági szempontból merge-elhető. Védett fájl nem változott, új függőség nincs.
- T5 fejlesztő és reviewer:
  - a login törzsét csak `parseJsonBody`-val olvassátok (2.);
  - az `AbortError` ne logolódjon `error` szinten (1.);
  - CSRF / content-type (5.);
  - rate limitnél a `Retry-After` (6.);
  - nyers session vagy CSRF token semmilyen néven ne kerüljön logba (3.);
  - a `no-floating-promises` bekapcsolása (7.).
- Architect: a 3. találat kerüljön az M3 előtti redakciós tételek közé, a 4. a T9-be.

VERDICT: APPROVE

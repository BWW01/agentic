# M0 T5a – API hibakezelés és redakció keményítése – developer handoff

Branch: `feat/api-hardening` (a `main` `20d43e0`-ból), commitok: `ac66b0b` (shared, redakció), `e6ad697` (api), valamint a docs commit.
Diff `bun.lock` és `docs/` nélkül: 816 sor (+761 / −55). Ebből kb. 500 sor teszt. A cél 700 alatt volt, a limit 1500.

## Összefoglaló
A T5a minden elfogadási feltétele teljesül:
- **Hibás JSON:** a hibás JSON törzs 400 `VALIDATION_ERROR`. A parser üzenete sem a válaszba, sem a logba nem kerül.
- **`HTTPException`:** a 4xx státuszú kivétel a saját státuszát kapja a SPEC 6. formátumban, és nem logolódik.
- **Törzsméret:** 1 MiB-os `bodyLimit` van érvényben, túllépéskor 413 `PAYLOAD_TOO_LARGE`.
- **400 csak kérés-validációnál:** csak a kérés-validáció ad 400-at, a belső `ZodError` 500 `INTERNAL`.
- **Process-szintű kezelők:** az `uncaughtException`/`unhandledRejection` redaktált pino-logot ír és 1-es kóddal lép ki. Ez fedi a hibás `API_HOST` (`999.1.1.1`) induláskori hibáját is, a stderr üres marad.
- **Redakció:** a T1c security 1. és 3. pontjának kulcsnevei redaktálódnak. A túlredaktálás tesztekkel rögzítve, a `*tokens`/`commitHash` kivételek működnek.

A futtatások eredménye:
- `bun test`: 990 pass / 4 skip / 1 todo / 0 fail;
- `bun run lint`: zöld;
- `bun run typecheck`: zöld.

Új függőség nincs: a `hono/body-limit` és a `hono/http-exception` a meglévő `hono@4.13.23` része. Védett fájl nem változott.

## Mit csináltam

### API (`apps/api`)
- `src/middleware/error.ts`:
  - **`RequestValidationError` és `parseJsonBody(c, schema)`:** a route-oknak a törzset ezzel kell olvasniuk, nem a `c.req.json()`-nal.
    - `SyntaxError` esetén fix üzenetű `RequestValidationError` keletkezik (`INVALID_JSON_MESSAGE`). Az eredeti hiba még `cause`-ként sem marad meg.
    - Sémahiba esetén `details` is van, a `validationDetails` szerint (bemeneti érték nélkül).
    - Más olvasási hiba (nem `SyntaxError`) változatlanul továbbmegy, és 500 lesz belőle.
  - **`createErrorHandler`:**
    - `RequestValidationError` → 400.
    - `HTTPException` 400–499 → a saját státusza, a `clientErrorFor(status)` kódjával és fix magyar üzenettel: 400 `VALIDATION_ERROR`, 401 `UNAUTHENTICATED`, 403 `FORBIDDEN`, 404 `NOT_FOUND`, 413 `PAYLOAD_TOO_LARGE`, 429 `RATE_LIMITED`, minden más 4xx `BAD_REQUEST`. Az `err.message` és az `err.res` nincs használva, log nem készül.
    - Minden más (belső `ZodError`, 5xx `HTTPException`, egyéb hiba) → 500 `INTERNAL`, `error` loggal.
    - Védelem arra az esetre, ha egy route mégis `c.req.json()`-t használ: a `SyntaxError`-ból csak a típus kerül a logba (`err: { type: 'SyntaxError' }`), az üzenet és a stack nem.
  - A `zod` import csak típus lett, mert a `$ZodError` ág megszűnt.
- `src/app.ts`: `bodyLimit({ maxSize })` a `normalizeThrown` után, minden útvonalra. Az `AppDeps.maxBodyBytes` injektálható, az alapértelmezés `DEFAULT_MAX_BODY_BYTES` = 1 MiB.
  - A Hono forrását (`hono/dist/middleware/body-limit/index.js`) megnéztem. Ha van `Content-Length`, azonnal 413-at ad, olvasás nélkül. Chunked vagy hossz nélküli törzsnél streamelve olvas, és a limit fölött megáll. A túllépés alapból `HTTPException(413)`, amit az error handler képez le.
  - Törzs nélküli kérés (GET) érintetlenül átmegy.
- `src/fatal.ts` (új, a tesztelhetőség miatt nem az `index.ts`-ben van): `installFatalHandlers(log, proc = process)` és `createFatalHandler`.
  - `Error` esetén `log.fatal({ err, event }, 'fatal error')`.
  - Nem-`Error` ok esetén csak `reasonType` kerül a logba, az érték nem (ugyanaz az elv, mint a `normalizeThrown`-nál).
  - Utána `exit(1)`, `finally`-ben, egyszer.
- `src/index.ts`: az `installFatalHandlers(log)` közvetlenül a logger létrehozása után fut, az env-parse és a `Bun.serve` előtt.
- A Bun viselkedését próbával ellenőriztem (repón kívüli szkript, Bun 1.4.5), mert a Bun Node-kompatibilitási oldala nem írja le ezeket az eseményeket:
  - a felső szintű `throw`, az időzítőből dobott hiba és a `Bun.serve({ hostname: '999.1.1.1' })` mind `uncaughtException`-t vált ki;
  - a `Promise.reject` `unhandledRejection`-t;
  - ha van listener, a Bun semmit nem ír a stderr-re.
  - A pino alapértelmezett (async) stdout-célja a `process.exit`-kor kiürül (`on-exit-leak-free`). A meglévő SIGTERM-teszt és az új folyamatszintű tesztek is ezt igazolják.

### Redakció (`packages/shared/src/redact.ts`)
- **Ismételt dekoráció-levágás:** a `stripKeyDecorations` most index-alapú ciklussal, ismételten vágja le a kulcs végéről a következőket:
  - a záró írásjeleket és számjegyeket;
  - a `v<számjegyek>` verziót (`_V2`, `V12`);
  - a `KEY_DECORATIONS` szavait, kis- és nagybetűtől függetlenül:
    - a régi kódolási minősítőket, plusz `b64url` és `base64url`;
    - semleges szavakat: `value`, `header`, `material`, `data`, `input`, `text`, `plain`, `str`, `string`, `old`, `new`, `prev`, `previous`, `current`, `next`, `primary`, `secondary`, `backup`, `confirm`, `confirmation`, `repeat`.
  - Egy szót csak akkor vág le, ha marad előtte valami.
  - A levágás most a NFKC-tisztított, de nem kisbetűsített kulcson fut. Így a szóhatár-szabály (`basicAuthHeader` → `basicAuth`) a levágott alakon is működik.
- **Új utótagok:** `pw`, `creds`, `csrf`, `xsrf`, `totp` (`dbPw`, `dbCreds`, `as_csrf`).
- **Szóhatáros szavak:** a `pass`/`auth` mellé bekerült a `sid`, a `pin` és az `otp` (`connect.sid`, `sessionSid`, `userPin`, `PIN`, `sms_otp`). Ragasztott alakban nem illeszkednek: `spin`, `SPIN`, `inside`, `laptop`.
- **`isUrlKey`:** ugyanazt a levágást használja, ezért a `DATABASE_URL_OLD` és a `database_url_v2` is URL-redakciót kap. Ez a T1c 4. találatának egy kis részét mellékhatásként lezárja.
- **Linearitás:** minden iteráció legalább egy karaktert levág, és szavanként O(szóhossz) összehasonlítást végez, így a költség O(kulcshossz × szólista). Mérés 400k karakteres adverzális kulcsokkal: 5–30 ms, 1,6M karakterrel 64 ms. A tesztek 1500 ms-os kerettel rögzítik.

### Tesztek
- `apps/api/test/hardening.test.ts` (új, csak tesztben felcsatolt útvonalakkal a `createApp` után):
  - hibás JSON 5 alakban (kamu tokennel), a válaszra és a logra is ellenőrizve;
  - sémahiba és érvényes törzs;
  - belső `ZodError` → 500, `details` nélkül;
  - `HTTPException` táblázat (400, 401, 403, 404, 409, 413, 429), az `err.message` és az `err.res` szivárgása nélkül, log nélkül;
  - 5xx → 500 loggal;
  - `bodyLimit`:
    - a limitnél pontosan átmegy;
    - deklarált `Content-Length` fölötte → 413;
    - stream `Content-Length` nélkül → 413;
    - a JSON-helperen és a PUT/PATCH/DELETE kéréseken is érvényes;
    - a GET nem érintett.
- `apps/api/test/fatal.test.ts` (új):
  - fake process-szel: mindkét esemény, redaktált `err` (URL-jelszó, `sk-ant-`), nem-`Error` ok (string, objektum, `null`, `undefined`), egyszeri kilépés;
  - valódi Bun-folyamattal (`test/fixtures/fatal-probe.ts`): `reject`, `reject-string` és `throw` esetén exit 1, üres stderr, redaktált JSON a stdout-on.
- `apps/api/test/index.test.ts`: `API_HOST=999.1.1.1` → exit 1, üres stderr, `fatal` sor `event: 'uncaughtException'`-nel.
- Frissített T4-tesztek:
  - `errors.test.ts`: a `HTTPException` teszt mostantól 403 `FORBIDDEN`-t vár log nélkül, a validációs teszt pedig `parseJsonBody`-t használ;
  - `health-edge.test.ts`: a közvetlen `c.req.json()` → 500, a token nincs a logban.
- `packages/shared/test/redact-t5a.test.ts` (új):
  - a terv teljes névlistája és a T1c security 1./3. további példái;
  - rögzített túlredaktálás: `hash_value`, `hashHeader`, `sessionData`, `sessionNew`, `tokenString`, `keyText`, `key_input`, `AccountSid`;
  - látható marad: `sessionId`, `keyId`, `tokenCount`, `tokenUsage`, `spin`, `pinned`, `sidebar`, `otpEnabled`, `threshold`, `context`, `metadata`, `version`, `dev2` és társaik;
  - a `*tokens`/`commitHash` értékszabályok dekorációval együtt;
  - URL-kulcs dekorációval;
  - valódi pino-sor;
  - linearitás.
- Meglévő redakciós tesztek, szándékos viselkedésváltozás miatt:
  - `hash_value`: a "nem érzékeny" listákról a rögzített túlredaktálásba került (`redact.test.ts`, `logger-edge.test.ts`);
  - `csrf`: lekerült a `redact-t1c-qa.test.ts` "látható" listájáról;
  - a két `test.todo` (`tokenValue`/`keyValue`/`pwdConfirm`/`passConfirm`/`token_v2`, illetve `keyBase64url`) valódi teszt lett. A harmadik (`sk%2Dant`, `SK-ANT-`) todo maradt, mert nem a T5a hatóköre.

### Amit a reviewer külön nézzen meg
- **A semleges szavak listája** (`KEY_DECORATIONS`). A T1c security a pontos listát a reviewerre bízta. A `data`/`input`/`text`/`string` bővebb túlredaktálást okoz (`sessionData`, `tokenString`). Ezt fail-closed iránynak tartom, de döntés kérdése.
- **A `hash_value` most redaktálódik.** Korábban tesztben rögzítetten látható volt.
- **A `HTTPException` 400 → `VALIDATION_ERROR` leképezés.** Így a Hono `validator('json')` „Malformed JSON” kivétele is egységes kódot kap. Az egyéb 4xx → `BAD_REQUEST` fallback saját döntés (lásd kérdések).
- **A `bodyLimit` globális**, és az útvonalválasztás előtt fut: egy nem létező útvonalra küldött túl nagy törzs is 413-at kap, nem 404-et.

## Nyitott kérdések / kockázatok
1. **Hibakódok (SPEC-rés).** A SPEC 6. csak a formátumot rögzíti. A `FORBIDDEN` és a `RATE_LIMITED` a tervből jön. A `PAYLOAD_TOO_LARGE`, a `BAD_REQUEST` fallback, a 401 → `UNAUTHENTICATED` (a T5 `/auth/me` kódja) és a 400 → `VALIDATION_ERROR` saját választás. Az architect rögzítse a hibakód-listát (SPEC 6. vagy a terv).
2. **A törzsméret-limit értéke (SPEC-rés).** 1 MiB, globálisan. A későbbi `POST /agents/import` (multipart) vagy `/agents/export` nagyobb limitet kérhet. Egy globális `bodyLimit` után egy route-szintű nem tudja *növelni* a limitet, ezért akkor útvonal-specifikus beállítás kell. A `Bun.serve` `maxRequestBodySize` (alapból 128 MiB) nincs beállítva, a Hono-limit védi az alkalmazást.
3. **A törzset `parseJsonBody`-val kell olvasni.** Ha egy route mégis `c.req.json()`-t használ, a hibás JSON 500 lesz (a parser szövege akkor sem kerül se a válaszba, se a logba). A T5 reviewer ellenőrizze, hogy a login ezt a helpert használja. A `Content-Type: application/json` kikényszerítése (CSRF-szempontból hasznos) nem része a T5a-nak, a T5 CSRF-tervéhez tartozik.
4. **A 4xx-ek nem logolódnak.** A CSRF-elutasítás és a rate limit nem jelenik meg az error logban, ahogy a T4 security kérte. Ha a T5-nek auditlog kell (pl. `info` szint, `url` mezővel), azt ott kell felvenni.
5. **Nincsenek fejlécek az `HTTPException` válaszában.** Az `err.res` fejlécei (pl. `WWW-Authenticate`, `Retry-After`) nem kerülnek át. Ha a T5 rate limitjének `Retry-After` kell, a route maga adja vissza a választ, ne `HTTPException`-nel.
6. **Process-szintű kezelők.** Egy kezeletlen elutasítás most az egész api-t leállítja (exit 1). Ez fail-closed, és a Docker `restart` (T9) újraindítja. A T4 reviewer 4. pontja (`void shutdown(...)`) emiatt most fatal logot és 1-es kódot adna, ha a `server.stop()` vagy a `close()` elutasít. Javítása nem a T5a hatóköre.
7. **A terv logolási szabályai.** A „Közös technikai keretek” logolási sora nem említi az új dekoráció-szabályt és a szóhatáros `sid`/`pin`/`otp`-t. Az architect frissítse (a tervfájlhoz nem nyúltam).
8. **Ismert, nem kezelt maradékok** (nem a T5a hatóköre):
  - `accessToken2fa` (a `2fa` nem dekoráció);
  - `SMTPPASS`/`DBPASS` (csupa nagybetű, elválasztó nélkül, T1b 4.);
  - `sk%2Dant`/`SK-ANT-` (todo);
  - URL query-paraméterek URL-kulcson kívül (T1c 4., M3).

## Következő lépésnek
- Tester: a fenti tesztek, és a valódi `bun run dev` mellett egy hibás JSON-, egy túl nagy és egy chunked kérés curl-lel (a T5a-ban nincs törzset olvasó éles útvonal, ezért csak tesztútvonalakon ellenőrizhető).
- Reviewer: a "Mit csináltam / Amit a reviewer külön nézzen meg" pontjai, és a diffméret (816 sor).
- Security-reviewer (a tervben `igen`):
  - a redakciós szólista és a linearitás;
  - a `SyntaxError` logolása;
  - a `bodyLimit` chunked útja;
  - a fatal handler nem-`Error` ága.
- Architect: az 1., 2. és 7. kérdés. A T5 a `parseJsonBody`-ra és az `HTTPException` leképezésre épülhet (csrf 403, rate limit 429).

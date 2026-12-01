# M0 T5 – Bejelentkezés – developer handoff

Branch: `feat/api-auth` (worktree: `/home/richrd/projects/agent-studio-wt/api-auth`)
Commitok: `f332219` (api), `679fa8b` (hash-password script), plusz ez a docs commit.

## Összefoglaló
Elkészült az egyfelhasználós bejelentkezés az ADR 0007 szerint, a T5 összes elfogadási feltételével és a `PROGRESS.md` T5-ös kötelező blokkoló pontjaival:
- `POST /auth/login`, `GET /auth/me`, `POST /auth/logout`;
- szerveroldali session: SHA-256 hash a DB-ben, aláírt `as_session` cookie, 7 napos lejárat;
- alapértelmezett tiltás, CSRF-ellenőrzés, login rate limit;
- `bun run hash-password`;
- a teljes hibakód-lista: új ADR `docs/decisions/0009-error-codes.md`.

Futtatások:
- `bun test`: 1216 pass / 10 skip / 1 todo / 0 fail;
- `bun run lint`: zöld;
- `bun run typecheck`: zöld.

A diff (a `bun.lock` és a `docs/` nélkül) 30 fájl, +1365/−48, összesen 1413 sor, a limit alatt. Új függőség nincs: a `hono/cookie` és a `hono/http-exception` a meglévő `hono@4.13.23` része, a `Bun.password` és a `node:crypto` beépített. Védett fájl nem változott.

## Mit csináltam

### API-szerződés (a T8 ehhez igazodjon)
Az útvonalak prefix nélküliek. A böngészőből `/api/...` alatt érhetők el (Nuxt dev proxy / Caddy), a proxy levágja a prefixet. Minden válasz JSON, a hibák formátuma `{ error: { code, message, details? } }`.

**Közös szabályok minden kérésre:**
- **Sorrend:** törzslimit (413), CSRF (403), session (401), útvonal.
- **CSRF:** nem-GET/HEAD/OPTIONS kérésnél 403 `FORBIDDEN`, ha:
  - a `Sec-Fetch-Site` jelen van, és nem `same-origin`;
  - vagy az `Origin` jelen van, és a hostja (host:port) nem egyezik a kérés hostjával (a `Host` fejléc alapján; az `Origin: null` is elutasítva).

  Ha egyik fejléc sincs (curl, tesztek), a kérés átmegy.
- **Alapértelmezett tiltás:** session nélkül 401 `UNAUTHENTICATED` minden útvonalon, kivéve a `GET`/`HEAD /health`-et és a `POST /auth/login`-t. Ez az ismeretlen útvonalakra is igaz: bejelentkezés nélkül a `/nope` 401, nem 404.
- **Törzs:** a törzset olvasó végpontok (most csak a login) kizárólag `Content-Type: application/json`-t fogadnak el (paraméter, pl. `; charset=utf-8` megengedett). Minden más 415 `UNSUPPORTED_MEDIA_TYPE`. A hibás JSON 400 `VALIDATION_ERROR`, `details` nélkül.

**Cookie:**
- név: `as_session`;
- érték: `<token>.<HMAC-SHA256 base64>` URL-kódolva (Hono signed cookie, kulcs: `SESSION_SECRET`);
- attribútumok pontosan: `Max-Age=604800; Path=/; HttpOnly; SameSite=Strict`, és `; Secure` csak `COOKIE_SECURE=true` esetén;
- kijelentkezéskor: `as_session=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict`.

**`POST /auth/login`**
- Törzs: `{ "password": string }` (1–1024 karakter, `loginRequestSchema`; a többletmezőket a séma eldobja).
- Válaszok:
  - 200: `{ "authenticated": true }` + `Set-Cookie`;
  - 400 `VALIDATION_ERROR`: hibás JSON vagy sémahiba (`details: [{ path, code, message }]`);
  - 401 `INVALID_CREDENTIALS` („Hibás jelszó”), cookie nélkül;
  - 403 `FORBIDDEN`: CSRF;
  - 413 `PAYLOAD_TOO_LARGE`: a törzs nagyobb 1 MiB-nál;
  - 415 `UNSUPPORTED_MEDIA_TYPE`;
  - 429 `RATE_LIMITED` + `Retry-After: <másodperc>` fejléc, a jelszó ellenőrzése nélkül.
- Rate limit: globális (nem kliensenkénti), csúszó 60 s-os ablak, legfeljebb 5 próbálkozás. Minden próbálkozás előre számít, így párhuzamos kérésekkel sem lehet túllépni a limitet. Sikeres belépés után a számláló nullázódik. A 400/415 nem számít próbálkozásnak.
- Sikeres loginkor a lejárt session-sorok törlődnek (lusta takarítás).

**`GET /auth/me`**
- 200 `{ "authenticated": true }` érvényes sessionnel;
- 401 `UNAUTHENTICATED` minden más esetben: nincs cookie, aláíratlan, módosított vagy más kulccsal aláírt cookie, ismeretlen, lejárt vagy visszavont session.

**`POST /auth/logout`**
- Sessiont kér (alapértelmezett tiltás); session nélkül 401 `UNAUTHENTICATED`.
- 200 `{ "authenticated": false }`, a session-sor törlődik, és a cookie-t törlő `Set-Cookie` megy ki. Utána ugyanazzal a cookie-val a `/auth/me` 401.
- CSRF alá esik: idegen originről 403, és a session megmarad.

**Hibakódok:** a teljes lista az ADR 0009-ben és a `@agent-studio/shared` `API_ERROR_CODES` konstansában van (`ApiErrorCode` típus).

**Shared exportok a T8-nak:** `loginRequestSchema`, `authStatusSchema`, `SESSION_COOKIE_NAME`, `LOGIN_PASSWORD_MAX_LENGTH`, `API_ERROR_CODES`, `ApiErrorCode`, `AuthStatus`, `LoginRequest`.

### Fájlok
- `apps/api/src/auth/session.ts`: a token (32 bájt, base64url), a `hashSessionToken` (SHA-256 hex) és a `createSessionService` (`create`/`isValid`/`revoke`, injektált óra). A lejárat a service-ben, az óra alapján dől el.
- `apps/api/src/auth/repository.ts`: a `SessionRepository` interfész és a Drizzle implementáció (`sessions` tábla).
- `apps/api/src/auth/middleware.ts`: a `sameOriginOnly` (kézzel írt CSRF, lásd lent), a `requireSession` (alapértelmezett tiltás), az `isPublicRoute` és a `sessionTokenOf` (`getSignedCookie`).
- `apps/api/src/auth/rate-limit.ts`: `LoginRateLimiter`.
- `apps/api/src/routes/auth.ts`: a három végpont és a `bunVerifyPassword`. Hibás hash esetén fix hibát dob, `cause` nélkül.
- `apps/api/src/app.ts`: új kötelező `auth: AuthDeps` függőség. A middleware-ek globálisak, ezért a később (akár a `createApp` után) felvett útvonalak is védettek.
- `apps/api/src/env.ts`:
  - `ADMIN_PASSWORD_HASH` (regex `^\$argon2(id|i|d)\$[A-Za-z0-9$=,+/]+$`);
  - `SESSION_SECRET` (min. 32);
  - `COOKIE_SECURE` (`true`/`false`, alapértelmezés `false`).

  Hiba esetén csak a változó neve, a kód és fix üzenet jelenik meg.
- `apps/api/src/index.ts`: a Drizzle session-repository bekötése, valamint a `Bun.serve` `error` ága is `loggableError`-t használ.
- `apps/api/src/middleware/error.ts`:
  - 415 a `parseJsonBody`-ban;
  - `causeChain`/`loggableError`: ha a `cause`-láncban bárhol `SyntaxError` van, csak a típusok kerülnek a logba;
  - `isAbortError`: `debug` szint, csak a típus;
  - új 415-ös kód a leképezésben.
- `apps/api/src/fatal.ts`: a `loggableError`-t használja.
- `packages/shared/src/auth.ts` (új), `errors.ts` (`API_ERROR_CODES`), `index.ts`.
- `scripts/hash-password.ts` + gyökér `hash-password` script (`bun --no-env-file`, a `.env`-et nem olvassa) és `tsconfig.json` include.
- Tesztek:
  - új: `apps/api/test/auth.test.ts`, `error-chain.test.ts`, `session-repository.test.ts`, `packages/shared/test/auth.test.ts`, `scripts/hash-password.test.ts`;
  - frissítve: `helpers.ts` (`testAuth`, `withSession`, `fakeSessionRepository`, `signedSessionCookie`, futásidőben generált `FAKE_PASSWORD_HASH`), valamint az eddigi api-tesztek, mert mostantól sessiont kell küldeniük.

### Döntések és indoklás
- **Kézzel írt CSRF a Hono `csrf` helyett.** A Hono `csrf` (forrás: `node_modules/.bun/hono@4.13.23/.../middleware/csrf/index.js`) csak form-szerű content-type-oknál (`application/x-www-form-urlencoded`, `multipart/form-data`, `text/plain`) ellenőriz, és bármelyik egyező fejlécnél átenged. Az elfogadási feltétel („idegen `Origin` → elutasítva”) JSON-kérésre nem teljesülne vele.
  - A saját ellenőrzés minden content-type-ra érvényes, és mindkét fejlécnek meg kell felelnie, ha jelen van.
  - Az `Origin` hostját hasonlítja a kérés hostjához (sémát nem), mert a Caddy és a Nuxt dev proxy megtartja a `Host` fejlécet (lásd a `nuxt.config.ts` kommentjét), egy TLS-t lezáró proxy viszont a sémát megváltoztatná.
  - Valódi `Bun.serve`-vel kipróbálva: saját origin 200, `Host: localhost:3000` + `Origin: http://localhost:3000` (proxy-szimuláció) 200, idegen origin 403.
- **415 és CSRF együtt.** A `text/plain`/form törzs 415-öt kap, olvasás nélkül (T5a security 5.), és a CSRF is lefedi.
- **`Retry-After`:** a login útvonal maga adja vissza a 429-et, a fejléccel együtt. Az error handler fejléc-fehérlistája nem kellett.
- **Globális rate limit:** a Caddy mögött minden kliens ugyanaz a cím, egy `X-Forwarded-For`-ra épülő limit pedig hamisítható lenne. Ára: egy támadó legfeljebb percekre kizárhatja az admint (localhost/VPN mögött elfogadható). Ha ez gond, nyitott kérdés.
- **Logolás:** a login két fix szövegű sort ír, mezők nélkül: `warn` „login failed: invalid credentials” és `info` „login succeeded”. A 429 és a CSRF elutasítás nem logol, így a log nem tölthető. A teszt a teljes auth-folyamat logjában ellenőrzi:
  - hogy nincs benne jelszó, rossz jelszó, hash, a hash vége, token, cookie vagy secret;
  - hogy a rekordok kulcsai csak `level`/`time`/`pid`/`hostname`/`name`/`msg`.

  Átnéztem az összes `log.*` hívást az `apps/api/src`-ben: nincs `authHeaders`, `sid`, `csrf`, `session_id` vagy hasonló mező, és fejléc, cookie vagy törzs sem kerül logba.
- **`hash-password` kimenete:** `ADMIN_PASSWORD_HASH="\$argon2id\$v=19\$..."`. Mérés alapján:
  - a Bun `.env` betöltője **a szimpla idézőjelben is** behelyettesíti a `$`-t, és csak a `\$`-t hagyja meg;
  - a Docker Compose a szimpla idézőjeles értéket szó szerint veszi, a `\$`-t ott nem bontja ki;
  - a kettős idézőjel + `\$` mindkettőnél változatlan hash-t ad. A Compose-oldalt kézzel ellenőriztem (Docker 29.9.1, `docker compose run` egy eldobható compose fájllal, `--env-file` interpolációval és `env_file`-lal is). Ez nincs a repóban, a T9 ellenőrizze újra.

  A teszt a kiírt sort a Bun `--env-file`-lal tölti be, és `Bun.password.verify`-jal igazolja. Egy másik teszt rögzíti, hogy az escape nélküli forma elromlik.
- **Drizzle-repository:** a `skipIf` integrációs tesztet egy eldobható `postgres:17` konténerben, `drizzle-kit push` sémával futtattam: 2 pass. A konténert leállítottam. A T3 migrációja után a `bun run test:db` része lesz.

### A T5-ös blokkoló pontok állapota
- Csak a `parseJsonBody` olvas törzset: a login is ezt használja. Lint-szabályt nem vettem fel.
- `cause`-lánc bejárása `SyntaxError`-ra (korlátos, 8 mélység, ciklusvédett): kész, az error handlerben, a fatal handlerben és a `Bun.serve` `error` ágában.
- Az `AbortError` nem `error` szinten logolódik: kész, `debug` szinten, csak a típus és a metódus.
- Nem-JSON content-type: 415, és a CSRF is lefedi.
- A rate limiter maga állítja a `Retry-After`-t: kész.
- A nyers session-token nem kerül logba (CSRF-token nincs): kész, teszttel.
- Többes számú titoknevű logmező: nincs (átnézve).
- Hibakód-lista: ADR 0009.

## Nyitott kérdések / kockázatok
1. **Globális vs. kliensenkénti rate limit.** A globális limit miatt egy rosszindulatú helyi vagy VPN-es kliens percenként 5 próbával folyamatosan kizárhatja az admint. Elfogadható-e (SPEC 5.7: csak localhost/VPN), vagy kell kliensenkénti limit a Caddy `X-Forwarded-For`-jára építve (a megbízható proxy beállításával)?
2. **CSRF fejléc nélkül:** az `Origin` és `Sec-Fetch-Site` nélküli nem-GET kérés átmegy. Ez nem böngésző, tehát nem CSRF-vektor. A `SameSite=Strict` és a 415 mellett ez kockázatot nem jelent, de a security-reviewer erősítse meg.
3. **A `no-floating-promises`/`no-misused-promises` bekapcsolását nem csináltam meg** (T5a security 7., „megfontolása”). Típusinformációs lintet igényel (`parserOptions.projectService`) az egész monorepóra, a Vue fájlokra is; ez külön, kis feladat legyen (T9 előtt).
4. **A `/auth/logout` sessiont kér:** lejárt cookie-val 401-et ad, és a cookie-t nem törli. A cookie úgyis lejár (Max-Age), a T8 a 401-et kezelheti kijelentkezettként.
5. **A login séma nem strict:** a többletmezőket eldobja, nem utasítja el. Ha a T8 strict szerződést vár, egy sor a változás.
6. **`hash-password` TTY-prompt:** a rejtett beolvasás (`setRawMode`) kézzel kipróbálható, automatikus teszt csak a pipe-os utat fedi le.
7. A `docs/plan/M0.md` „Közös technikai keretek” hibaformátum-sora hivatkozhatna az ADR 0009-re. Ezt nem szerkesztettem (a terv nem az én fájlom).

## Következő lépésnek
- **Tester:**
  - a fenti szerződés valódi HTTP-n: cookie-attribútumok, `Retry-After`, 415;
  - a CSRF a Nuxt dev proxyn át (`/api/auth/login` a 3000-es portról);
  - a `bun run hash-password` TTY-módban.
- **Reviewer:** a `createApp` `auth` függősége és a tesztek `withSession` wrappere (a régi tesztek szándéka nem gyengült, csak sessiont kapnak); a 415 miatt módosult T5a QA-tesztek (`hardening-qa.test.ts`: a `text/plain`/no-content-type esetek 400-ról 415-re váltottak, külön tesztben).
- **Security-reviewer** (kötelező):
  - `sameOriginOnly` (host-összevetés, `null` origin, fejléc nélküli kérések);
  - a `requireSession` publikus útvonal-listája (`c.req.path` pontos egyezés);
  - a cookie-aláírás (Hono `parseSigned`: `crypto.subtle.verify`);
  - a rate limiter előre foglalása;
  - a log-tesztek.
- **T8:** a fenti szerződés. A login után a `/auth/me` dönti el a bejelentkezett állapotot. A 401 `UNAUTHENTICATED` → login oldal, a 429 → `Retry-After` kijelzése. A fetch kérések `Content-Type: application/json`-nal menjenek.
- **T9:** Compose-oldali `ADMIN_PASSWORD_HASH` ellenőrzés a `hash-password` kimenetével; `COOKIE_SECURE=true` HTTPS mögött.
- **Integrator:** a `PROGRESS.md` T5-ös blokkolóit (T5a security 1., 2., 5., 6.; T1c „sid/csrf” szabály; hibakód-lista) zárni lehet; a 3. nyitott kérdés (floating promises) maradjon a T9 előtti listán.

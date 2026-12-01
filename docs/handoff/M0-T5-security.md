# M0-T5 – Bejelentkezés – security-review

Átnézett commit: 72f126b54a20fec7493dc3f3f8abb595549b7be0 (`feat/api-auth`)

## Összefoglaló
Az első hitelesítési felület biztonsági szempontból rendben van. Kritikus és magas súlyosságú találat nincs.

Ami jól működik:
- **Token:** 256 bites token (`randomBytes(32)`), a DB-ben csak a SHA-256 hash, `unique` indexszel.
- **Cookie:** HMAC-SHA256 aláírás (Hono `crypto.subtle.verify`), a token formátuma a DB-lekérdezés előtt ellenőrizve. Lejárat a szerveren, valódi visszavonás.
- **Alapértelmezett tiltás:** globális middleware, pontos útvonal-egyezéssel. A routerrel azonos, normalizált `c.req.path`-on dolgozik, valódi HTTP-n próbálva.
- **CSRF és 415:** a kézzel írt CSRF-ellenőrzés és a 415 a `SameSite=Strict` cookie-val együtt három független réteg.
- **Rate limit:** előre foglal, így a párhuzamos kérések sem lépik túl. A 400/415/403 nem fogyaszt próbálkozást.
- **Logolás:** fix szövegű audit sorok, a `cause`-lánc kezelve.

Egy közepes találat van (DNS rebinding + globális rate limit → brute force és az admin kizárása bármely meglátogatott weboldalról). Ez ennek a branchnek a fenyegetési modelljében nem blokkoló, de a T9-ben kötelező javítani. A többi találat alacsony vagy info szintű.

## Mit csináltam
- **Elolvastam:**
  - `CLAUDE.md`;
  - a `docs/plan/M0.md` T5-ös részét;
  - az ADR 0007-et és 0009-et;
  - a `SPEC.md` 5.7, 6, 8.1 és 10. fejezetét;
  - a `PROGRESS.md` T5-ös blokkolóit;
  - az `M0-T4-security.md`, `M0-T5a-security.md`, `M0-T5-developer.md` és `M0-T5-tester.md` handoffot;
  - a teljes diffet: `git diff main...feat/api-auth`, 34 fájl.
- **Futtatás:** `bun install`, `bun test`: 1228 pass / 10 skip / 1 todo / 0 fail.
- **`bun audit`:** 13 sebezhetőség (10 közepes, 3 alacsony), mind a Nuxt/esbuild/minimatch láncban. Ugyanennyi van a `main`-en is. A `hono@4.13.23` nem érintett, új függőség nincs.
- **Eldobható próba valódi `Bun.serve`-vel** (nyers socket-kérésekkel; a próbafájlt utána töröltem, a worktree tiszta):
  - **DNS rebinding:** `Host: evil.example:<port>`, `Origin: http://evil.example:<port>` és `Sec-Fetch-Site: same-origin` mellett a `POST /auth/login` átmegy a CSRF-en, 401 `INVALID_CREDENTIALS`-t ad, és **elhasznál egy rate-limit próbálkozást** (lásd az 1. találatot).
  - **Útvonal-normalizálás:**
    - 401: `/auth/../auth/me`, `//auth/me`, `/health/`, `/HEALTH`, `/health%2F..%2Fauth%2Fme`, `/auth/me#`, abszolút URI;
    - 200: `/%68ealth`, `/./health` és `/health?x=/auth/me`. Ezek ténylegesen a health útvonalat érik el, tehát a publikus lista és a router ugyanazt a normalizált útvonalat látja;
    - `HEAD /auth/me` 401; `OPTIONS` idegen originnel 401, CORS-fejléc nélkül;
    - `POST /%61uth/login` = login (konzisztens);
    - `*` és a `Host` nélküli kérés: 400 (Bun).
  - **Hibás, de regexnek megfelelő hash:** 500 `INTERNAL`. A logban csak a fix üzenet és a stack (fájlutak) jelenik meg, hash nem.
- **Hono forrás:** `utils/cookie.js`. A `parseSigned` 44 karakteres, `=`-re végződő aláírást vár, és `crypto.subtle.verify`-jal ellenőriz (konstans idejű).

### Ellenőrzőlista
1. **Titkok.**
   - A `ADMIN_PASSWORD_HASH`, a `SESSION_SECRET`, a jelszó, a token és a cookie nem kerül sem a logba, sem a válaszba. Ezt teszt igazolja: `auth.test.ts` „secrets stay out of the log”, a rekordkulcsok fehérlistájával.
   - Az env-hiba csak a változó nevét írja ki.
   - A `bunVerifyPassword` `cause` nélkül cseréli le a hibát.
   - A tesztek futásidőben generált hash-t használnak.
   - `MASTER_KEY`/AES még nem érintett.
2. **Hitelesítési mód elkülönítése:** nem érintett (runner).
3. **Fájlrendszer:** nem érintett. A `hash-password` stdoutra ír, fájlt nem.
4. **Parancsfuttatás:** nem érintett. A teszt `Bun.spawn`-t használ argumentum-tömbbel.
5. **Agent jogosultságok:** nem érintett.
6. **API és WebSocket.**
   - Session: minden útvonal védett, kivéve a `GET`/`HEAD /health`-et és a `POST /auth/login`-t. Az ismeretlen útvonal is 401.
   - CSRF: minden nem-GET/HEAD/OPTIONS kérésre, minden content-type-ra érvényes.
   - WS még nincs (lásd a 6. pontot).
7. **Bemenetek.**
   - A login Zod-dal validált (1–1024 karakter); törzset csak a `parseJsonBody` olvas.
   - SQL csak Drizzle query builderrel (`eq`, `lte`), string-összefűzés nincs.
8. **Függőségek:** új nincs.

### A kért szempontok
- **Jelszó-ellenőrzés.**
  - A `Bun.password.verify` argon2-t használ, konstans idejű összevetéssel.
  - A 429 a verify előtt tér vissza, így nincs időzítési orákulum.
  - A `hash-password` a Bun alapértelmezett argon2id paramétereit használja (64 MiB, t=2), ez megfelel az OWASP minimumának.
  - Az előre foglalás miatt egyszerre legfeljebb 5 verify futhat, ez memóriában is korlátos.
- **Session-token.**
  - 256 bit entrópia.
  - Az SHA-256 tárolás elég, mert a token nagy entrópiájú, és nem kell lassú hash.
  - Az egyenlőséges DB-keresés a hash-en nem ad hasznos időzítési információt.
  - Session fixation nincs: login után mindig új token jön létre, a cookie-t aláírás nélkül nem lehet becsempészni.
  - A lejárat a szerveren, fix 7 nap. A logout törli a sort.
- **Cookie-attribútumok:** `HttpOnly; SameSite=Strict; Path=/`, és `Secure` csak `COOKIE_SECURE=true` esetén (teszt).
- **CSRF.**
  - Fejléc nélküli kérés: elfogadható. A modern böngészők minden cross-origin POST-nál küldenek `Origin`-t, és a `SameSite=Strict` mellett egy cross-site kérés úgysem hoz cookie-t. A fejléc nélküli kliens (curl) nem CSRF-áldozat.
  - Csak a host:port összevetése (séma nélkül): elfogadható. Ugyanazon a host:porton nem futhat egyszerre egy támadói `https` és a saját `http` origin. A `user@host` alakot a böngésző nem küldi `Origin`-ben.
  - `Host`-bizalom:
    - böngészőből érkező, valódi CSRF-kérésnél a `Host`-ot a böngésző állítja a cél URL-ből, így a támadó nem tudja a sajátjára állítani;
    - aki az api-t közvetlenül éri el (helyi process), az amúgy is tetszőleges kérést küldhet, és nincs áldozat-cookie-ja;
    - a kivétel a DNS rebinding (1. találat).
- **Alapértelmezett tiltás:** teljes, `HEAD`/`OPTIONS` és normalizálás is (próba fent).
- **Rate limit és `X-Forwarded-For`:** lásd az 1. és a 2. találatot.
- **A T5a/T4 halasztott pontjai tényleg zárva vannak:**
  - hibás JSON → 400, a parser szövege nélkül;
  - csak a `parseJsonBody` olvas törzset (lint-szabály nincs, a review-szabály marad);
  - `cause`-lánc → csak típusok, ha `SyntaxError` van benne: error handler, fatal handler, `Bun.serve` `error` (teszt: `error-chain.test.ts`);
  - `AbortError` → debug szint, csak a típus;
  - nem-JSON content-type → 415, olvasás és rate-limit fogyasztás nélkül;
  - `Retry-After` a route-ból;
  - a nyers token semmilyen néven nem kerül logba;
  - hibakód-lista: ADR 0009;
  - `API_HOST` = 127.0.0.1 (T4 1.): már a `main`-en.

  Nyitva marad: a `no-floating-promises` (a developer 3. nyitott kérdése, T9 előtt), és a T5a-ban M3-ra halasztott redakciós hézagok.
- **415:** helyes, a `isJsonContentType` csak az `application/json` médiatípust fogadja el, paraméterrel (`; charset=…`) is. Kis- és nagybetűre érzéketlen, az `application/jsonx` és az `application/json-patch` elutasítva. A cross-site „simple request” (`text/plain`, form) így a CSRF-ellenőrzés nélkül is elakad.

### Találatok

1. **Közepes – DNS rebinding: bármely meglátogatott weboldal brute-force-olhatja a jelszót, és tartósan kizárhatja az admint**
   - Hely:
     - `apps/api/src/auth/middleware.ts:108-121`: az `Origin` a kérés saját `Host`-jához van hasonlítva, `Host`-allowlist nincs;
     - `apps/api/src/auth/rate-limit.ts:167`: globális limit.
   - Forgatókönyv:
     - Az admin megnyit egy támadói oldalt (`evil.example`), amelynek DNS-e rövid TTL után `127.0.0.1`-re vált.
     - A böngésző szemében ez same-origin (`Origin` = `Host` = `evil.example:8080`, `Sec-Fetch-Site: same-origin`), így a CSRF átengedi.
     - A cookie nem megy át (más host), tehát a meglévő session nem vehető át. A login viszont elérhető: percenként 5 próbálkozás (napi ~7200) egy nyitva hagyott fülről, és közben az admin folyamatosan 429-et kap.
     - Próbával igazolva (fent).
     - A Chrome Local Network Access részben véd, de nem minden böngészőben és nem minden verzióban. A T4 security 5. pontja ezt már jelezte, T5/T9-re.
   - Javítás: `Host`-allowlist.
     - A Caddyben: explicit site-cím vagy `host` matcher (`localhost`, `127.0.0.1`, a VPN-hostnév), minden más 421/403.
     - Az api-ban is: `ALLOWED_HOSTS` env, alapértelmezés `localhost,127.0.0.1,[::1]` (port nélkül). Ha a `Host` hostneve nincs a listán, 421/403, a CSRF és a rate limit előtt. Így a dev proxy (`localhost:3000`) is védett.
   - **Halasztható, a T9-ben kötelező** (ott jön a `Caddyfile` és a `.env.example`, mindkettő védett fájl, emberi jóváhagyással). Ezen a branchen a diffkeret miatt nem kérem. A T9 elfogadási feltételei közé kell venni: „idegen `Host` → elutasítva (api és Caddy), teszt”.

2. **Alacsony – A globális rate limit miatt egy helyi kliens kizárhatja az admint (lockout DoS)**
   - Hely: `apps/api/src/auth/rate-limit.ts`.
   - Forgatókönyv: egy helyi process vagy VPN-es kliens percenként 5 hibás kéréssel kizárja az admint. Helyreállítás: az api újraindítása (a limiter memóriában van), vagy a támadó leállítása.
   - Kliensenkénti limit `X-Forwarded-For` alapján most **nem** javasolt.
     - Az api a 127.0.0.1-en közvetlenül is elérhető, így a fejlécet bármely helyi process hamisíthatja.
     - Caddy mögött csak a jobb szélső, a Caddy által hozzáfűzött elem lenne megbízható, és csak akkor, ha az api kizárólag a Caddytől fogad kérést.
   - Javaslat (M1 vagy később, ha a VPN-es használat valós): a T9-ben az api csak a Compose-hálózaton figyeljen, és a Caddy-hop legyen megbízható. Utána kétszintű limit: kliensenkénti (az utolsó XFF-hop) és egy magasabb globális plafon. Az 1. javítása után a fennmaradó kockázat elfogadható (SPEC 5.7: localhost/VPN).

3. **Alacsony – Regexnek megfelelő, de hibás `ADMIN_PASSWORD_HASH`: minden login 500, és fogyasztja a limitet**
   - Hely: `apps/api/src/env.ts:307-312`, `apps/api/src/routes/auth.ts:555-562`.
   - Forgatókönyv: kézi szerkesztés vagy rossz escape után az api elindul, de a login nem működik. Próbával: 500 `INTERNAL`, error log fix üzenettel, hash nélkül. A próbálkozás a limitbe számít (nem titokszivárgás, hanem üzemeltetési fail-closed).
   - Javítás: indításkor egy próba-verify (`await Bun.password.verify('', hash)` try/catch-ben, hiba esetén a meglévő fix env-hibaüzenettel exit 1). Opcionálisan az `argon2i`/`argon2d` elutasítása (csak `argon2id`).
   - **Halasztható** a T9-be (indítási dokumentáció és e2e) vagy egy kis follow-upba.

4. **Alacsony – A session cookie minden 127.0.0.1/localhost porton futó szolgáltatáshoz eljut**
   - Hely: `apps/api/src/routes/auth.ts:545-550`.
   - Forgatókönyv: a cookie-k nem port-izoláltak, ezért ha az admin ugyanabban a böngészőben megnyit egy másik helyi webappot (pl. egy agent által indított dev szervert a `127.0.0.1:5173`-on), a böngésző neki is elküldi az `as_session`-t. Az az app logolhatja, és a sessiont visszajátszhatja. A `HttpOnly` ez ellen nem véd. A runner agentjei shell-hozzáféréssel futnak a hoston, ezért ez reális prompt-injection lánc lehet.
   - Javítás vagy megfontolás:
     - HTTPS-sel (`COOKIE_SECURE=true`) `__Host-` előtag;
     - vagy dedikált hostnév (pl. `agentstudio.localhost`), amely külön cookie-jart ad;
     - vagy rövidebb TTL / inaktivitási lejárat.
   - **Halasztható**, T9 dokumentáció, legkésőbb az M2 (runner) előtt.

5. **Alacsony – Jelszócsere vagy titokrotáció nem vonja vissza a meglévő sessionöket**
   - Hely: `apps/api/src/auth/session.ts`.
   - Forgatókönyv: kiszivárgott jelszó vagy cookie esetén az admin új `ADMIN_PASSWORD_HASH`-t állít be, de a támadó sessionje 7 napig érvényes marad. A `SESSION_SECRET` cseréje viszont minden cookie-t érvénytelenít.
   - Javítás: a T9 indítási dokumentációjába: „kompromittálódás esetén a `SESSION_SECRET` cseréje és/vagy `DELETE FROM sessions`”.
   - Opcionálisan: login után a kérésben érkező régi session visszavonása.
   - **Halasztható** a T9-be (dokumentáció).

6. **Info – A WebSocket upgrade `GET`, a CSRF-ellenőrzés kihagyja**
   - Hely: `apps/api/src/auth/middleware.ts:88`.
   - A `SameSite=Strict` miatt egy cross-site WS-kézfogás nem kap cookie-t. Ennek ellenére a WS-feladatban (M2/M3, `/api/ws/*`) kell egy explicit `Origin`-ellenőrzés (CSWSH), és a sessiont az upgrade-kor kell ellenőrizni.
   - Általános szabály a későbbi feladatokhoz: `GET` végpontnak nem lehet mellékhatása.

7. **Info – `SESSION_SECRET` entrópia**
   - Csak a hosszt ellenőrizzük (≥ 32 karakter); egy `aaaa…` is átmegy.
   - A T9 `.env.example` adjon generálási parancsot (pl. `openssl rand -base64 48`).

8. **Info – `hash-password`**
   - Az argv-n nem megy jelszó.
   - A rejtett prompt (raw mode) az ajánlott út. A pipe-os forma (`echo … |`) a shell historyba kerülhet, ezért a dokumentáció a promptot ajánlja, illetve a `read -s` + `printf` mintát.
   - A `.env` escape (`"\$…"`) Bun-oldalon teszttel igazolt, Compose-oldalon a T9 ellenőrzi.
   - Apróság (UX, nem biztonsági): Ctrl+C-nél a `process.exit(130)` a `finally` előtt fut, így a terminál raw módban maradhat, ha a Bun kilépéskor nem állítja vissza. Kézi próbát nem végeztem.
   - Ctrl+D (`\u0004`) a jelszó része lesz.

9. **Info – A `/health` hitelesítés nélkül részleteket ad** (DB/runner állapot)
   - A T4 security 4. pontja, építészeti döntésre vár. Az 1. találat (rebinding) ezt is olvashatóvá teszi egy weboldal számára. A T8/T9-ben kell dönteni.

## Nyitott kérdések / kockázatok
- Az 1. találat javítása (Host-allowlist) új env változót (`ALLOWED_HOSTS`) igényel. Az ember vagy az architect döntse el, hogy a T9-ben vagy egy T9 előtti kis feladatban készüljön. A T9 merge előtt mindenképp meg kell lennie.
- A kliensenkénti rate limit (2. találat) csak akkor tervezhető biztonságosan, ha a T9-ben eldől, hogy az api kizárólag a Caddytől fogad-e kérést.
- A `no-floating-promises` lint továbbra is nyitott (T9 előtt).
- Nem ellenőriztem: valódi Nuxt dev proxy, Docker Compose `$`-kezelés, TTY-prompt, valódi Postgres (a developer ezt eldobható konténerrel lefuttatta).

## Következő lépésnek
- **Integrator:** a branch merge-elhető, kritikus vagy magas találat nincs. A `PROGRESS.md`-be fel kell venni:
  - a T9 kötelező pontjait: 1. (Host-allowlist az api-ban és a Caddyben, teszttel), 5. és 7. (dokumentáció);
  - a későbbi pontokat: 2. és 4. (M1/M2 előtt), 3. (follow-up vagy T9), 6. (WS-feladat).
- **T8:** nincs biztonsági teendő a szerződésen túl. A fetch kérések `Content-Type: application/json`-nal menjenek, hitelesítő adat ne kerüljön a `localStorage`-be.
- **T9:**
  - 1. találat;
  - `COOKIE_SECURE=true` HTTPS mögött;
  - Compose-oldali `ADMIN_PASSWORD_HASH` ellenőrzés;
  - `.env.example` a `SESSION_SECRET` generálási parancsával;
  - az api csak a Compose-hálózaton / loopbacken figyeljen.

VERDICT: APPROVE

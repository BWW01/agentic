# M0-T5 – Bejelentkezés – reviewer handoff

Átnézett commit: 72f126b54a20fec7493dc3f3f8abb595549b7be0

Branch: `feat/api-auth` (worktree: `/home/richrd/projects/agent-studio-wt/api-auth`), bázis: `main` @ `63f89f2`.

## Összefoglaló
A T5 minden elfogadási feltételét teljesíti a kód, és a `PROGRESS.md` T5-ös blokkoló pontjait is: session, cookie, alapértelmezett tiltás, CSRF, rate limit, env, `hash-password`, log-redakció, `cause`-lánc, `AbortError`, 415, `Retry-After` és hibakód-lista. A session- és cookie-logika helyes, a middleware-sorrend jó (törzslimit, CSRF, session, útvonal). A meglévő api-tesztek a migrációval nem gyengültek. Kódbeli blokkoló problémát nem találtam. Egy eljárási pont van: a diff 1517 sor, ez 17 sorral több az integrator 1500 soros limitjénél (lásd lent). Erről az orchestratornak vagy az embernek kell döntenie.

## Mit csináltam
- `git diff main...feat/api-auth`: a forrás, a tesztek, az ADR 0009 és mindkét handoff soronként átnézve. Mérce: a `docs/plan/M0.md` T5-ös szakasza és a „Közös technikai keretek”, az ADR 0007 és 0009, a SPEC 6. és 10., valamint a `PROGRESS.md` T5-ös pontjai.
- Futtatva a worktree-ben:
  - `bun install`: nincs változás;
  - `bun test`: 1228 pass / 10 skip / 1 todo / 0 fail;
  - `bun run lint`: zöld;
  - `bun run typecheck`: zöld (mind az öt csomag).
- Diffméret (`-- . ':!bun.lock' ':!docs/'`): 31 fájl, +1469/−48, **1517 sor**. A developer része 1413 sor, a tester `auth-qa.test.ts`-e 104. A `bun.lock` nem változott, védett fájl nem érintett, új függőség nincs.

### Ellenőrzött pontok
- **Session** (`apps/api/src/auth/session.ts`):
  - 32 bájtos `randomBytes` token, base64url;
  - a DB-ben SHA-256 hex hash van, a teszt bizonyítja, hogy ez nem azonos a tokennel;
  - a lejárat az injektált órával dől el (`expiresAt > now`), a határ pontosan 7 nap, tesztelve;
  - lusta takarítás loginkor;
  - a formátum-regex miatt a szemét token nem jut el a DB-ig.
- **Cookie** (`routes/auth.ts`, `auth/middleware.ts`):
  - Hono `setSignedCookie`/`getSignedCookie` HMAC-SHA256-tal;
  - `HttpOnly; SameSite=Strict; Path=/`, `Max-Age=604800` (egyezik a DB-lejárattal), `Secure` csak `COOKIE_SECURE=true` esetén;
  - a hamisított, módosított, aláíratlan, más kulccsal aláírt és ismeretlen tokenű cookie mind 401, tesztelve;
  - a logout törli a sort és a cookie-t.
- **Middleware-sorrend** (`app.ts:51-52`):
  - a `bodyLimit`, a `sameOriginOnly` és a `requireSession` globális `app.use`;
  - a `createApp` után felvett útvonalak is védettek; a tesztek ezt kihasználják, és bizonyítják is;
  - a CSRF a session előtt fut, így a cross-site logout 403, a session megmarad (tesztelve);
  - a rate limit a `parseJsonBody` után, a `verifyPassword` előtt van, ezért a 400 és a 415 nem számít próbálkozásnak, a 429 pedig jelszó-ellenőrzés nélkül megy ki;
  - az `isPublicRoute` pontos egyezést használ a `c.req.path`-on, ugyanazon az útvonalon, amin a Hono routere dolgozik. Ha nem egyezik, a kérést elutasítja (fail-closed): `/health/`, `/auth//me` és `/AUTH/me` mind 401.
- **Rate limit:** előre foglal, ezért párhuzamos kérésekkel sem lépi át a limitet (teszt: 12 kérésből 5 jut át). Csúszó ablak, `Retry-After` legalább 1 s, sikeres login után nullázódik.
- **Env:** `ADMIN_PASSWORD_HASH` `$argon2` prefix-regexszel, `SESSION_SECRET` legalább 32 karakter, `COOKIE_SECURE` enum. A teszt bizonyítja, hogy az érték nem kerül a hibaüzenetbe.
- **A meglévő tesztek gyengülése:** nincs gyengülés.
  - A `withSession` csak cookie-t ad a kéréshez, a régi állítások változatlanok.
  - Az `index.test.ts` `/nope` 404-e 401-re váltott; ez a default deny szándékos következménye. A bejelentkezett 404 tovább él az `errors.test.ts:49`-ben, `withSession`-nel.
  - A `hardening-qa.test.ts` két esete (`text/plain`, nincs content-type) 400-ról 415-re váltott, külön, szigorúbb tesztben: a válasz 415, a törzset nem olvassa, és logot sem ír.
  - A „truncated”, „invalid utf-8” és „empty body” esetek most `application/json`-nal mennek, így továbbra is a parsert érik el.
- **ADR 0009:** a tábla teljes. Minden kódot lefed, amit a kód ma kiad, és egyezik az `API_ERROR_CODES`-szal, a `CLIENT_ERRORS`-szal és az `INVALID_CREDENTIALS`-szal. Az `error-chain.test.ts` ellenőrzi, hogy a 4xx-leképezés kódjai benne vannak a listában. A hiányokat lásd a nem blokkoló 2. pontban.

## Blokkoló problémák
Kódbeli blokkoló probléma nincs.

**Eljárási jelzés (nem kódhiba, de a merge-kaput érinti):** a diff 1517 sor (`git diff --shortstat main...feat/api-auth -- . ':!bun.lock' ':!docs/'`: +1469/−48). Ez 17 sorral több az `.claude/agents/integrator.md` 5. pontjában rögzített 1500 soros limitnél, ezért az integrator meg fog állni. Két lehetőség van:
- (a) Az ember kivételt ad. Indok: a többletet a tester QA-tesztjei okozzák, a kód 1413 sor.
- (b) Az `apps/api/test/auth-qa.test.ts` pontos duplikátumait törölni kell. Ezek a lefedettséget nem csökkentik:
  - a „session is valid 1 ms before 7 days…” teszt (`auth-qa.test.ts:75-83`) ugyanaz, mint az `auth.test.ts` „a session expires after 7 days”;
  - az „1025 characters and an empty password are 400” teszt (`auth-qa.test.ts:58-62`) és az `'1024 characters'` sor (`:53`) ugyanaz, mint az `auth.test.ts` megfelelő `test.each`-e és a „1024-character password” teszt.

  Ez kb. 18 sor, így a diff 1500 alá kerül. Ez után újra-review kell az új hash-re: csak a törlést kell ellenőrizni, hogy kizárólag ezek a duplikátumok mentek ki.

Nem tettem `CHANGES_REQUESTED`-et, mert a kód és a tesztek rendben vannak. A döntés az orchestratoré vagy az emberé.

## Nem blokkoló javaslatok
1. **ADR 0007 kiegészítése (CSRF).** Az ADR 0007 a Hono `csrf` middleware-t nevezi meg, a kód viszont kézzel írt `sameOriginOnly`-t használ. Az indok helyes, és a developer handoffjában le is van írva: a Hono `csrf` csak form-szerű content-type-nál ellenőriz, ezért JSON-kérésre nem teljesülne az elfogadási feltétel. A döntésbeli eltérést viszont érdemes az ADR 0007-ben is rögzíteni egy rövid „Módosítás 2026-12-01” bekezdéssel. Ebbe kerüljön bele, hogy csak a hostot hasonlítja, és hogy a fejléc nélküli kérés átmegy. Az integrator vagy az architect megteheti a merge-kor, a `docs/` nem számít a limitbe.
2. **ADR 0009, a „zárt lista” kikényszerítése.** A lista ma csak konvenció:
   - az `apiError(code: string, …)` és a `CLIENT_ERRORS` `code: string` típusú;
   - a teszt csak a `clientErrorFor` státuszait nézi, az útvonalakban szereplő literálokat (pl. `'INVALID_CREDENTIALS'` a `routes/auth.ts:564`-ben) nem.

   Javaslat egy kis követő feladatra (T8 vagy M1 eleje): az `apiError` `code` paramétere `ApiErrorCode` legyen, és az ADR 0009 ezt rögzítse. Mondja ki azt is, mit tegyen a kliens ismeretlen kóddal (pl. általános hibaként kezelje).
3. **Lógó JSDoc** a `packages/shared/src/errors.ts:3-5`-ben: az `errorCodeSchema` régi doc-kommentje az `API_ERROR_CODES` új doc-kommentje fölé került, így semmihez sem tartozik. Át kell tenni az `errorCodeSchema` elé.
4. **Újra-login nem vonja vissza a régi sessiont.** A meglévő érvényes cookie mellett tett új login új sort hoz létre, a régi a lejáratig él. Egyetlen adminnál ez nem hiba. A javítás olcsó: ha a login kérés érvényes cookie-t hoz, a régi tokent `revoke`-olni kell. Később érdemes megcsinálni.
5. **„Csak a `parseJsonBody` olvashat törzset”** (`PROGRESS.md`, T5a-pont). Ma csak konvenció. Egy `no-restricted-syntax` lint-szabály a `c.req.json`/`text`/`parseBody`-ra (az `error.ts` kivételével) kikényszerítené. Ez a `no-floating-promises` feladattal együtt is mehet.

## Nyitott kérdések / kockázatok
Döntés a developer és a tester nyitott kérdéseiről:

| # | Kérdés | Blokkol? | Hova |
|---|---|---|---|
| 1 | Globális (nem kliensenkénti) rate limit | Nem | Az M0-ban elfogadható: SPEC 5.7, csak localhost/VPN; az `X-Forwarded-For` megbízható proxy nélkül hamisítható. A kizárás legfeljebb 60 s-ig tart, a támadó folyamatos próbálkozásával tovább. A security-reviewer erősítse meg. Ha a kitettség nő (nyilvános elérés), az a mérföldkő vegye fel a kliensenkénti limitet a Caddy trusted-proxy beállításával. |
| 2 | `Origin` és `Sec-Fetch-Site` nélküli nem-GET kérés átmegy | Nem | A modern böngésző a nem-GET kéréseknél mindig küld `Origin`-t. Emellett `SameSite=Strict` van, és a 415 kizárja a CORS „simple request” törzseket. A security-reviewer erősítse meg, és kerüljön be az ADR 0007 kiegészítésébe (1. javaslat). |
| 3 | `no-floating-promises` nincs bekapcsolva | Nem | Kis, önálló lint-feladat a T9 előtt, a `PROGRESS.md` listáján maradjon (az 5. javaslattal együtt). |
| 4 | Lejárt cookie-val a logout 401 | Nem | A T8 a 401-et kijelentkezett állapotként kezeli; a tester szerint a T8 kliens ezt már így teszi. A cookie Max-Age miatt lejár, a DB-sort a lusta takarítás törli. Később: publikus logout, amely mindig törli a cookie-t. Opcionális, T8 vagy M1. |
| 5 | A login séma nem strict | Nem | Az extra mezők eldobása nem biztonsági kérdés, és a T8 sem igényli. Ha a T8 vagy a security-reviewer strict sémát kér, egy sor a változás (`z.strictObject`). Halasztható, akár véglegesen is. |
| 6 | A TTY-prompt nincs tesztelve | Nem | A pipe-os ág tesztelve van, a `setRawMode`-os ágat kézzel kell ellenőrizni. A T9 end-to-end ellenőrzésébe kerüljön egy kézi lépés: `bun run hash-password` terminálban, nem visszhangzik, a két jelszónak egyeznie kell. |
| 7 | Hamis, de argon2-formájú hash átmegy az env-validáción, utána minden login 500 | Nem | A hash nem kerül logba, és a `bunVerifyPassword` fix hibát dob `cause` nélkül (tesztelve). A hibás konfiguráció valószínűsége kicsi (`hash-password` generálja). Javaslat a T9-be (vagy egy kis követő feladatba): indításkor próba-`Bun.password.verify` dummy jelszóval, és ha dob, induláskor `ADMIN_PASSWORD_HASH` nevű hibával leálljon. |
| 8 | A CSRF csak a hostot hasonlítja, a sémát nem | Nem | Az `Origin` host:port egyezése mellett más séma ugyanazon a porton gyakorlatilag nem jön; a modern böngésző pedig sémás same-site szerint `Sec-Fetch-Site: cross-site`-ot küld, amit a kód elutasít. A TLS-t lezáró proxy mögött a sémaegyezés tévesen elutasítana. A security-reviewer erősítse meg; kerüljön be az ADR 0007 kiegészítésébe. |

További kockázat:
- A CSRF a dev proxyn át csak akkor működik, ha a Nitro `devProxy` megtartja a `Host` fejlécet. Az `httpxy` `changeOrigin` alapértéke `false`, és a `nuxt.config.ts` kommentje is ezt mondja, de valódi proxyn senki nem próbálta. Ellenőrzés: T8, a `/api/auth/login` a 3000-es portról.
- A T1c 1./3. redakciós pontja (`sid`, `csrf` rövid nevek) nem záródott. A T5 ilyen nevű mezőt nem logol, így ez nem T5-blokkoló, de a `PROGRESS.md`-ben nyitva kell maradnia (legkésőbb M3 előtt).

## Következő lépésnek
- **Orchestrator / ember:** döntés a diffméretről, (a) kivétel vagy (b) a duplikált QA-tesztek törlése, majd rövid újra-review.
- **Security-reviewer (kötelező):** `sameOriginOnly` (1., 2. és 8. kérdés), globális rate limit (1.), `isPublicRoute` és cookie-aláírás, log-tesztek.
- **Integrator:** a `PROGRESS.md` T5-ös blokkolói zárhatók: T5a 2./5./6. pont, `Retry-After`, `AbortError`, 415, hibakód-lista, nyers token a logban. Nyitva marad:
  - `no-floating-promises` és a törzsolvasási lint-szabály (T9 előtt);
  - a T1c rövid nevek (M3 előtt);
  - az ADR 0007 CSRF-kiegészítése;
  - a 7. pont (indítási hash-próba, T9);
  - a 6. pont (kézi TTY-ellenőrzés, T9).
- **T8:** a developer handoff szerződése szerint; a 401-es logout kezelése és a dev proxyn át működő CSRF ellenőrzése.

VERDICT: APPROVE

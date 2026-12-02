# PROGRESS

## Aktuális mérföldkő
M1 – megtervezve (`docs/plan/M1.md`, 17 feladat, ADR 0012–0016, az ADR 0011 kiegészítve; reviewer és security APPROVE). Az M0 (Váz) KÉSZ: T1–T9 + T1b, T1c; a SPEC 12 elfogadási feltétele végponttól végpontig ellenőrizve (developer és tester).
Az ADR 0011 feladatai (MP1, MP2a, MP2b, MP3) az M1 tervbe beépítve (T2, T11, T12, T13, T14).

## Kész
- Döntések: Tailwind (ADR 0001), runner a hoston + előfizetéses mód alapértelmezetten (ADR 0002), automatikus integráció az integrator agenttel (ADR 0004, felváltja a 0003-at)
- M0 terv + ADR 0005 (health a runner heartbeatből), 0006 (tesztek élő DB nélkül), 0007 (session auth, same-origin), 0008 (postgres.js driver, teljes első séma)
- M0-T1 Monorepo váz (`feat/monorepo-scaffold`): merge-elve, merge commit: 57ed9e8
- M0-T1b Logger redakció megerősítése (`feat/logger-redaction-hardening`): merge-elve, merge commit: 79f3a46
- M0-T2 Drizzle séma, kliens, enum konstansok (`feat/db-schema`): merge-elve, merge commit: 5925e6d. Nyitott kérdések: FK `ON DELETE`, nullability, `workflows` 1:1, slug-regex (`docs/handoff/M0-T2-developer.md`)
- M0-T1c Redakciós utómunka (`feat/redaction-followups`): merge-elve (`--no-ff`), merge commit: 7503f04. Tester, reviewer és security VERDICT: APPROVE.
- M0-T4 API váz és `/health` (`feat/api-health`): merge-elve (`--no-ff`), merge commit: 954e22e. Tester, reviewer és security VERDICT: APPROVE. Benne a T1c 2. találat (`msgPrefix`) javítása.
- Push-policy (`feat/push-policy`): az integrator a sikeres merge után pushol a `main`-t az `origin`-ra (szabályok: `CLAUDE.md`, `.claude/agents/integrator.md`, `docs/plan/M0.md` 9. döntés).
- Szabály-merge: integrator merge-kapu és `Átnézett commit` hash-ek (`feat/integrator-final-review`), valamint az orchestrator push-joga az integrator hiánya esetén (`feat/orchestrator-push`). Csak szabályok/dokumentáció, kód nincs.
- Szabály-merge: worktree-helyek a reviewer/security/tester szabályokban és szigorúbb orchestrator-push feltételek (`feat/agent-locations`). Csak szabályok, kód nincs.
- M0-T6 Runner heartbeat és `claude auth` ellenőrzés (`feat/runner-heartbeat`): merge-elve (`--no-ff`). Tester, reviewer és security VERDICT: APPROVE.
- M0-T5a API hibakezelés és redakció keményítése (`feat/api-hardening`): merge-elve (`--no-ff`). Tester, reviewer és security VERDICT: APPROVE.
- M0-T7 Web shell: Nuxt 3 SPA, Tailwind, magyar layout, saját UI komponensek (`feat/web-shell`): merge-elve (`--no-ff`). Tester és reviewer (újra-review a rebase után) VERDICT: APPROVE.

- M0-T5 Bejelentkezés: argon2, szerveroldali session, alapértelmezett tiltás, CSRF, login rate limit, `hash-password` (`feat/api-auth`): merge-elve (`--no-ff`). Tester, reviewer és security VERDICT: APPROVE. A diff 1517 sor volt (limit fölött): egyszeri emberi kivétellel merge-elve (`docs/plan/M0.md` 12. döntés).

- M0-T8 Login oldal, route guard, kijelentkezés, rendszerállapot-kártya (`feat/web-login-health`): merge-elve (`--no-ff`). Tester, reviewer és security VERDICT: APPROVE. A T7 T8-ra halasztott pontjai lezárva.
- M0-T3 DB bootstrap: első migráció, migrátor, teszt-DB helper, compose `db` (`feat/db-bootstrap`): merge-elve (`--no-ff`). Tester, reviewer és security VERDICT: APPROVE. Védett fájlok (`migrations/`, `docker-compose.yml`, `.env.example`) az ember előzetes jóváhagyásával (`docs/plan/M0.md` 15. döntés). A generált migráció nem számít a diff-limitbe.

- M0-T9 Compose stack: api/web image-ek, Caddy front proxy, teljes compose, host allowlist, szigorú hash-ellenőrzés, body cap, health pool, migrátor lock (`feat/compose-stack`): merge-elve (`--no-ff`). Tester, reviewer és security VERDICT: APPROVE. Védett fájlok (`docker-compose.yml`, `Caddyfile`, `.env.example`) az ember előzetes jóváhagyásával (`docs/plan/M0.md` 15. döntés). A T5/T6 halasztott pontjai lezárva. **Az M0 mérföldkő kész.**
- Szabály-merge: az integrator merge-üzenete több `-m` kapcsolóval, stdin-re váró parancsok tiltása (`feat/integrator-msg`). Csak szabály, kód nincs.
- Pre-M1 keményítés, 11 kis pont (`feat/pre-m1-hardening`): host middleware 403 értelmezhetetlen URL-re és mindig engedett loopback literálok, `db:migrate` SQLSTATE-hibaüzenet, szigorúbb teszt-DB guard, health poll timeout/abort, akadálymentes login hiba és „szerver nem érhető el”, `ApiErrorCode` típus, `no-floating-promises` és csak-`parseJsonBody` lint, `dev-setup` jegyzetek. Tester, reviewer és security VERDICT: APPROVE.
- ADR 0011 DeepInfra modell-providerek (`feat/model-providers`): elfogadott terv, csak dokumentáció (ADR + SPEC `[ADR 0011]` jelölésű módosítások), kód nincs. Reviewer és security újra-review után VERDICT: APPROVE. A `deepinfra` mód engedélyezése az M3-MP0 spike-hoz kötött, amit az ember a saját kulcsával futtat.

- M1 terv (`feat/m1-plan`): `docs/plan/M1.md` (17 feladat), ADR 0012–0016, ADR 0011 kiegészítés, SPEC `[ADR 0012]`–`[ADR 0016]` jelölések. Csak dokumentáció, kód nincs. Reviewer (3 kör) és security VERDICT: APPROVE.

## Folyamatban
- (nincs)

## Következő feladat
- **M1, 1. hullám: T1, T2, T7, T15** (`docs/plan/M1.md`, Párhuzamosítás). A T2 (migráció), T15 (compose, `.env.example`) és T16 (DB szerepkör, migráció) védett fájlt érint: **a merge-ükhöz emberi jóváhagyás kell, ez még NEM született meg** (a T2 diff-limit-kivételét is tartalmaznia kell, lásd a terv T2 megjegyzését).
- A lent felsorolt pre-M1 tételek közül a terv hozzárendelési táblája (`docs/plan/M1.md`, „A `PROGRESS.md` tételeinek hozzárendelése”) által lefedettek: **T-hez rendelve** (T1, T6, T7, T15, T16 szerint). Lezárásuk az adott T merge-ével történik.
- Az M1 megtervezése (architect). A „Kis követő feladat (M1 előtt)” lista (`feat/pre-m1-hardening`) KÉSZ; a megmaradt és új halasztott pontok lent.
- **Következő kis követő feladat vagy M1 keményítési feladat** (forrás: `docs/handoff/pre-m1-hardening-security.md`, `pre-m1-hardening-reviewer.md`):
  - [T16-hoz rendelve] a teszt-DB URL dekódolt query kulcsaiban és értékeiben vezérlőkarakter (NUL stb.) elutasítása, és query-név allowlist a guardban és az `assertDatabaseUrl`-ban (pre-M1 security L1, a NUL-bájtos megkerülést a szerveroldali ellenőrzés fogta meg);
  - [T1-hez rendelve] a törzsolvasás lint szabály bővítése: destructuring/aliasing, számított tagelérés, `no-restricted-imports` a `hono/validator` és `@hono/zod-validator` ellen, a `files` bővítése `apps/api/src/**`-ra (security L2);
  - [T7-hez rendelve] a login JSON 503 válaszánál „A szerver nem érhető el” üzenet a „Váratlan hiba” helyett (reviewer 1.);
  - [T15-höz rendelve] a runner-kiesés becslésének egységesítése: `dev-setup` kb. 25 s (a PROGRESS-ben egységesen kb. 25 s, ADR 0015 9.);
  - [T15-höz rendelve] csatlakozási timeout a `db:migrate`-nek (security I3);
  - [lezárva: ADR 0014] ADR 0009 frissítése az új kódokra;
  - [T15-höz rendelve] a stale kommentek a védett fájlokban (`docker-compose.yml:48`, `.env.example:33-34`: a 127.0.0.1 már nem kötelező az api-nál): ember jóváhagyás kell.
- **M1 infra feladat [T15-höz rendelve] (védett fájlok, emberi jóváhagyás):** a caddy konténer 127-es kilépési kóddal leállt egy Docker Desktop újraindítás után, és kézi `docker compose up -d caddy` kellett. Ellenőrizni a restart policy-t és a `depends_on`-t, hogy magától helyreálljon.
- **Szabály követő feladat** (forrás: `docs/handoff/integrator-msg-reviewer.md` 1-4. pont):
  - `--no-edit` csak szerkesztőt nyitó parancsokon;
  - temp fájlok a repón kívül;
  - `GIT_TERMINAL_PROMPT=0` a pushhoz;
  - teljes példaparancs a merge-hez.
- **[Beépítve az M1 tervbe: T2, T11, T12, T13, T14]** Az ADR 0011 (`docs/decisions/0011-model-providers-deepinfra.md`) feladatait:** MP1 (séma + migráció, védett fájl, emberi jóváhagyás kell), MP2a (credentials API + AES segéd), MP2b (UI), MP3 (modell-lista + agent model mező).
- **ADR 0011 halasztott, nem blokkoló review-pontok** (forrás: `docs/handoff/model-providers-reviewer.md`, `model-providers-security.md`):
  - M2-MP4: az figyelmeztető szövegben nevezze meg az SSH és a felhő (cloud) credentialeket is;
  - M3-MP0 spike: legyen benne managed-settings ellenőrzés;
  - a health-check env nem azonos az előfizetéses móddal (külön kezelendő);
  - a tiltott-fájl ellenőrzés és a CLI saját `settings.json`-írása ütközhet: egyeztetendő;
  - M3-MP5 szétbontandó kisebb feladatokra.

## Blokkolók / nyitott kérdések
- Az emberi döntések megszülettek (2026-11-30, lásd `docs/plan/M0.md` vége).
- A Docker már működik (a T3 DB-s ellenőrzéséhez és a T9-hez használható).
- **M3 tervezéskor kötelező** (forrás: `docs/handoff/M0-T1b-security.md` 2. és 5., `docs/handoff/M0-T1b-reviewer.md` 1–3.):
  - a redaktor (`packages/shared/src/redact.ts`) legyen fail-closed a nem plain objektumokra (osztálypéldány, `toJSON`, Error, Buffer);
  - szabad szövegű titok-minták felismerése (`KEY=value`/`key: value` érzékeny kulcsnevekre, `Bearer …`, `.env`-tartalom a tool-kimenetben);
  - a `redactUrl` paraméterkezelése (értékfüggő kulcsok, pl. `*tokens`, `commit_hash` URL-paraméterként) és az `urls`/`uris`-szerű tömbök egységes URL-redakciója.
- **Halasztott redakciós utómunka** (forrás: `docs/handoff/M0-T1c-security.md`):
  - 2. találat (`msgPrefix` `%s`-helyőrző számolás): javítva a `feat/api-health` branchen (`redactLogArgs(args, this.msgPrefix)`, regressziós tesztekkel); a T4 merge-ével zárul.
  - 1. és 3. találat (származtatott kulcsnevek: `authHeader`, `MASTER_KEY_V2`, `tokenValue`; rövid nevek: `sid`, `csrf`, `pw`, `creds`, `otp`): kis feladat a T5 előtt vagy azzal, legkésőbb az M3 előtt (a `MASTER_KEY` rotáció elnevezése ütközik az 1. találattal).
  - 4. találat (URL query-paraméterek URL-kulcson kívül, szabad szövegben): M3 tervezéskor, a szabad szöveges minták mellett.
- **T4 logolási szabályok** (forrás: `docs/handoff/M0-T1c-security.md`, Következő lépésnek):
  - az URL `url` mezőbe kerül, ne `msg`-be és ne `path`-ba;
  - a fejlécek a valódi nevükkel logolandók (ne `authHeader` stb.);
  - env-hibánál csak a változó neve és a Zod `code`/`message` logolandó; `reportInput` ne legyen bekapcsolva, env-objektumot nem logolunk.
  - T5: a nyers session/CSRF token ne kerüljön logba (különösen `sid`/`csrf` néven). KÉSZ (T5, teszttel).
- **T5 kötelező (LEZÁRVA: T5a és T5)** (forrás: `docs/handoff/M0-T4-security.md`, `M0-T4-reviewer.md`):
  - 2. találat (kemény követelmény): hibás JSON -> 400 a parser üzenetének logolása nélkül; `HTTPException` a saját státusza szerint leképezve (csrf 403, 429); body méretkorlát.
  - 3. találat: csak a kérés-validáció adhat 400-at.
  - 8. találat: process-szintű unhandled error handler.
- **T3 jegyzet:** LEZÁRVA (`API_HOST` a `.env.example`-ben, `test:db` futtatva a merge után).
- **T9 jegyzet (LEZÁRVA a T9-ben):** compose-ban `API_HOST=0.0.0.0` a port publikálása nélkül; healthcheck timeout > 3 s; `/health` pool/`statement_timeout` keményítés (6. találat).
- **M0-T6 halasztott biztonsági pontok** (a T9-re szólók LEZÁRVA a T9-ben) (forrás: `docs/handoff/M0-T6-security.md`):
  - T9: a runner SIGTERM-je `bun --filter`-en át nem jut el hozzá; a gyökér script hívja közvetlenül a runnert.
  - T9: az exec stdout-olvasását nem köti a timeout, ha egy unoka-folyamat tartja a pipe-ot.
  - M3, az első SDK-session előtt: a gyerekfolyamat env allowlistje; `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL` és `CLAUDE_CODE_USE_*` eltávolítása (SPEC 7.5 módosítás és ADR kell); rögzített cwd; abszolút `claude` útvonal; process-group kill.
  - T8 vagy api feladat: szigorú `loginExpiresAt`/`authMethod` validáció az api-ban.
- **M0-T5a halasztott pontok** (T5-re szóló részük LEZÁRVA a T5-ben: `AbortError` debug szinten, `cause`-lánc, 415, `Retry-After`; nyitva maradt: `no-floating-promises` és a csak-`parseJsonBody` szabály, lásd lent) (forrás: `docs/handoff/M0-T5a-security.md`, `M0-T5a-reviewer.md`):
  - T5: `AbortError` ne logolódjon error szinten; a `cause`-lánc bejárása `SyntaxError`-ra; csak a `parseJsonBody` olvashat törzset; nem-JSON content-type elutasítása 415-tel vagy CSRF-fel lefedve; a rate limiter állítson `Retry-After`-t; `no-floating-promises` megfontolása; a teljes hibakód-lista leírása a T5 előtt.
  - T9: Bun `maxRequestBodySize`.
  - M1: útvonalankénti törzs-limit az import/export végpontokra.
  - M3 előtt: megmaradt redakciós hézagok (többes számok, `*_ROTATED`/`*_LEGACY`, `passcode`/`otpCode`/`pinCode`, `session_id`, `SMTPPASS`); a duplikált redakciós tesztek összevonása.
- **M0-T7 halasztott pontok** (a T8-ra szóló részük LEZÁRVA a T8-ban; az M1-es pontok nyitottak) (forrás: `docs/handoff/M0-T7-reviewer.md`):
  - T8: az api-kliens a nem SPEC-formátumú, nem JSON hibákat (pl. proxy 503) tipizált hibává alakítsa, unit teszttel; `./health` alútvonal-export a `@agent-studio/shared`-ben; `inheritAttrs: false` + `v-bind="$attrs"` a mezőkomponenseken (`Input`, `Select`, `Textarea`); `.data` a `.gitignore`-ba.
  - M1 (az első Modalt használó feladat elé): Modal fókuszcsapda és háttér-görgetés tiltása; DOM komponensesztek (happy-dom + `@vue/test-utils`), a statikus Modal/Tabs ellenőrzések cseréje.

- **M0-T5 halasztott pontok** (forrás: `docs/handoff/M0-T5-security.md`, `M0-T5-reviewer.md`, `M0-T5-tester.md`, `M0-T5-developer.md`):
  - **T9, kötelező (LEZÁRVA a T9-ben; a kézi böngészős végigkattintás az emberre vár, lásd lent):**
    - Host allowlist az api-ban (`ALLOWED_HOSTS`) és a Caddyben DNS rebinding ellen (`M0-T5-security.md` 1. találat, `M0-T8-security.md` L4);
    - biztonsági fejlécek a Caddyfile-ban: CSP, `frame-ancestors`, nosniff, Referrer-Policy (T8 L3);
    - a hash ellenőrzése indításkor (egy hibás argon2 hash minden loginra 500-at ad);
    - `SESSION_SECRET` generáló parancs a `.env.example`-ben;
    - a session visszavonásának dokumentálása jelszócserénél;
    - a `hash-password` promptos használatának ajánlása a pipe helyett;
    - kézi TTY-prompt ellenőrzés;
    - Compose `$`-kezelés ellenőrzése;
    - T9 kézi böngészős end-to-end (DOM-viselkedés).
  - **T9 előtt (kis lint feladat):** `no-floating-promises`; szabály, hogy csak a `parseJsonBody` olvashat törzset. KÉSZ (`feat/pre-m1-hardening`).
  - **Kis követő feladat** (a pre-m1-hardening KÉSZ pontjai jelölve; a maradék nyitott):
    - KÉSZ: health kérés timeout és abort leállításkor (T8 L1);
    - KÉSZ: `aria-live` login hiba (T8 reviewer 1.);
    - KÉSZ: "api nem elérhető" üzenet a `/login`-on (a JSON 503 esete nyitott, lásd lent);
    - KÉSZ: a T8 `TODO(T5)` auth-másolat: a `utils/` guard teszt miatt a másolat marad, magyarázó kommenttel és fordítási idejű szerződés-teszttel;
    - KÉSZ: az `apiError` `code` típusa `ApiErrorCode`;
    - NYITOTT: ADR 0007 kiegészítés a kézi CSRF-ellenőrzésről és a fejléc nélküli/scheme szabályokról;
    - NYITOTT: szigorú `loginExpiresAt` az api-ban.
  - **M1:**
    - periodikus session-újraellenőrzés a UI-ban (T8 L2);
    - a kliensenkénti rate limit felülvizsgálata a T9 után;
    - a WebSocket upgrade-nek saját Origin- és session-ellenőrzés kell.
  - **M2 előtt:** a cookie port-szétválasztása (`__Host-`, dedikált host vagy rövidebb élettartam).

- **M0-T3 halasztott pontok** (forrás: `docs/handoff/M0-T3-reviewer.md`, `M0-T3-security.md`):
  - **T9 (LEZÁRVA, kivéve: nem-superuser szerepkör és digest-rögzítés, lásd M1):**
    - migrátor advisory lock;
    - a kézi `agent_studio_test` létrehozás dokumentálása meglévő volume-on (az init script csak üres volume-on fut);
    - `POSTGRES_PASSWORD` szinkron, vagy a `DATABASE_URL` összeállítása a compose-ban;
    - `dev-setup` jegyzet: kitöltött `.env` mellett a sima `bun test` is futtatja a DB teszteket;
    - nem-superuser app szerepkör (vagy M1);
    - a postgres image digest rögzítése.
  - **Kis követő feladat:** KÉSZ (`feat/pre-m1-hardening`)
    - a teszt-DB URL védelme elutasítja a `database`/`db`/`user`/`options` query paramétereket és a `_test` nevű fejlesztői DB-t;
    - a `client.ts` dekódolási kommentje javítva.
  - **M1:**
    - stage törlés elutasítása 409-cel, ha van execution; mentéskor soha ne törlés + újra-beszúrás;
    - run nélküli job: no-op;
    - a törlő API kezelje a pending jobokat;
    - a `WORKSPACE_ROOTS` elválasztójának eldöntése.

- **M0-T9 halasztott pontok** (forrás: `docs/handoff/M0-T9-security.md`, `M0-T9-reviewer.md`, `M0-T9-developer.md`):
  - **Kis követő feladat, M1 előtt:** KÉSZ (`feat/pre-m1-hardening`; a 20 s / 25 s eltérés lent újra nyitva)
    - host middleware: érvénytelen port vagy hiányzó Host esetén a `new URL` kivételt dob (500 és log-áradat); try/catch -> 403 és nyers-socket teszt (T9 security L1);
    - az api mindig engedje a literális loopback IP-ket;
    - `no-floating-promises` lint;
    - csak-`parseJsonBody` lint szabály;
    - a UI 5 s-enként pollol (a runner-kiesés legrosszabb esetben kb. 25 s alatt derül ki, ismert eltérés a terv 15 s-ától; a `dev-setup` kb. 20 s-ot ír, egységesítendő);
    - `dev-setup` jegyzet: kitöltött `.env` mellett a sima `bun test` futtatja és csonkolja a teszt-DB-t.
  - **M1:**
    - nem-superuser DB szerepkör;
    - image-ek rögzítése digesttel (T9 security L2);
    - a compose hálózatok szétválasztása edge és backend részre (L3);
    - a `.dockerignore` allowlist szűkítése (L4);
    - `CHANGE_ME` helyett üres értékek az `.env.example`-ben;
    - cookie port-szétválasztás jegyzet;
    - eldöntendő, mit mutat a `/health` bejelentkezés nélkül;
    - opcionális COOP/CORP/Permissions-Policy fejlécek;
    - `USER` a web image-ben;
    - időkorlát a migrációs lockra.
  - **Az ember:** kézi böngészős végigkattintás a `http://localhost:8080` címen (login, állapotkártya, runner-leállt üzenet).

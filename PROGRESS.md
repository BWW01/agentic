# PROGRESS

## Aktuális mérföldkő
M0 – Váz (tervezve: `docs/plan/M0.md`, T1–T9 + T1b, T1c; megvalósítás folyamatban)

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

## Folyamatban
- (nincs)

## Következő feladat
- Következő: T5 és T8 (ember jóváhagy). Utána T9.
- A T3 (`feat/db-bootstrap`, védett fájlok) az ember séma-döntéseire vár.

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
  - T5: a nyers session/CSRF token ne kerüljön logba (különösen `sid`/`csrf` néven).
- **T5 kötelező** (forrás: `docs/handoff/M0-T4-security.md`, `M0-T4-reviewer.md`):
  - 2. találat (kemény követelmény): hibás JSON -> 400 a parser üzenetének logolása nélkül; `HTTPException` a saját státusza szerint leképezve (csrf 403, 429); body méretkorlát.
  - 3. találat: csak a kérés-validáció adhat 400-at.
  - 8. találat: process-szintű unhandled error handler.
- **T3 jegyzet:** `API_HOST` kerüljön a `.env.example`-be, és futtatandó a `test:db`.
- **T9 jegyzet:** compose-ban `API_HOST=0.0.0.0` a port publikálása nélkül; healthcheck timeout > 3 s; `/health` pool/`statement_timeout` keményítés (6. találat).
- **M0-T6 halasztott biztonsági pontok** (forrás: `docs/handoff/M0-T6-security.md`):
  - T9: a runner SIGTERM-je `bun --filter`-en át nem jut el hozzá; a gyökér script hívja közvetlenül a runnert.
  - T9: az exec stdout-olvasását nem köti a timeout, ha egy unoka-folyamat tartja a pipe-ot.
  - M3, az első SDK-session előtt: a gyerekfolyamat env allowlistje; `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL` és `CLAUDE_CODE_USE_*` eltávolítása (SPEC 7.5 módosítás és ADR kell); rögzített cwd; abszolút `claude` útvonal; process-group kill.
  - T8 vagy api feladat: szigorú `loginExpiresAt`/`authMethod` validáció az api-ban.
- **M0-T5a halasztott pontok** (forrás: `docs/handoff/M0-T5a-security.md`, `M0-T5a-reviewer.md`):
  - T5: `AbortError` ne logolódjon error szinten; a `cause`-lánc bejárása `SyntaxError`-ra; csak a `parseJsonBody` olvashat törzset; nem-JSON content-type elutasítása 415-tel vagy CSRF-fel lefedve; a rate limiter állítson `Retry-After`-t; `no-floating-promises` megfontolása; a teljes hibakód-lista leírása a T5 előtt.
  - T9: Bun `maxRequestBodySize`.
  - M1: útvonalankénti törzs-limit az import/export végpontokra.
  - M3 előtt: megmaradt redakciós hézagok (többes számok, `*_ROTATED`/`*_LEGACY`, `passcode`/`otpCode`/`pinCode`, `session_id`, `SMTPPASS`); a duplikált redakciós tesztek összevonása.
- **M0-T7 halasztott pontok** (forrás: `docs/handoff/M0-T7-reviewer.md`):
  - T8: az api-kliens a nem SPEC-formátumú, nem JSON hibákat (pl. proxy 503) tipizált hibává alakítsa, unit teszttel; `./health` alútvonal-export a `@agent-studio/shared`-ben; `inheritAttrs: false` + `v-bind="$attrs"` a mezőkomponenseken (`Input`, `Select`, `Textarea`); `.data` a `.gitignore`-ba.
  - M1 (az első Modalt használó feladat elé): Modal fókuszcsapda és háttér-görgetés tiltása; DOM komponensesztek (happy-dom + `@vue/test-utils`), a statikus Modal/Tabs ellenőrzések cseréje.

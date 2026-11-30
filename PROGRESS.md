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

## Folyamatban
- M0-T4 API váz és `/health` (`feat/api-health`): developer kész (`docs/handoff/M0-T4-developer.md`), tester APPROVE (`docs/handoff/M0-T4-tester.md`, 4 QA-teszt, 3 Low/Info észrevétel), review-ra vár (reviewer + security-reviewer). Benne a T1c security 2. találatának (`msgPrefix`) javítása. Nyitott kérdések a handoffban (backtick a `not_logged_in` üzenetben, `HTTPException` leképezés a T5-ben, stale runner melletti `claudeAuth`).

## Következő feladat
- Következő: T4 review, majd T5. Sorrend: T5 → T6 → T7 → T8 → T9 (ember jóváhagy)
- A T3 (`feat/db-bootstrap`, védett fájlok) a T2 után bármikor jöhet, emberi jóváhagyással.

## Blokkolók / nyitott kérdések
- Az emberi döntések megszülettek (2026-11-30, lásd `docs/plan/M0.md` vége).
- A Docker nem érhető el a WSL-ben: a T3 DB-s ellenőrzéséhez és a T9-hez kell.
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

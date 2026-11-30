# PROGRESS

## Aktuális mérföldkő
M0 – Váz (tervezve: `docs/plan/M0.md`, T1–T9 + T1b, T1c; megvalósítás folyamatban)

## Kész
- Döntések: Tailwind (ADR 0001), runner a hoston + előfizetéses mód alapértelmezetten (ADR 0002), automatikus integráció az integrator agenttel (ADR 0004, felváltja a 0003-at)
- M0 terv + ADR 0005 (health a runner heartbeatből), 0006 (tesztek élő DB nélkül), 0007 (session auth, same-origin), 0008 (postgres.js driver, teljes első séma)
- M0-T1 Monorepo váz (`feat/monorepo-scaffold`): merge-elve, merge commit: 57ed9e8
- M0-T1b Logger redakció megerősítése (`feat/logger-redaction-hardening`): merge-elve, merge commit: 79f3a46
- M0-T2 Drizzle séma, kliens, enum konstansok (`feat/db-schema`): merge-elve, merge commit: 5925e6d. Nyitott kérdések: FK `ON DELETE`, nullability, `workflows` 1:1, slug-regex (`docs/handoff/M0-T2-developer.md`)

## Folyamatban
- M0-T1c Redakciós utómunka (`feat/redaction-followups`): fejlesztés kész, QA lefutott (`docs/handoff/M0-T1c-tester.md`, VERDICT: APPROVE, csak alacsony súlyú maradék rések), security-reviewra vár

## Következő feladat
- Sorrend: T1c (review) → T4 → T5 → T6 → T7 → T8 → T9 (ember jóváhagy)
- A T3 (`feat/db-bootstrap`, védett fájlok) a T2 után bármikor jöhet, emberi jóváhagyással.

## Blokkolók / nyitott kérdések
- Az emberi döntések megszülettek (2026-11-30, lásd `docs/plan/M0.md` vége).
- A Docker nem érhető el a WSL-ben: a T3 DB-s ellenőrzéséhez és a T9-hez kell.
- **M3 tervezéskor kötelező** (forrás: `docs/handoff/M0-T1b-security.md` 2. és 5., `docs/handoff/M0-T1b-reviewer.md` 1–3.):
  - a redaktor (`packages/shared/src/redact.ts`) legyen fail-closed a nem plain objektumokra (osztálypéldány, `toJSON`, Error, Buffer);
  - szabad szövegű titok-minták felismerése (`KEY=value`/`key: value` érzékeny kulcsnevekre, `Bearer …`, `.env`-tartalom a tool-kimenetben);
  - a `redactUrl` paraméterkezelése (értékfüggő kulcsok, pl. `*tokens`, `commit_hash` URL-paraméterként) és az `urls`/`uris`-szerű tömbök egységes URL-redakciója.

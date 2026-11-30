# PROGRESS

## Aktuális mérföldkő
M0 – Váz (tervezve: `docs/plan/M0.md`, 9 feladat T1–T9; megvalósítás folyamatban)

## Kész
- Döntések: Tailwind (ADR 0001), runner a hoston + előfizetéses mód alapértelmezetten (ADR 0002), automatikus integráció az integrator agenttel (ADR 0004, felváltja a 0003-at)
- M0 terv + ADR 0005 (health a runner heartbeatből), 0006 (tesztek élő DB nélkül), 0007 (session auth, same-origin), 0008 (postgres.js driver, teljes első séma)
- M0-T1 Monorepo váz (`feat/monorepo-scaffold`): merge-elve, merge commit: 57ed9e8

## Folyamatban
- M0-T1b Logger redakció megerősítése (`feat/logger-redaction-hardening`): tester 1. kör: CHANGES_REQUESTED; a 2. körös javítás kész (`docs/handoff/M0-T1b-developer.md`, `## 2. kör`), újratesztelésre vár, utána reviewer + security-reviewer

## Következő feladat
- T2 `feat/db-schema` (a T1b után)

## Blokkolók / nyitott kérdések
- Az emberi döntések megszülettek (2026-11-30, lásd `docs/plan/M0.md` vége).
- A Docker nem érhető el a WSL-ben: a T3 DB-s ellenőrzéséhez és a T9-hez kell.

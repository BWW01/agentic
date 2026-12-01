# M0-T6 – integrator

Státusz: MERGED

## Összefoglaló
M0-T6 (runner heartbeat, `claude auth status` ellenőrzés, subscription env) merge-elve a `main`-be.

## Mit csináltam
- Előfeltételek: tester, reviewer (Átnézett commit: 8c3c2de) és security (8c3c2de) `VERDICT: APPROVE`; védett fájl nincs; kódrész 1464 sor (< 1500, lockfile és docs nélkül); `MAIN` és `WT` tiszta; `origin/main` őse a `main`-nek.
- Rebase `main`-re: konfliktus nélkül. `bun install --frozen-lockfile`, `bun test` (931 pass, 3 todo), lint, typecheck: zöld.
- Merge-kapu:
  - Nincs jóváhagyás utáni kód: OK (`range-diff` 0dbdf2d és 8c3c2de `=`, csak docs commit jött utána).
  - Teszt nem gyengült: OK (egyetlen találat a `describe.skipIf(!TEST_DATABASE_URL)` az integrációs teszten, indokolva a developer handoffban, ADR 0006 mintája).
  - Nincs titok: OK.
  - Nincs nem odavaló fájl: OK.
  - Scope: OK (`apps/runner/**`, gyökér `package.json`, `bun.lock`).

## Nyitott kérdések / kockázatok
- A security halasztott pontjai a `PROGRESS.md` blokkolói között (T9, M3, T8).

## Következő lépésnek
- T7 (`feat/web-shell`): a gyökér `package.json`/`bun.lock` ütközhet.

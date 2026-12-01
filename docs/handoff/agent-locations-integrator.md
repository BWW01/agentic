# agent-locations – integrator

Státusz: MERGED

## Összefoglaló
Szabály-változás (`CLAUDE.md`, `.claude/agents/{reviewer,security-reviewer,tester}.md`): a worktree-helyek és az orchestrator push feltételei. Kód nincs.

## Mit csináltam
- Előfeltételek: reviewer `VERDICT: APPROVE` (Átnézett commit: 9faf74e), security/tester nem kell (csak szabályok), védett fájl nincs, diff 42+/4- sor, `MAIN` és `WT` tiszta, `origin/main` őse a `main`-nek.
- Rebase `main`-re: már naprakész. `bun install --frozen-lockfile`, `bun test` (864 pass, 3 todo), lint, typecheck: zöld.
- Merge-kapu:
  - Nincs jóváhagyás utáni kód: OK (`range-diff` 9faf74e `=`).
  - Teszt nem gyengült: OK (nincs skip/only/any/disable találat, nincs törölt teszt).
  - Nincs titok: OK.
  - Nincs nem odavaló fájl: OK.
  - Scope: OK (szabályfeladat, a célhoz mérve).

## Nyitott kérdések / kockázatok
- A reviewer nem blokkoló javaslatai (`CLAUDE.md` "vagy a log mást is tartalmaz" pontosítás, ismétlődő bekezdés) későbbi szabálymódosításra várnak.

## Következő lépésnek
- Orchestrator: push csak a teljes sor után.

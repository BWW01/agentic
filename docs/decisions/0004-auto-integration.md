# 0004 – Automatikus integráció (felváltja a 0003-at)

**Státusz:** elfogadva (2026-11-30, a projekt tulajdonosa döntött)

## Kontextus
A tulajdonos nem akar merge-ekkel foglalkozni. A 0003-as döntés (a rendszer csak előkészíti a merge-et, az ember hajtja végre) ezért nem elég.

## Döntés
- Minden git-es workflow végén egy beépített **integrátor lépés** fut (SPEC 7.7). Ha az előfeltételek teljesülnek (minden review APPROVE, nincs nyitott kapu, nem érint védett fájlt, a diff a méretlimit alatt van, rebase után zöldek a tesztek), `--no-ff` merge-et végez a `default_branch`-be.
- A projektenkénti `merge_policy` alapértéke `auto_merge` (lokális merge, push nélkül). `auto_merge_push` választható, `manual` kikapcsolja.
- Az ember utólag ellenőriz (integrációs napló), és egy kattintással visszavonhat (`git revert -m 1`).
- A git műveleteket determinisztikus kód hajtja végre. Az LLM csak a merge commit üzenetét írja, a konfliktust pedig a fejlesztő agent oldja fel, újabb review-val.
- Az AgentStudio saját fejlesztésében ugyanezt a szerepet az `integrator` subagent tölti be.

## Következmények
- Kevesebb emberi beavatkozás. A minőség teljes egészében a tesztek és a független review-k minőségén múlik, ezért a tester és a reviewer szigorúsága kritikus.
- A védett fájlok (migrációk, CI, env, infrastruktúra) mindig emberi döntést igényelnek.
- A `--no-ff` merge és a revert gomb miatt minden automatikus merge egy lépésben visszavonható.
- Push alapértelmezetten nincs, így a távoli repó csak akkor változik, ha a projektnél ezt kifejezetten bekapcsolják.

# M0-T1 – integrator handoff

Státusz: BLOCKED

## Összefoglaló
Az M0 T1 (`feat/monorepo-scaffold`) integrálása megállt: a diff-limit (előfeltétel 5) nem teljesül. Merge nem történt, a main és a branch érintetlen.

## Mit csináltam
1. Ellenőriztem az előfeltételeket. A reviewer, a security és a tester handoff utolsó sora `VERDICT: APPROVE`.
2. Védett fájlt a diff nem érint (`git diff --name-only main...HEAD`).
3. A main-en nincs új commit a branch indulása óta. A munkakönyvtár a kezdéskor tiszta volt.
4. Diffméret `bun.lock` nélkül (`git diff --shortstat main...HEAD -- . ':!bun.lock'`): 30 fájl, 1533 beszúrás, 4 törlés, összesen 1537 sor. A limit 1500 alatti érték, ezért ez túllépi. A beszúrások száma önmagában is 1533.
5. A rebase, a tesztek és a merge nem futott le.

## Nyitott kérdések / kockázatok
- A túllépés nagy része dokumentáció és handoff: `docs/plan/M0.md` 340 sor, ADR-ek és handoffok kb. 330 sor. Kód és teszt kb. 900 sor.
- A szabály szövege csak a lockfile-t zárja ki, így nem értelmezem szélesebben. Az ember döntése kell: (a) a limit számításából a `docs/` is kimarad, vagy (b) a limit egyszeri emelése erre a branchre, vagy (c) a branch szétbontása.

## Következő lépésnek
Az ember döntése után az integrator újrafuttatható. A branch változatlanul merge-kész, ha a döntés (a) vagy (b).

## Második próbálkozás

Státusz: MERGED (a merge commit hash-e a main történetében: `git log --merges -1 main`, a PROGRESS.md is hivatkozza)

1. Az ember döntése (docs/plan/M0.md, Emberi döntések 7.) szerint az 5. előfeltétel kizárja a `docs/`-ot is; a `18c07a7` commit rögzíti. Ez a commit közvetlen emberi döntés átvezetése, nem kódváltozás.
2. Előfeltételek: tester, reviewer, security `VERDICT: APPROVE`; védett fájlt a diff nem érint; diff (`-- . ':!bun.lock' ':!docs/'`): 20 fájl, 856 beszúrás, 4 törlés (< 1500); a munkakönyvtár tiszta.
3. `git rebase main`: a branch naprakész, nem volt konfliktus.
4. `bun install --frozen-lockfile`, `bun test` (102 pass, 0 fail), `bun run lint`, `bun run typecheck`: zöld.
5. `--no-ff` merge a main-be, utána a tesztek újrafuttatva a main-en, majd a branch törlése.

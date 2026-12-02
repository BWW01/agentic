# M1 terv – integrator handoff

Státusz: MERGED

## Összefoglaló
Az `feat/m1-plan` (csak dokumentáció és SPEC `[ADR 001x]` jelölések, kód nincs) rebase-elve (már naprakész), merge-kapu rendben.

## Mit csináltam
- Előfeltételek: reviewer APPROVE (7a1263f50533ab8a83b509b78e3a0c0b8e2fab9a), security APPROVE (ed112b4); tester nem kell; védett fájl nincs; kód-diff 0 sor (SPEC.md 40+/13-); WT és MAIN tiszta; origin/main nem járt előrébb.
- `bun install --frozen-lockfile`, `bun test` (1486 teszt, 0 fail), lint, typecheck zöld a worktree-ben.
- PROGRESS.md frissítve (M1 mérföldkő, 1. hullám, védett T2/T15/T16 jóváhagyásra vár, pre-M1 tételek T-hez rendelve).

## Merge-kapu
- Nincs jóváhagyás utáni kód: OK. A 7a1263f range-diffje `=`; az ed112b4-hez képest a SPEC.md ADR-jelölései (9e9f8b0) jöttek, ezeket a reviewer a 2. és 3. körben átnézte; a security a docs-változásokat nem kódként kezelte (megbízói döntés).
- Teszt nem gyengült: OK (a `skipIf` találatok a terv szövegében lévő jövőbeli DB-tesztekre utalnak; teszt-törlés nincs).
- Nincs titok: OK (az `sk-ant-` találat a terv elutasítási tesztleírása, kamu érték).
- Nincs nem odavaló fájl: OK.
- Scope: OK (docs/ + SPEC.md, a terv céljának megfelelően).

## Nyitott kérdések / kockázatok
A T2, T15, T16 merge-éhez emberi jóváhagyás kell (védett fájlok); a T2 diff-limit-kivétele is.

## Következő lépésnek
1. hullám: T1, T2, T7, T15.

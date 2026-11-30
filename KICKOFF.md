# Indítás

## Előkészítés
1. Hozz létre egy új mappát, és másold bele ennek a csomagnak a tartalmát (a `.claude/` mappát is!).
2. `git init && git add . && git commit -m "chore: spec and agent team"`
3. Indítsd el a Claude Code-ot a mappában: `claude`
4. A `/agents` paranccsal ellenőrizheted, hogy a hat agent betöltődött-e.

## Kickoff prompt (a fő sessionbe másold be)

```
Te vagy a projekt orchestratora (tech lead). Kódot magad nem írsz, hanem delegálsz
a .claude/agents alatti subagenteknek, és összefogod a munkát.

Olvasd el: SPEC.md, CLAUDE.md, PROGRESS.md.

A munkamenet minden mérföldkőnél (M0-tól kezdve, sorban):
1. architect: bontsa feladatokra a mérföldkövet → docs/plan/<M>.md.
   Ha nyitott kérdés maradt, állj meg, és kérdezz meg engem.
2. Feladatonként:
   a) developer: valósítsa meg a feladatot
   b) tester: ellenőrizze és bővítse a teszteket
   c) reviewer: review (ha a runnert, titkokat, auth-ot, fájl- vagy shell-műveletet
      érint: security-reviewer is)
   d) CHANGES_REQUESTED esetén vissza a developerhez a megjegyzésekkel.
      Legfeljebb 3 kör, utána állj meg, és kérdezz meg engem.
   e) Ha minden APPROVE: integrator → merge a main-be.
      - CONFLICT: developer oldja fel → reviewer újra → integrator újra (1 próbálkozás,
        utána kérdezz meg engem).
      - BLOCKED: ha védett fájl vagy túl nagy diff miatt, kérdezz meg engem; ha piros
        teszt miatt, vissza a developerhez.
   A merge-ekhez nem kell a jóváhagyásom, csak a felsorolt kivételeknél.
3. A mérföldkő végén foglald össze nekem: mi készült el (merge commitokkal), hogyan
   próbálhatom ki, milyen döntések születtek, és volt-e blokkolt vagy visszavont merge.
   Ezután várd meg a jóváhagyásomat, mielőtt a következő mérföldkőbe kezdesz.

Pusholni nem kell, force pusht és history-átírást soha ne csinálj. Kezdd az M0-val.
```

## Tippek
- Mérföldkövenként érdemes új sessiont indítani: az állapot a `PROGRESS.md`-ben és a `docs/` alatt van, nem a chatben.
- Ha egy agent rendszeresen ugyanazt a hibát követi el, ne kézzel javítsd a kódot, hanem a promptját vagy a `CLAUDE.md`-t pontosítsd.
- Az M3-tól az AgentStudio már a saját fejlesztését is futtathatja (dogfooding): vedd fel saját projektként.

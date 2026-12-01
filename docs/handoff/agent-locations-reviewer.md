Átnézett commit: 9faf74ed67f6b48ea0d3236ff564602598c4c950

# agent-locations – reviewer

## Összefoglaló
A branch (1 commit, 4 fájl, +7/−4 sor) átveszi a két korábbi nem blokkoló javaslatot. Az `integrator-gate-reviewer.md` utolsó körének 1. pontja: a reviewer, a security-reviewer és a tester explicit worktree- és branchnevet használ. Az `orchestrator-push-reviewer.md` 1. és 2. pontja: az orchestrator csak sikeres, zölden tesztelt merge után pusholhat, `git -C` alakú parancsokkal és `log origin/main..main` átnézéssel. A változás csak szigorít, egyetlen tiltást sem gyengít, és összhangban van a `CLAUDE.md`-vel, az `integrator.md`-vel és a `developer.md`-vel. Blokkoló probléma nincs.

## Mit csináltam
- Átnéztem a `git -C <wt> diff main...feat/agent-locations` és a `log main..feat/agent-locations` kimenetét, valamint a teljes `tester.md`-t, `integrator.md`-t és `developer.md`-t.
- Összevetettem a korábbi javaslatokkal (`docs/handoff/integrator-gate-reviewer.md:145`, `docs/handoff/orchestrator-push-reviewer.md:23-24`). Az 1. pont teljesen, az orchestrator-push 1. és 2. pontja lényegében teljesült (lásd a nem blokkoló 2. pontot).
- Összhang:
  - `CLAUDE.md:22-23`: a tester-szabály („`main`-re soha ne commitolj”, a `PROGRESS.md`-t ne szerkeszd) ugyanazt mondja, mint a `developer.md:25`.
  - `integrator.md` 0. szakasz: a `git -C`, a „`HEAD` helyett branchnév” és a `worktree list` ugyanaz a minta.
  - `integrator.md` 2.9: sikertelen push után az integrator `BLOCKED`-ot jelent, a merge és a 2.7-es zöld tesztek után. Az orchestrator új feltétele pontosan erre az esetre illik.
  - `reviewer.md:23` (csak olvasás, nem commitol, nem vált branchet) és `reviewer.md:27` (`git rev-parse <branch>`) nem ütközik az új bemenet-sorral.
- Tiltások: a `CLAUDE.md:24` régi feltételei (fetch, `--is-ancestor`, force nélkül, hiba esetén nincs pull vagy rebase, szólni kell az embernek; force push és history-átírás tilos) mind megmaradtak. Új feltétel is került bele (sikeres merge, zöld `main`-teszt jelentve, a log átnézése), lazítás nem. A `grep` szerint az agentfájlokban és a `CLAUDE.md`-ben nem maradt `main...HEAD` hivatkozás.
- A magyar szöveg érthető és egyértelmű. A három agentfájlban ugyanaz a bekezdés szerepel, ami következetes.
- `bun run lint`: zöld (eslint + prettier). `bun test` és `bun run typecheck`: nem futtattam, mert a diff csak Markdown-fájlokat érint, kódot nem.

## Nyitott kérdések / kockázatok
Nem blokkoló javaslatok:
1. **`CLAUDE.md:24`, mi számít „nem sikerül”-nek a log átnézésénél.** A „ha bármelyik nem sikerül” a parancsokra jól illik. A `log origin/main..main` viszont mindig „sikerül”, akkor is, ha nem csak jóváhagyott merge-et mutat. Egyértelműbb lenne így: „ha bármelyik nem sikerül, vagy a log mást is tartalmaz”. A zárójeles „(csak a jóváhagyott merge-ek)” a szándékot így is jól közvetíti.
2. **`CLAUDE.md:24`, revert-eset és tiszta `MAIN`.**
   - Ha a 2.7 szerint revert történt, a helyi `main`-en merge és revert ül, és a „zöld teszteket jelentett” feltétel nem teljesül. Az orchestrator ilyenkor nem pusholhat, a következő integrator-futás viszi fel (`integrator.md` 1.7). Ez szigorúbb a korábbi javaslatnál, és biztonságos. Ha szándékos, rendben van.
   - Az előző review 2. pontjából kimaradt, hogy a `MAIN` a `main`-en álljon és tiszta legyen. A pushhoz ez nem szükséges, mert a `push origin main` a refet viszi fel, nem a munkakönyvtárat. Ezért nem blokkoló.
3. **Ismétlődés:** ugyanaz a hosszú bekezdés három agentfájlban szerepel, és a `security-reviewer.md`-ben más a sorrendje (a hely a diff előtt áll). Ha a helyszabály változik, három helyen kell frissíteni. Hosszabb távon elég lehet egy hivatkozás a `CLAUDE.md:23`-ra és egy rövid parancsminta.
4. **`tester.md`:** a „teszteket … commitold” mondat a tester handoffjának commitolását nem említi. A többi szerepnél ez sincs szabályozva, ezért ez nem a branch hibája.

Védett fájl nem változott. A scope csak a két javaslat.

## Következő lépésnek
- Integrator: a merge-kapu szerint mehet. Docs-only változás, védett fájl és kód nem érintett.
- A fenti 1. pontot érdemes egy későbbi kis szabálymódosításban átvenni.

VERDICT: APPROVE

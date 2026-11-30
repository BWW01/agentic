# push-policy – reviewer handoff

## Összefoglaló
A `feat/push-policy` branch (1 commit: `553b671`, 3 Markdown-fájl, +5/−3 sor) a 2026-11-30-i emberi döntést (M0 9. döntés) rögzíti: `origin` remote, csak az integrator pushol, csak a `main`-t, sikeres merge és zöld tesztek után, a feature branchek helyben maradnak. A szabályok egymással és a CLAUDE.md többi részével konzisztensek, a lépéssorrend helyes, más agent nem kap push-jogot, a force-push és history-átírás tilalma érintetlen. Blokkoló probléma nincs.

## Mit csináltam
- `git log main..feat/push-policy`, `git diff main...feat/push-policy` (checkout nélkül), valamint `git show feat/push-policy:.claude/agents/integrator.md` a teljes eljárás kontextusáért.
- `git grep -i push feat/push-policy` a `.claude/`, `CLAUDE.md`, `SPEC.md`, `PROGRESS.md`, `docs/plan`, `docs/decisions` alatt: push-jogot csak az integrator kap; a `developer.md:28` továbbra is tiltja a pusht; a többi agentre a CLAUDE.md általános tilalma vonatkozik („A többi agent nem merge-el és nem pusholhat”).
- Lépéssorrend (`integrator.md`, 2. szakasz): 3. teszt rebase után → 4. `--no-ff` merge → 5. újrateszt a `main`-en, piros esetén `git revert -m 1 HEAD` és megállás `BLOCKED` státusszal → 6. branch törlés → 7. `git push origin main`. A revert tehát a push előtt van, és a 5. lépés megállása miatt piros teszt után nincs push. Elutasított push esetén nincs pull/rebase, megállás `BLOCKED` státusszal, és az ember értesítése. Helyes.
- Tilalmak: `integrator.md:46` (`git push --force`, `reset --hard main`, rebase a main-en, history-átírás, `--no-verify`) változatlan; a CLAUDE.md „Force push és history-átírás senkinek nem megengedett” mondata megmaradt. A 7. lépés kifejezetten „force nélkül”.
- Állapot: `origin/main` = `main` = `7503f04`, a branch a `main` csúcsáról indul, a `main` upstreamje `origin`; az első push fast-forward lesz.
- Tesztek: a diff csak Markdown-fájlokat érint, ezért a `bun test` / `lint` / `typecheck` eredményét nem befolyásolja; a branchet nem checkoutoltam (a munkafa a `feat/api-health`-en van, egy másik reviewer használja).
- SPEC: a SPEC 7.7 (`merge_policy`, egyszeri újrapróbálás elutasított pushnál) a termék integrációs lépésére vonatkozik, nem e repó fejlesztési folyamatára; ezért nincs ellentmondás, és ADR sem kell. A döntés rögzítése a `docs/plan/M0.md` döntéslistájában követi a 7. és 8. döntés mintáját.

### Blokkoló problémák
Nincs.

### Nem blokkoló javaslatok
1. `.claude/agents/integrator.md:37`: a „Ha a push elutasítva” tőmondatból hiányzik az ige. Javaslat: „Ha a push nem sikerül (pl. a remote non-fast-forward miatt elutasítja, vagy hálózati/hitelesítési hiba van), …”. Ez nyelvtanilag is jobb, és a nem elutasítás jellegű hibákat (auth, hálózat) is egyértelműen a `BLOCKED` ágra tereli.
2. `.claude/agents/integrator.md:41`: a `MERGED (… és hogy a push sikerült-e)` azt sugallja, hogy sikertelen push mellett is lehet `MERGED` a státusz, a 7. lépés viszont ekkor `BLOCKED`-ot ír elő. Javaslat: „`MERGED` (merge commit hash, push sikeres) / `BLOCKED` (ok; ha a merge lokálisan megtörtént, de a push nem, a merge commit hash-sel)”. A gyakorlatban (lásd `M0-T1c-integrator.md`) a handoff a merge előtt kerül commitba a branchre, így a push eredménye a commitolt handoffba nem kerülhet be; érdemes rögzíteni, hogy ezt az orchestratornak adott visszajelzésben és a következő branch PROGRESS.md-jében kell jelezni (a merge commit hash-hez hasonlóan).
3. `.claude/agents/integrator.md:3`: a frontmatter `description` még csak a merge-et és a branch törlését említi; érdemes kiegészíteni a „majd pusholja a `main`-t az `origin`-ra” részlettel, hogy az orchestrator agent-választása is tükrözze.
4. Elutasított push vagy piros újrateszt (5. lépés, revert) után a lokális `main` előrébb jár az `origin/main`-nél. A következő integrációnál ezt semmi nem ellenőrzi a merge előtt; a 7. lépés ugyan biztonságosan elbukik, de addigra már egy újabb merge is lokálisan megtörtént. Megfontolandó előfeltétel: `git fetch origin`, majd `git merge-base --is-ancestor origin/main main` (az `origin/main` a lokális `main` őse), különben `BLOCKED`. Ízlés és kockázat kérdése; most nem blokkoló.

### Ami jó
- Kicsi, fókuszált, csak a döntéshez tartozó változás, három helyen egybehangzó szöveggel.
- A push a lánc legvégén van, a revert-ág után; elutasításnál a konzervatív „állj meg, ne pullolj” viselkedés a projekt óvatos integrator-szellemét követi.
- A tilalmak listája úgy lett frissítve, hogy a push-engedély szűk (csak `main`, csak a 2.7. lépésben), és a hivatkozás az emberi döntésre visszakereshető.

## Nyitott kérdések / kockázatok
- Hitelesítés: a push a hoston beállított GitHub-hitelesítést használja; ha ez hiányzik, minden integráció a 7. lépésnél `BLOCKED` lesz (lokálisan merge-elt állapottal). Az emberrel érdemes egyszer kipróbáltatni.
- A `feat/api-health` (T4) a merge után rebase-t igényel; mivel a T4 nem érinti ezt a három fájlt, konfliktus nem várható.

## Következő lépésnek
Az integrator merge-elheti a `feat/push-policy` branchet (nincs védett fájl a diffben, a diff 8 sor). Ez az első integráció, amelyben a 7. lépés (push) már érvényes, ha a merge az új szabályok szerint történik. Az 1–3. javaslat egy rövid utókövetési commitban, akár a következő feladat branchén is javítható.

VERDICT: APPROVE

## Újraellenőrzés (4699a81)

Ellenőrizve: `git show 4699a81 -- .claude/agents/integrator.md`. Az 1–3. javaslat rendben van: a 7. lépés most a hálózati és hitelesítési hibát is a `BLOCKED` ágra tereli („a merge helyben megmarad”), a `MERGED`/`BLOCKED` státusz egyértelmű, a `description` már említi a pusht. A `git fetch origin` csak a remote-tracking refeket frissíti, így nem ütközik a „ne pullolj” tilalommal.

### Blokkoló probléma
1. `.claude/agents/integrator.md:20` (új 7. előfeltétel): a szöveg és a parancs mást állít. A `git merge-base --is-ancestor origin/main main` akkor sikeres, ha az `origin/main` a lokális `main` őse. Ez kiszűri, ha a remote előrébb jár vagy elágazott, de **nem** szűri ki az „elmaradt pusht”: ha a lokális `main` előrébb jár egy korábbi, sikertelen push vagy egy 2.5-ös revert miatt, a parancs ugyanúgy sikeres. Ugyanabból a szabályból így két eltérő viselkedés következhet: aki a szöveget követi, az megáll `BLOCKED` státusszal, aki a parancsot, az továbbmegy, és a 7. lépésben a függő commitokat is felpusholja. A szabálynak egyértelműnek kell lennie. Javasolt irány (az egyiket kell választani):
   - **a)** (egyszerűbb, javasolt) a „és nincs elmaradt push” rész törlése, és egy mondat arról, hogy egy korábban fel nem pusholt merge vagy revert a 2.7. lépésben fast-forwardként felmegy. Ez biztonságos: csak a `main` megy fel, force nélkül, és a 2.5. lépés újratesztje már az összevont `main`-en fut;
   - **b)** ha az elmaradt pusht is meg kell fogni, akkor az ellenőrzés legyen egyenlőség: `git rev-parse main` = `git rev-parse origin/main`. Ilyenkor a függő commitokat az embernek kell felpusholnia.

### Nem blokkoló
2. `integrator.md:20`: ha maga a `git fetch origin` hibázik (hálózat, auth), az összehasonlítás egy elavult `origin/main`-nel fut. Érdemes kiírni: „ha a fetch nem sikerül, `BLOCKED`”.
3. `integrator.md:43–45`: az új sor szerint a merge hash a következő branchen kerül a `PROGRESS.md`-be, két sorral lejjebb viszont „Frissítsd a `PROGRESS.md`-t (Kész szekció: feladat + merge commit hash)” áll. Javaslat: „feladat; a hash-t a következő feladat branche rögzíti”.

VERDICT: CHANGES_REQUESTED

## Újraellenőrzés (2b02e96)

Ellenőrizve: `git show 2b02e96 -- .claude/agents/integrator.md` és a teljes `integrator.md` a branchen.
- Az előző 1. blokkoló probléma megoldva (a) irány szerint: a 7. előfeltétel szövege („a remote `main` nem járt a helyi elé”) most pontosan azt állítja, amit a `git merge-base --is-ancestor origin/main main` ellenőriz. Kifejezetten engedi, hogy a helyi `main` előrébb járjon, és ezt a 2.7. lépés fast-forwardként viszi fel. Ez biztonságos: csak a `main` megy fel, force nélkül, és a 2.5. lépés újratesztje az összevont `main`-en fut.
- A 2. nem blokkoló javaslat megoldva: a `git fetch origin` sikertelensége is `BLOCKED`.
- A 3. nem blokkoló javaslat megoldva: a `PROGRESS.md` a feladatot hash nélkül kapja, a hash-t a következő branch vezeti át. Ez megegyezik a T1c óta követett gyakorlattal, és a Kimenet szekció már nem mond ellent önmagának.
- A tiltások (`integrator.md`, Tiltások) és a CLAUDE.md push/force-push szabályai változatlanok. Más agent nem kapott push-jogot.

Apró, nem blokkoló megjegyzés: a 7. előfeltétel zárójeles mondata csak a „korábbi sikertelen push” esetét nevezi meg. A 2.5-ös revert után fel nem pusholt merge és revert commit ugyanígy előrébb hozza a helyi `main`-t, és ugyanígy rendben van. Egy „pl.” vagy „(sikertelen push vagy 2.5-ös revert után)” pontosítaná, de a szabály enélkül is egyértelmű, mert a parancs és a szöveg most egyezik.

VERDICT: APPROVE

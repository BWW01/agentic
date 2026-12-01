Átnézett commit: 5705872b5821b43b77aaff26ac088efc448fa771

# model-providers – DeepInfra-modellek (ADR 0011) – reviewer

Branch: `feat/model-providers`. Csak dokumentáció: `SPEC.md`, `docs/decisions/0011-model-providers-deepinfra.md`, `docs/handoff/model-providers-architect.md`.

## Összefoglaló
A terv alapvetően jó. Egy motor marad, a SPEC 2.3 nem sérül, az `ANTHROPIC_BASE_URL` kódbeli konstans, és a `deepinfra` mód a credentialben és a config könyvtárban is elkülönül. A SPEC minden változása `[ADR 0011]` jelölést kapott, az M0 változatlan, és a branch konfliktus nélkül merge-elhető a mostani `main`-re (`git merge-tree`: tiszta). Két dolgot kell javítani merge előtt. Az ADR státusza még „javasolt”, pedig a SPEC már elfogadottként hivatkozik rá. Az ADR és az M3-MP5 azt is állítja, hogy lezárja a T6 security 1. találatát, de az allowlist csak az SDK gyerekfolyamatára vonatkozik, a done-check és az integrációs parancsokra nem.

## Mit csináltam
- Átnéztem a `git diff main...feat/model-providers` és a `git log main..feat/model-providers` kimenetét (4 commit, 3 fájl).
- Összevetettem a változásokat ezekkel:
  - a `SPEC.md` teljes 4.1, 5.x, 6., 7.x, 8.1, 9., 10. és 12. fejezete;
  - a `CLAUDE.md`;
  - az ADR 0002, 0005, 0008, 0009, 0010 (a 0010 csak a `main`-en van, a branch alapja előtte van);
  - a `docs/handoff/M0-T6-security.md`;
  - a `main` kódja: `packages/db/src/constants.ts`, `packages/db/migrations/0000_init.sql` (az enum neve `auth_mode`), `apps/runner/src/subscription-env.ts`, `apps/api/src/health/evaluate.ts`.
- A diff-limitet a `docs/plan/M0.md` és az `M0-T3-integrator.md` alapján néztem: a generált migráció és a `docs/` nem számít bele.
- Kódot nem futtattam (csak dokumentációs a változás). A `bun test`, a lint és a typecheck eredményére ez a diff nincs hatással.
- **A hivatkozott URL-eket nem ellenőriztem**, mert nincs webes eszközöm. Csak a belső konzisztenciát és a meglévő döntésekhez való illeszkedést néztem. Ahol a saját emlékezetem eltér az ADR állításától, azt alább jeleztem.

## Blokkoló problémák
1. **Az ADR státusza „javasolt”, a SPEC viszont már elfogadottként hivatkozik rá.**
   - Hely: `docs/decisions/0011-model-providers-deepinfra.md:3`.
   - A SPEC 13. fejezetének 4. pontja és minden `[ADR 0011]` jelölés eldöntött szabályként írja le a tartalmat. Merge után a `main`-en az igazság forrása (SPEC) egy el nem fogadott ADR-re épülne.
   - Az emberi döntések a 298–301. sorban rögzítve vannak, de nem derül ki belőlük, ki fogadta el az ADR-t. Két nyitott pontot sem zárnak le:
     - a „setup” értelmezésének megerősítése (9–13. sor: „Ha az ember mást értett rajta, ezt az ADR-t újra kell nyitni”);
     - a spike költségkerete és végrehajtója (architect handoff, 2. nyitott kérdés).
   - Javasolt irány:
     - a státuszsor legyen az ADR 0010 mintájára például „elfogadva (2026-12-01, orchestrator az ember delegálásával; a `deepinfra` mód élesítése az M3-MP0 kapun múlik)”;
     - a „Emberi döntések” rész rögzítse, hogy a setup-értelmezést megerősítették (vagy ki erősítette meg);
     - a spike keretét és végrehajtóját vagy rögzítse, vagy tegye kifejezetten nyitott ponttá az M3-tervezőnek.

2. **A T6 security 1. találatának lezárását az ADR túlállítja: a done-check és a git parancsok továbbra is a runner teljes env-jét kapnák.**
   - Hely: `docs/decisions/0011-model-providers-deepinfra.md:170` (az 5. pont címe), `:259` (M3-MP5: „a T6 security 1., 2., 5. és 6. pontjának lezárása”), `:269` (Következmények: „Ez a T6 security 1–2. találatát is lezárja”). A SPEC-ben: `SPEC.md:377` és `:412` (csak az SDK `env`-jéről szól).
   - A T6 1. találata a runner minden gyerekfolyamatáról szól, amely agent által befolyásolt kódot futtathat, és amelyben ott van a `MASTER_KEY`, a `DATABASE_URL` és a `SESSION_SECRET`.
   - A SPEC 7.3 szerint a runner maga futtatja a `done_definition` parancsokat (pl. `bun test`) abban a worktree-ben, amelyet az agent épp módosított. A 7.7 3. lépése ugyanezt teszi integráláskor, a git műveletekkel együtt.
   - Ha ezek a runner `process.env`-jét öröklik, egy agent által írt tesztfájl kiolvashatja a `MASTER_KEY`-t (és vele minden tárolt kulcsot), akkor is, ha a `buildEngineEnv` hibátlan. `deepinfra` módban ez a kód ráadásul egy harmadik fél modelljétől jön.
   - Javasolt irány, két lehetőség:
     - **(a)** Az ADR 5. pontja és a SPEC 7.3/7.5 mondja ki, hogy a runner által indított összes gyerekfolyamat (done-check, integrációs git- és check-parancsok, health-ellenőrzés) a bázis-allowlistet kapja (5.a), credential és `ANTHROPIC_*` változó nélkül. Az M3-MP5-ben ehhez egy `buildCommandEnv` vagy azonos bázisfüggvény tartozna.
     - **(b)** Ha ez nem fér a scope-ba, az ADR szűkítse az állítást („a T6 1. találatát az SDK gyerekfolyamatára zárja le”), és vegye fel nyitott M3/M4-előfeltételként a done-check és az integrációs parancsok env-jét.

## Nem blokkoló javaslatok
1. **Ellentmondás a health összesített állapotában.** A `0011:228` szerint „Az összesített `status` szabálya MVP-ben nem változik”, a `:233` szerint viszont az `unreachable` → `degraded`, ami szabályváltozás. Pontosítani kellene, hogy a `claudeAuth`-szabály nem változik. Azt is ki kell mondani, hogy a `not_configured` és az `unknown` (pl. friss runner-indítás) érinti-e az összesített állapotot, és hogy stale heartbeat mellett a `provider_checks` is `unknown`-ná válik-e (mint a `claudeAuth`).
2. **Ismeretlen kontextusméret.** Ha a `contextTokens` `null` (szabad szöveges ID, vagy olyan agent-szintű DeepInfra-ID, amely nincs a térképben), a `CLAUDE_CODE_MAX_CONTEXT_TOKENS` nincs beállítva. Ilyenkor az ADR szerint a Claude Code 1M tokent feltételez (`:69`), és egy 128k-s modellnél a tömörítés nem indulna el időben, hosszú stage-en 400-at kapnánk. Javaslat:
   - konzervatív alapérték (pl. 128000), ha nincs ismert érték;
   - vagy az agent-szerkesztő az agent-szintű ID-hez is mentse a `max_input_tokens`-t.

   Ugyanez a helyzet a `CLAUDE_CODE_MAX_OUTPUT_TOKENS` 32000-es alapértékével (`:70`). Ez kerüljön a spike listájára.
3. **Subagentek és a `.claude/agents/*.md`.** A SPEC 7.2 szerint a workflow összes agentje kiíródik a worktree-be, a saját `model` frontmatterjével. Egy `deepinfra` projektben egy másik workflow-agent teljes `claude-…` ID-je is a fájlba kerül. Hogy ez ne jusson el a DeepInfrához, ahhoz a `CLAUDE_CODE_SUBAGENT_MODEL`-nek elsőbbséget kell kapnia a subagent-frontmatterrel szemben. Úgy emlékszem, a Claude Code dokumentációja szerint így van, de nem ellenőriztem. Javaslat:
   - a spike igazolja ezt;
   - és/vagy a projekt mentésekor (M2-MP4) figyelmeztetés vagy tiltás, ha a workflow bármely agentje nem illik a projekt módjához, ne csak futáskor `paused`.
4. **Alias-osztályozás.** A szabály szerint minden, ami nem `inherit`/`opus`/`sonnet`/`haiku` és nem `claude-` előtagú, DeepInfra-ID. A Claude Code további aliasai (az ADR maga is említi a `FABLE` slotot; ilyen még pl. a `default` és az `opusplan`) így DeepInfra-ID-nek minősülnének. Egy importált Claude Code agent `model: fable`-lel előfizetéses projektben `paused` lenne. Javaslat:
   - legyen egy explicit ismert-alias lista, amely Claude-oldalinak számít;
   - a `claude-` előtag ellenőrzése legyen kis- és nagybetűtől független.
5. **YAML-frontmatter.** A regex megengedi a `null`, `true` és `123` értéket, és ezeket egy YAML-parser nem stringként olvassa vissza. Az M1 agent-md serializerének idéznie kell az ilyen értékeket, vagy a parsernek stringként kell kezelnie a `model`-t. Erre kell unit teszt (SPEC 9: `parse(serialize(agent)) == agent`).
6. **Hiányzó credential (ADR 0010).** A `projects.credential_id` `ON DELETE SET NULL`. Egy `deepinfra` projekt credentialjének törlése után a `buildEngineEnv` hibát dob. Ki kell mondani, hogy ez `paused` állapotot ad, „hiányzó credential” üzenettel, nem `failed`-et. Érdemes megfontolni, hogy a `DELETE /credentials/:id` figyelmeztessen vagy `409`-et adjon, ha a credentialt projekt használja.
7. **429-es üzenet.** A `0011:221` szerint a 429 „ugyanúgy” kezelendő, mint az előfizetési limit, de az „Elérted az előfizetési limitet” szöveg DeepInfránál félrevezető. Saját szöveg kell, pl. „A DeepInfra rate limitet adott.”
8. **`CLAUDE_CONFIG_DIR` előfizetéses módban.** A SPEC 7.5 allowlist-bekezdése (`SPEC.md:412`) nem említi, hogy előfizetéses módban az örökölt `CLAUDE_CONFIG_DIR` megmarad (ADR `:190`). A SPEC alapján dolgozó fejlesztő eldobná, és akkor a health-ellenőrzés és a futás eltérő config könyvtárat látna (ADR 0005 következménye). Egy mondattal pótolandó. A SPEC 7.5 előfizetéses bekezdése (`SPEC.md:402`, „eltávolítjuk az `ANTHROPIC_API_KEY`-t”) is hivatkozhatna az allowlistre.
9. **`settingSources` alapértéke.** Az ADR (`:64`) szerint a [C6] alapján az alapérték „CLI defaults (all sources)”. Az emlékeim szerint az Agent SDK egy korábbi verziója óta az alapérték az, hogy semmilyen settings nem töltődik be. Nem tudtam ellenőrizni. Ha az alapérték az üres lista, akkor a `CLAUDE.md` és a `.claude/agents/` betöltéséhez (SPEC 7.2) kifejezetten a `project` forrás kell, és a `settingSources: []` tartalék (`:214`) ezeket is kikapcsolná. Az M3 SDK-feladata ellenőrizze a dokumentációban.
10. **Spike-lista.** Az architect handoffjának 3. pontja 8 tételt sorol fel, az ADR „NEM igazolt” listája (`:77-84`) csak 7-et. Hiányzik belőle az izolált `CLAUDE_CONFIG_DIR` melletti first-run/onboarding akadály. Az ADR-be is kerüljön be, mert az M3-tervező az ADR-ből dolgozik.
11. **`RUNNER_STATE_DIR` alapértéke.** A `~/.local/state/agent-studio` értéket sem a `bun --env-file`, sem a Node nem bontja ki. Ki kell mondani, hogy a runner maga oldja fel a `~`-t, vagy abszolút útvonalat kell kérni (`SPEC.md:514`).
12. **Feladatbontás és függőségek.**
    - Az M1-MP3 UI-része (az agent-szerkesztő modellmezője) az M1 agent-szerkesztő feladatától függ, ezért nem párhuzamosítható teljesen az M1-MP2-vel (handoff „Következő lépésnek”).
    - Az M1-MP2 tartalmazza az első AES-256-GCM helpert is (a `main`-en még nincs). A CRUD, a UI és a tesztek együtt közel lehetnek az 1500 sorhoz, ezért érdemes előre API- és UI-részre bontani.
    - Az M3-MP6 is széles: runner-check, DB-repository, api `evaluate`, shared séma, UI és hibaleképezés. A hibaleképezés természetesebben az SDK-motor feladatába tartozik.
    - A többi feladat (MP1: kevés kézi kód, a generált migráció nem számít; MP4; MP5) reálisan a limit alatt marad.
13. **Modell-lista robusztusság.** A Zod tételenként szűrjön (egy rossz ID ne okozzon 502-t az egész listára). A 2 MiB-os korlátot a streamelt olvasáson kell mérni, nem a `Content-Length`-ből. A `limit=1000` a lapozást figyelmen kívül hagyja; ezt ki kell mondani.
14. **Publikus `/health`.** A `deepinfra: not_configured` vagy `ok` hitelesítés nélkül elárulja, hogy van-e DeepInfra credential. Ez kevés információ, de a T4 4. kérdése (a publikus részletesség) még nyitott. Ezt a security-reviewer döntse el.
15. **Elavult szöveg.**
    - A T3 már merge-elve van: `0011:21` („most kerül merge-re”) és az architect handoff 9. pontja.
    - Az architect handoffja szerint „A változások nincsenek commitolva”, de már commitolva vannak.
    - Az emberi döntések „Próba-kulcs” pontjában a „csak a runner környezetében használunk” félreérthető, mert a 4. és a 9. pont szerint nincs env-változó a kulcshoz. Pontosabb: „a spike során kézzel, CI-n kívül, a runner gépén; credentialként vagy egy helyi shell-változóban, fájlba nem írva”.
16. **Migráció.** A drizzle migrátor a függő migrációkat egy tranzakcióban futtatja. Ha egy későbbi migráció ugyanabban a futásban használja a `'deepinfra'` értéket (pl. defaultként), friss DB-n elbukik. Érdemes egy mondatban rögzíteni az ADR 8. pontjában.

## Ami jó
- Jó a motorválasztás: az A1 megtartja az `AgentEngine`-t és a SPEC 2.3-at, az A2 költségét és biztonsági felületét pedig reálisan felméri.
- A B1 (az `auth_mode` bővítése és a `credentials.provider`) kizárja az érvénytelen kombinációkat. A kulcselőtag-szabályok (`sk-ant-` tiltva DeepInfránál) megakadályozzák, hogy egy Anthropic-kulcs harmadik félhez kerüljön.
- A modell-feloldás alias + projekt-térkép alapú. Minden slot leképezése zárja ki a dokumentált „unmapped slot → fizetős Claude-hívás” csapdát.
- Az `ANTHROPIC_BASE_URL` csak `ANTHROPIC_AUTH_TOKEN`-nel együtt szerepelhet, és a `.credentials.json`-mentes izolált config könyvtárat a runner ellenőrzi. Ez a dokumentált OAuth-token-szivárgást konkrét, tesztelhető invariánsokkal zárja ki.
- A migráció additív, a védett fájlok jelölve vannak (MP1, MP5 `.env.example`), az M0 érintetlen. Az ADR 0005-, 0008- és 0009-bővítések kifejezetten meg vannak nevezve.
- A „dokumentáció igazolja” és a „spike-nak kell igazolnia” állítások következetesen el vannak választva, és a sikertelen spike-ra van kilépési út.

## Nyitott kérdések / kockázatok
- A hivatalos források (D1–D5, C1–C8) idézeteit nem tudtam ellenőrizni (nincs webes eszköz). Ha a merge előtt fontos, egy webes eszközzel rendelkező agent szúrópróbázza a [C1], [C4] és [C6] hivatkozásokat: a nem támogatott útvonal, a `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST` / `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` és a `settingSources` alapértéke.
- A nem támogatott útvonal kockázatát az ember elfogadta (`0011:300`). Ez nem reviewer-döntés.

## Következő lépésnek
- **Architect / orchestrator:** a 2 blokkoló pont javítása ezen a branchen: az ADR státusza és az emberi döntések kiegészítése; a T6 1. találatának pontos hatóköre (a) vagy (b) szerint, a SPEC 7.3/7.5 szükség szerinti módosításával. Opcionálisan a nem blokkoló 1., 2., 6., 7., 8., 10. és 15. pont, mert ezek egy-két mondatos pontosítások.
- **Reviewer:** újraellenőrzés az új commiton.
- **Integrator:** a branch a `main` előtti bázisról indul (`b89a267`), de konfliktus nélkül merge-elhető. Védett fájl nincs a diffben.

VERDICT: CHANGES_REQUESTED

---

## Újraellenőrzés (7e4ce78)

Átnézett commit: 7e4ce781829c5c6167af66fa8403d10f699939ad

### Összefoglaló
Mindkét blokkoló pont megoldódott.
- Az ADR státusza elfogadott, spike-kapuval. A „setup” értelmezését és a spike kulcskezelését (az ember futtatja, keret, stdin, rotáció) az „Emberi döntések” rész rögzíti.
- Az allowlist a runner minden gyerekfolyamatára vonatkozik (SDK, done-check, integrációs git- és check-parancsok, health). A T6 1. találatának lezárását az ADR pontosan szűkíti: az env-öröklés zárul, a `.env` fájlként olvasható marad, és ezt az ember elfogadta.

A nem blokkoló pontjaim közül szinte mindegyik bekerült. Új blokkoló problémát nem találtam.

### Mit csináltam
- Átnéztem a `git diff 2aa62bf 7e4ce78` kimenetét (`SPEC.md`, ADR 0011, architect handoff), és újraolvastam a teljes ADR-t.
- Ellenőriztem:
  - Az M0 szakasz változatlan.
  - Védett fájl nincs a diffben.
  - A worktree tiszta.
  - A SPEC új szövegei (4.1 `engine_config`, 5.2/5.3 figyelmeztetések, 7.2/7.3/7.5/7.7, 8.1, 9., 10., 12., 13.) mind `[ADR 0011]` jelölést kaptak, és egyeznek az ADR 5–12. pontjával.
- **`settingSources` alapértéke:** a [C9] oldalt most sem tudtam megnyitni, mert nincs webes eszközöm. Elfogadom az architect forrással alátámasztott állítását a saját, ellenőrizetlen emlékezetemmel szemben. A kérdés a terv szempontjából már mellékes: az 5.d minden módban kifejezetten `settingSources: []`-t ad, és erre unit teszt is van. A terv így nem függ az alapértéktől.

### Blokkoló problémák
Nincs.

### Nem blokkoló javaslatok
1. **Pontatlan „ugyanaz” a health-env leírásában** (`0011:236`).
   - A health-parancs a bázis-env-et és az örökölt `CLAUDE_CONFIG_DIR`-t kapja. A `subscription` engine-env ezen felül a `CLAUDE_CODE_*`/`DISABLE_AUTOUPDATER` kapcsolókat is tartalmazza, és az SDK `settingSources: []`-szel fut.
   - A `claude auth status` CLI viszont a user settingset is beolvashatja (pl. egy `~/.claude/settings.json` `env`/`apiKeyHelper`). Ezért a health ritkán eltérő `authMethod`-ot mutathat, mint amit a session ténylegesen használ.
   - Javaslat: „azonos config könyvtár” legyen a megfogalmazás, és az M3-MP5 vagy a spike 5. pontja vegye fel ezt az eltérést.
2. **A tiltott fájlok listája hamis riasztást adhat** (`0011:285`). Ha a Claude Code első futáskor vagy később maga hoz létre `settings.json`-t az izolált config könyvtárban, minden második run `paused` lesz. Javaslat: a spike 13. pontja kifejezetten rögzítse, milyen fájlokat hoz létre a CLI a könyvtárban.
3. **Az M3-MP5 mérete.**
   - A feladat sokat fog össze: három env-builder, SDK-opciók, config-könyvtár-ellenőrzés, `RUNNER_STATE_DIR`, run-snapshot, modell-feloldás, kódolt redakció, a health átállítása, mindez tesztekkel. Ez valószínűleg 1500 sor fölé megy.
   - A `start_run` snapshot a job queue-tól is függ.
   - Javaslat: az M3-tervező előre bontsa két feladatra, például:
     - MP5a: env-builderek, SDK-opciók, config könyvtár;
     - MP5b: feloldás, snapshot, redakció.
4. **A kódolt alakú redakció korlátja** (`0011:315`). A kulcs önálló base64 alakja nem egyezik meg annak a base64-szövegnek a részletével, amely egy hosszabb tartalomba ágyazott kulcsot kódol (pl. `user:kulcs`). A kódolt alakú redakció ezért csak az önállóan kódolt kulcsot fogja meg. Ez nem hiba, de az M3-MP5 tesztjei ne ígérjenek ennél többet.
5. **A `fable` és a `default` leképezése.** Mindkettő a `model_map.default`-ra képeződik (`0011:182`). Ez tudatos és elfogadható döntés; csak az UI-szöveg jelezze, hogy DeepInfra projektben a `fable` nem külön slot.

### Ami jó
- Jó a fail-closed alapállás (`settingSources: []`, `strictMcpConfig`, `CLAUDE_CODE_DISABLE_AUTO_MEMORY`). Lazítani csak tételes spike-bizonyítékkal lehet, szigorítani bizonyíték nélkül is.
- A run-szintű `engine_config` snapshot kizárja, hogy egy futó run adatai a projekt módosítása miatt csendben harmadik félhez kerüljenek.
- A config könyvtárat a runner `lstat`-alapú, symlink-, tulajdonos- és jogosultság-ellenőrzéssel vizsgálja. Hiba esetén nincs automatikus törlés.
- A spike-lista 14 pontja ellenőrizhető, és a kulcskezelési szabályok (stdin, eldobható repó, rotáció, agent nem látja a kulcsot) megfelelnek a `CLAUDE.md` biztonsági szabályainak.
- A host-fájl kockázatot az ember az eredeti döntésével („Csak szélesebb figyelmeztetés”) fogadta el. A UI-szöveg (SPEC 5.2) ezt a teljes terjedelmében kimondja.

### Nyitott kérdések / kockázatok
- A hivatkozott URL-eket továbbra sem ellenőriztem, mert nincs webes eszközöm. A vélemény a belső konzisztenciára épül.
- A `deepinfra` mód nem támogatott útvonal, és a host-fájlok expozíciója emberi döntéssel elfogadott kockázat. Egyik sem reviewer-döntés.

### Következő lépésnek
- **Integrator:** merge a szokásos kapukkal. A diffben nincs védett fájl. A branch konfliktus nélkül merge-elhető a `main`-re. A `PROGRESS.md`-be kerüljön be: az M1-MP1…MP3 az M1-tervbe, az M3-MP0 és az M3-MP5 pedig M3-előfeltételként.
- **M3-tervező:** az 1–3. javaslat, a spike-ban, illetve a feladatbontásban.

VERDICT: APPROVE

# model-providers – DeepInfra-modellek támogatása – architect

Branch: `feat/model-providers` (worktree: `/home/richrd/projects/agent-studio-wt/model-providers`). Csak dokumentáció, kód nincs.

Az első kör az orchestrator által commitolva. Ez a második kör: a reviewer és a security-reviewer `CHANGES_REQUESTED` találatainak javítása, az orchestrator döntései és egy emberi döntés alapján. Ebben a körben csak fájlokat szerkesztettem; a commitot az orchestrator végzi.

## Összefoglaló
**Javaslat:** a DeepInfra-modellek **ugyanazon a Claude Agent SDK-motoron** fussanak, harmadik hitelesítési módként (`auth_mode = deepinfra`), a DeepInfra hivatalos Anthropic-kompatibilis végpontján (`https://api.deepinfra.com/anthropic`). Saját motor nem kell, és a SPEC 2.3 sértetlen marad.

Az ADR 0011 státusza: **elfogadva** (orchestrator, az ember delegálásával). A `deepinfra` mód élesítése az M3-MP0 spike kapuján múlik.

**A második kör fő változásai:**
- **Gyerekfolyamatok env-je:** az allowlist a runner **minden** gyerekfolyamatára vonatkozik: SDK, done-check, integrációs git- és check-parancsok, health. A T6 1. találatának lezárása ennek megfelelően pontosítva: env-öröklés tekintetében zárul, a `.env` fájlként olvasható marad (elfogadott kockázat).
- **SDK-opciók:** `settingSources: []` és `strictMcpConfig: true` **minden módban** (fail-closed). A `CLAUDE.md` a system promptba kerül. Veszteség: az `@import` nem bontódik ki.
- **Host-fájlok kockázata:** emberi döntés: „Csak szélesebb figyelmeztetés”. A projekt-figyelmeztetés kimondja, hogy a runner felhasználója által olvasható bármely fájl (a `~/.claude` és az AgentStudio `.env`-je is) a DeepInfrához kerülhet. Technikai korlátozás nincs, a kockázat kifejezetten elfogadott.
- **Izolált config könyvtár:** minden SDK-hívás előtt ellenőrzött (nem symlink, saját tulajdon, `0700`, nincs credential- vagy settings-fájl).
- **Runner-oldali ellenőrzések:** provider- és `sk-ant-`-ellenőrzés (kis- és nagybetűtől függetlenül), run-szintű snapshot (`runs.engine_config`).
- **Modell-lista:** stream-alapú korlátok, single-flight, tételenkénti validáció.
- **Redakció:** kódolt alakokra is.
- **Spike-lista:** 14 pontra bővült, a kulcskezelési szabályokkal együtt.

## Mit csináltam
### 1. kör
- Kutatás hivatalos forrásokból (DeepInfra: Anthropic- és OpenAI-végpont, tool calling, modell-lista API-k; Claude Code / Agent SDK: gateway, env-változók, hitelesítési sorrend, SDK-opciók).
- Megírtam az ADR 0011-et, a `[ADR 0011]`-jelölt SPEC-módosításokat és ezt a handoffot.

### 2. kör (ez a változat)
- **Elolvastam:** `docs/handoff/model-providers-reviewer.md`, `docs/handoff/model-providers-security.md`, és az ADR orchestrator által hozzáadott "Emberi döntések" részét.
- **Új hivatalos forrás** (az ADR-ben [C9]): https://code.claude.com/docs/en/agent-sdk/claude-code-features. Ezt igazolja:
  - a `settingSources` elhagyása = `["user", "project", "local"]`. A reviewer emléke ("alapból semmi") nem egyezik a mai dokumentációval; az ADR állítása helyes volt, most forrással is alá van támasztva;
  - mit tölt be az egyes forrás;
  - mi töltődik be a `settingSources`-tól függetlenül: `~/.claude.json`, auto memory, claude.ai connectorok.

  Ennek alapján került be a `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` és a `strictMcpConfig: true`.
- **Az aliaslistát ellenőriztem** ([C8]): `default`, `best`, `fable`, `sonnet`, `opus`, `haiku`, `sonnet[1m]`, `opus[1m]`, `opusplan`, valamint az `inherit`.
- **`docs/decisions/0011-model-providers-deepinfra.md`** (teljes átírás, a szerkezet megmaradt):
  - státusz: elfogadva, spike-kapuval;
  - a "NEM igazolt" lista 14 pontos spike-lista: a reviewer onboarding-pontja, a security-reviewer 9 pontja (köztük: credential csak az `api.deepinfra.com`-ra megy), és a context/output limit;
  - 2. pont: a kulcs nem tartalmazhat `sk-ant-`-t (kis- és nagybetűtől függetlenül); a credential nem módosítható; törléskor dialógus, futáskor `paused`;
  - 3. pont: zárt aliaslista és leképezés (`fable`/`default` → default, `best`/`opusplan`/`opus[1m]` → opus, `sonnet[1m]` → sonnet), `/^claude-/i`, YAML-biztos `model`, konzervatív `131072` kontextus-alapérték, mentéskori modell-eltérés figyelmeztetés, a modell-lista korlátai;
  - 5. pont (átstrukturálva):
    - a) bázis-allowlist minden gyerekfolyamatnak;
    - b) parancs-env (done-check; git + `SSH_AUTH_SOCK`; health);
    - c) engine-env (+ `CLAUDE_CODE_DISABLE_AUTO_MEMORY`; `CLAUDE_CONFIG_DIR` megtartása előfizetéses módban);
    - d) SDK-opciók: `settingSources: []`, `strictMcpConfig`, `CLAUDE.md` a promptban, `@import`-veszteség, lazítás csak bizonyítékkal;
    - e) config könyvtár ellenőrzése minden hívás előtt;
    - f) runner-oldali ellenőrzések; bővített invariánsok;
  - 6. pont (új): run-szintű snapshot (`runs.engine_config`);
  - 7. pont: hiányzó credential → `paused`, saját 429-es üzenet, redakció kódolt alakokra és minden csatornára;
  - 8. pont: a `/health`-ellentmondás feloldva. A `claudeAuth` szabálya nem változik, egyetlen új szabály: `unreachable` → `degraded`. A `not_configured` és az `unknown` nem ront, stale heartbeatnél `unknown`;
  - 9. pont: `RUNNER_STATE_DIR` `~/`-kifejtéssel, más relatív útvonal esetén hiba;
  - 10. pont: `runs.engine_config` a migrációban; enum-figyelmeztetés (a `'deepinfra'` értéket egy későbbi migráció sem használhatja ugyanabban a futásban);
  - 11. pont (új): nem kötelező dev-setup ajánlás (külön OS-felhasználó, `.env` a `WORKSPACE_ROOTS`-on kívül), a korlátaival együtt;
  - 12. pont:
    - az MP2 kettébontva (MP2a API + AES helper, MP2b UI);
    - az MP3 függ az M1 agent-szerkesztőtől;
    - az MP5 átnevezve `feat/child-process-env`-re;
    - az MP6 csak health; a hibaleképezés az SDK-motor feladatáé;
    - a spike önálló, az MP5 előtt fut;
    - élesítési kapu: a spike után az ember a kulcsellenőrzéseket a valódi env-builderrel is megismétli;
    - pontosítva, melyik T6-találatot mi zárja le;
  - "Következmények": az adatkezelési kockázat kibővítve a host-fájlokra, kifejezetten elfogadottként; funkcióvesztés (`settingSources: []`) és a done-check env következménye;
  - "Emberi döntések" (az orchestrator részének átdolgozása): elfogadás, a setup-értelmezés megerősítése, a „Csak szélesebb figyelmeztetés” szó szerint, a nem támogatott út, a spike kulcskezelése (az ember futtatja, néhány dolláros keret, költési korlát, stdin, eldobható repó, rotáció, agent nem látja a kulcsot).
- **`SPEC.md`:** minden változás `[ADR 0011]` jelölésű; `grep -n "ADR 0011" SPEC.md` mindet megtalálja. Új vagy módosított jelölt helyek ebben a körben:
  - 4.1: Agent.model (aliaslista, kis- és nagybetű), Run.engine_config (új sor), Credential.provider (nem módosítható, `sk-ant-` bárhol);
  - 5.1: modellmező;
  - 5.2: a bővített host-fájl figyelmeztetés szó szerinti szövege, modell-eltérés figyelmeztetés, `@import`-megjegyzés;
  - 5.3: workflow-mentéskori figyelmeztetés (új jelölés);
  - 5.6: törlés-megerősítés;
  - 6.: `/credentials` és a modell-lista hibakódja;
  - 7.2: a fájlok nem töltődnek be (új jelölés);
  - 7.3: system prompt `CLAUDE.md`-vel, aliasos feloldás, `settingSources`/`strictMcpConfig`, done-check env;
  - 7.5:
    - előfizetéses bekezdés: allowlist-hivatkozás és `CLAUDE_CONFIG_DIR`;
    - `deepinfra`: kontextus-alapérték, hibák;
    - új bekezdések: config könyvtár ellenőrzése, runner-oldali credential-ellenőrzés;
    - a gyerekfolyamat-bekezdés minden folyamatra kiterjesztve;
    - `/health` összesítés;
  - 7.7: integrációs parancsok env-je (új jelölés);
  - 8.1: kódolt alakok és csatornák;
  - 9.: YAML-biztos `model` (új jelölés);
  - 10.: `RUNNER_STATE_DIR` szabály;
  - 12.: M1, M2 és M3 tartalma és elfogadási feltételei;
  - 13.: a 4. döntés.

## Nyitott kérdések / kockázatok
1. **Spike (M3-MP0):** az ember futtatja; a 14 pont eredménye dönt az élesítésről. Ha a tool use vagy a credential-elkülönítés (spike 2–5.) nem igazolható, új ADR kell a saját motorról (SPEC 2.3-módosítással).
2. **Host-fájlok:** kifejezetten elfogadott kockázat, technikai korlátozás nélkül. Ha később kompenzáló kontroll kell (útvonal-korlátozó `PreToolUse` hook, izolált `HOME`, Bash-tiltás `deepinfra` módban, sandbox), az új döntés; a security-reviewer 1. találatának javaslatai ehhez kiindulópontok.
3. **Shell-snapshot (spike 7.):** ha az rc-fájlok exportjai bekerülnek a Bash eszköz env-jébe, az allowlist ezekre nem hat. A döntés szerint erre nincs izolált `HOME`; csak a dev-setup ajánlás (rc-fájlokban ne legyen titok) mérsékli.
4. **Done-check env:** az extra env-et igénylő projekttesztek (pl. saját teszt-DB URL) MVP-ben csak a projekt saját konfigurációjából olvashatnak. A projektenkénti env-allowlist MVP+ javaslat, nincs betervezve.
5. **Publikus `/health`:** a `deepinfra: not_configured`/`ok` elárulja, hogy van-e DeepInfra credential. A T4 4. kérdésének (publikus részletesség) döntését követi; ez továbbra is nyitott.
6. **`CLAUDE.md` `@import`:** `settingSources: []` mellett nem bontódik ki. Ha egy projekt erre épít, a szöveget be kell másolni; a UI megjegyzésben jelzi.
7. **Nem ellenőrzött:** a `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST` pontos hatása és a `SUBPROCESS_ENV_SCRUB` az `ANTHROPIC_AUTH_TOKEN`-re. Mindkettő a spike listáján van; az előbbi már csak második védelmi réteg.

## Következő lépésnek
- **Orchestrator:** commitolja a három módosított fájlt, például:
  - `docs(decisions): apply review findings to ADR 0011`
  - `docs(spec): extend ADR 0011 env allowlist and warnings`
  - `docs(handoff): update model-providers architect handoff`

  Ezután kérjen újra-review-t (reviewer és security-reviewer, új commit-hash-sel).
- **Integrator (merge-kor):** a `PROGRESS.md`-be:
  - az M1-terv elé: M1-MP1, M1-MP2a, M1-MP2b, M1-MP3 (ADR 0011, 12. pont);
  - az M3 előfeltételek közé: a spike (M3-MP0, ember futtatja) és az M3-MP5 (`feat/child-process-env`). Ez lezárja a T6 1. (env) és 2. találatát; az 5., 6. és 8. az SDK-motor feladatáé marad.
- **M1-tervező architect:** az M1-MP1 (védett migráció, emberi jóváhagyás) az első. Az MP3 az M1 agent-szerkesztő feladata után jöhet.
- **M3-tervező architect:**
  - sorrend: a spike az MP5 előtt, az MP5 az első SDK-session előtt;
  - az élesítési kapu (spike + MP5 + a kulcsellenőrzések megismétlése a valódi env-builderrel) kerüljön a terv elfogadási feltételei közé;
  - a hibaleképezés (ADR 7. pont) az SDK-motor feladatába kerül.

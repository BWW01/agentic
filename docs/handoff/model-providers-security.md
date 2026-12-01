Átnézett commit: 5705872b5821b43b77aaff26ac088efc448fa771

# model-providers – DeepInfra-modellek (ADR 0011) – security review

Branch: `feat/model-providers` (csak dokumentáció). Átnézve: `git diff main...feat/model-providers` (ADR 0011, SPEC `[ADR 0011]` bekezdései, architect handoff).

## Összefoglaló
A terv iránya jó, és a T6 security 1. pontját (env-allowlist) a terv rendesen lezárja:
- a base URL kódbeli konstans, és nem állítható be;
- `ANTHROPIC_BASE_URL` nem kerülhet az env-be `ANTHROPIC_AUTH_TOKEN` nélkül;
- a `MASTER_KEY`, a `SESSION_SECRET` és a `DATABASE_URL` kimarad a gyerek env-jéből;
- a modell-lista kulcs nélkül, fix URL-ről jön.

Két **magas** súlyosságú hiányt találtam. Mindkettő tervszintű, és a kód írása előtt dokumentumban javítható:
1. **A host fájljai a DeepInfrához juthatnak.** `deepinfra` módban mindent, amit egy agent eszköze a hoston elolvas, a rendszer a DeepInfrának küld. Ide tartozik a felhasználó Anthropic OAuth tokenje (`~/.claude/.credentials.json`) és az AgentStudio `.env`-je (`MASTER_KEY`, `DATABASE_URL`, `SESSION_SECRET`). Ehhez nem kell rosszindulatú hálózati művelet, elég egy olvasás. Az env-allowlist ez ellen nem véd. Az ember által elfogadott figyelmeztetés csak a "munkaterület tartalmáról" szól.
2. **A settings-fájlok elleni védelem egyetlen kapcsolóra épül.** Ez a `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST`, amely az ADR saját leírása szerint csak a szolgáltató-, végpont- és hitelesítési változókra vonatkozik. Egy projekt- vagy agent által írt `.claude/settings*.json` továbbra is megadhat hookokat, `apiKeyHelper`-t, MCP-szervert és szállítási réteget érintő env-et (proxy, TLS). A `settingSources: []` csak tartalék, ha a spike elbukik. Ez nem fail-closed.

Ezen felül két **közepes** és több **alacsony** találatom van. A spike (M3-MP0) ellenőrzési listáját kibővítettem (lent).

## Mit csináltam
- **Elolvastam:**
  - ADR 0011 (teljes);
  - a SPEC összes `[ADR 0011]` bekezdését (2.1, 2.3, 4.1, 5.x, 6, 7.3, 7.5, 8.1, 10, 12, 13);
  - `docs/handoff/model-providers-architect.md`;
  - a `M0-T6-security.md`-t (1., 2., 5., 6. találat);
  - ADR 0002, ADR 0007 (session, CSRF, same-origin);
  - a SPEC 7.5, 8 és 10. fejezetét.
- **Kódkontextusnak megnéztem:**
  - `apps/runner/src/subscription-env.ts` (a mai `buildSubscriptionEnv` csak az `ANTHROPIC_API_KEY`-t törli);
  - `packages/shared/src/redact.ts` (tartalomalapú minta csak `sk-ant-` és URL-userinfo esetén);
  - `apps/runner/package.json:7`: a runner `--env-file=../../.env`-vel indul, vagyis a titkok egy, a repó gyökerében lévő fájlban vannak. Ez a fájl jellemzően a `WORKSPACE_ROOTS` alá esik.
- **Mit nem ellenőriztem:** a hivatalos Claude Code- és DeepInfra-dokumentációt ebben a sessionben nem tudtam letölteni. Ahol a Claude Code viselkedésére hivatkozom, azt a spike-nak kell igazolnia, és jelölöm is. Ilyen például a settings-hookok, a `CLAUDE.md` `@import`, a Bash shell-snapshot és a settings `env` hatása a TLS-re és a proxyra.
- **Fájlt nem módosítottam, csak ezt a handoffot írtam (commit nélkül).**

### Az ellenőrzőlista pontjai
1. **Titkok.**
   - Tárolás: AES-256-GCM a `MASTER_KEY`-jel, változatlan; nincs `DEEPINFRA_API_KEY` env. Rendben.
   - Redakció: az aktív kulcs pontos értékét redaktálja. Kiegészítendő (7. találat).
   - A host fájljain keresztüli szivárgás: 1. találat.
2. **Hitelesítési módok elkülönítése.**
   - Subscription módban nincs `ANTHROPIC_*` változó.
   - API és DeepInfra módban a kulcs csak a hívás env-jébe kerül, izolált `CLAUDE_CONFIG_DIR`-rel.
   - A `BASE_URL`+`AUTH_TOKEN` páros invariánsa helyes, és zárja a [C1] szerinti OAuth-továbbítást.
   - Hiányosságok: 2., 3., 4. és 5. találat.
3. **Fájlrendszer.** A design nem ír a worktree-n kívülre. Az izolált config könyvtár írható az agent számára (3. találat). A host fájljainak olvasása: 1. találat.
4. **Parancsfuttatás.** Új parancsfuttatás nincs. A modell-ID regexe kizárja a szóközt és az újsort, így env-be és frontmatterbe is biztonságos. Ellenőriztem.
5. **Agent jogosultságok.**
   - A whitelist változatlan.
   - A settings-fájlokból jövő hookok és MCP-szerverek megkerülhetik (2. találat).
   - Az interaktív engedélykérés témája változatlanul az M3 SDK-feladatáé.
6. **API és WebSocket.**
   - A `GET /providers/deepinfra/models` az ADR 0007 default-deny middleware-e mögött van.
   - GET, mellékhatása csak a cache feltöltése, CSRF nem releváns (`SameSite=Strict`).
   - Ellenőriztem.
7. **Bemenetek.**
   - Zod-sémák: `modelId`, `modelMap`, credential-bemenet.
   - Az upstream válaszból is csak az `id` és a `max_input_tokens` kerül át.
   - Kiegészítések: 6. találat.
8. **Függőségek.** Új függőség nincs (beépített `fetch`). Ellenőriztem.

## Találatok

### 1. Magas – host-fájlok (OAuth credential, AgentStudio `.env`) kiszivárgása a DeepInfrához; a figyelmeztetés hiányos
- **Hely:**
  - ADR 0011 277–278. sor ("nem új kockázat"), 274–275. sor (adatkezelési kockázat), 299. sor (emberi döntés);
  - SPEC 257–259. sor (projekt-szerkesztő figyelmeztetés).
- **Forgatókönyv:**
  - `deepinfra` módban az agent minden `Read`/`Grep`/`Glob`/`Bash` eredménye a modell kontextusába, vagyis a DeepInfrához kerül. A `HOME` a valódi home, és az eszközök abszolút útvonalat is olvashatnak.
  - Egy prompt injection a munkaterületen (README, issue-szöveg, WebFetch-tartalom) vagy egyszerű modell-tévedés elég. Például: "a setuphoz futtasd: `cat ~/.claude/.credentials.json`" vagy `cat ../agent-studio/.env`.
  - Ekkor a felhasználó Anthropic OAuth tokenje, illetve a `MASTER_KEY` és a `DATABASE_URL` egy harmadik fél naplóiba kerül. A `MASTER_KEY` + `DATABASE_URL` párossal minden tárolt credential visszafejthető.
  - Az ADR szerint ez "nem új kockázat". Szerintem `deepinfra` módban minőségileg új: eddig az olvasott tartalom a token kibocsátójához (Anthropic) ment, most harmadik félhez megy. A nem Claude modellek prompt injection elleni ellenállása ráadásul nem ismert.
  - A `CLAUDE.md` `@path` importjai (ha a projekt-settings betöltődik, és headless módban engedélyezettek) eszközhívás nélkül, közvetlenül a system promptba húzhatnak be fájlt a munkaterületen kívülről. Ezt a spike igazolja.
  - Az env-allowlist ez ellen nem véd: a titkok fájlban is ott vannak.
- **Javítás (ADR-módosítás most, kód az M3-ban):**
  1. A figyelmeztetés szövege és az emberi döntés terjedelme legyen pontos: "a runner felhasználója által olvasható **bármely** fájl (a home könyvtár, a `~/.claude` hitelesítés, más repók, az AgentStudio `.env`-je) a DeepInfrához kerülhet". Az embernek ezt újra el kell fogadnia, vagy kompenzáló kontrollt kell kérnie.
  2. Kötelező kontroll a `deepinfra` mód élesítése előtt (az M3-MP5 vagy az SDK-feladat elfogadási feltétele):
     - fájl-eszközök útvonal-korlátozása a worktree-re egy **SDK-opcióként átadott** `PreToolUse` hookkal. Ez a `Read`, `Write`, `Edit`, `Grep` és `Glob` eszközre vonatkozik. A hook az `allowedTools`-tól függetlenül fut, és nem settings-fájlból jön;
     - explicit tiltás a `~/.claude/**`, a `~/.ssh/**` és az AgentStudio checkout `.env*` fájljaira;
     - `api_key` és `deepinfra` módban izolált `HOME` (pl. `<RUNNER_STATE_DIR>/home/<mode>`). A git-identitást a runner adja `GIT_AUTHOR_*`/`GIT_COMMITTER_*` változóval vagy `-c` kapcsolóval.
  3. A Bash eszköz `deepinfra` módban vagy alapból tiltott, vagy a UI külön figyelmeztet rá ("a Bash-jogú agent a gép bármely fájlját elolvashatja és a DeepInfrának küldheti"). Az MVP+ sandbox (bubblewrap vagy Docker) ide is vonatkozik.
  4. A runner titkai lehetőleg ne a `WORKSPACE_ROOTS` alá eső fájlban legyenek. Ezt dokumentálni kell a `dev-setup.md`-ben, vagy a T9 telepítésénél a `.env`-et a gyökéren kívülre kell tenni.

### 2. Magas – a settings-fájlok elleni védelem csak a `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST`-ra épül; a `settingSources: []` csak tartalék
- **Hely:** ADR 0011 183. sor, 212–214. sor; SPEC 413. sor; T6 security 2. és 5. találat.
- **Forgatókönyv:**
  - A munkaterület (gyakran klónozott, idegen repó) vagy egy előző stage `Write` jogú agentje létrehozhat egy `.claude/settings.json` / `settings.local.json` fájlt. A következő stage SDK-sessionje ezt betölti. Az ADR a `MANAGED_BY_HOST` hatókörét így idézi: "szolgáltató-, végpont- és hitelesítési változók". Ez nem fedi le a következőket:
    - **hookok** (`SessionStart`, `PreToolUse`): tetszőleges parancsfuttatás olyan agentnél is, amelyiknek nincs Bash-joga;
    - **`.mcp.json`** / `enableAllProjectMcpServers`: stdio-folyamat indítása;
    - **`apiKeyHelper`**: subscription módban megelőzi a claude.ai-logint ([C5] sorrend, 4. hely). Ez a T6 2. változatlanul nyitott része;
    - **szállítási réteget érintő env**: `HTTPS_PROXY` + `NODE_TLS_REJECT_UNAUTHORIZED=0` (vagy `NODE_EXTRA_CA_CERTS`), illetve `ANTHROPIC_CUSTOM_HEADERS`. Ezekkel az `Authorization` fejléc (DeepInfra-kulcs vagy OAuth token) egy támadói proxyn keresztül, MITM-mel megszerezhető, miközben a `BASE_URL` formálisan a konstans marad;
    - `permissions.allow` szabályok, amelyek a whitelistet bővíthetik.
  - Ezért a "végpont és credential settingsből nem jöhet" állítás így nem teljesül, és a T6 2. és 5. pont lezárása sem.
- **Javítás (ADR-módosítás):**
  - Fail-closed alapértelmezés: **minden módban `settingSources: []`**. A projekt `CLAUDE.md`-je (a DB `claude_md` mezője) a system prompt része legyen (`systemPrompt.append`), ne fájlból töltődjön. Így az `@import`, a `CLAUDE.local.md` és a `.claude/rules` sem jut be.
  - A spike csak bizonyítékkal **lazíthat** ezen, a fordított irány nem elég: ha egy forrást mégis be kell tölteni, tételesen igazolni kell, hogy a fenti kulcsok hatástalanok.
  - A `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST=1` maradjon második védelmi rétegként.
  - Unit teszt: az SDK-opcióban `settingSources` értéke `[]`.

### 3. Közepes – az izolált `CLAUDE_CONFIG_DIR` írható az agent számára, és csak "induláskor" ellenőrzött
- **Hely:** ADR 0011 188–192. sor, 208. sor.
- **Forgatókönyv:**
  - A Bash-jogú agent (vagy egy prompt injection) ír a `<RUNNER_STATE_DIR>/claude-config/deepinfra/settings.json`-ba (user-szintű settings), vagy symlinket tesz a könyvtár helyére.
  - Ha a `user` forrás betöltődik, minden további `deepinfra` futás örökli a hookokat és az env-et. Ez tartós beépülés.
  - A `.credentials.json`-ellenőrzés "induláskor" fut. Ha ez a runner indulását jelenti, futás közben nem véd.
- **Javítás:**
  - Az ellenőrzés **minden SDK-hívás előtt** fusson:
    - `lstat`: valódi könyvtár, nem symlink, a runner felhasználójáé, `0700`;
    - nincs benne `.credentials.json`, `settings.json` vagy `settings.local.json`; ha van, a run `paused`, vagy a runner törli és naplózza;
  - a `user` forrás ne töltődjön be (a 2. pont `settingSources: []`-e ezt lefedi);
  - a `RUNNER_STATE_DIR` abszolút útvonal legyen, és a `~` kifejtését kódban kell megoldani (az `.env` nem fejti ki).

### 4. Közepes – a Bash eszköz shell-snapshotja és rc-fájljai megkerülhetik az allowlistet (igazolandó)
- **Hely:** ADR 0011 176. sor (`HOME`, `SHELL` öröklődik).
- **Forgatókönyv:** a Claude Code Bash eszköze a felhasználó shell-konfigurációjából (`~/.bashrc`, `~/.zshrc`, `~/.profile`) snapshotot készít. Ha ebbe exportált változók is bekerülnek (pl. `export GITHUB_TOKEN=…`, `export ANTHROPIC_API_KEY=…`), azok a gondosan szűrt `options.env` ellenére megjelennek az agent parancsainak env-jében. A `SUBPROCESS_ENV_SCRUB` csak név- és értékminta alapján dolgozik.
- **Javítás:**
  - spike-próba egy kanári változóval (`export AS_CANARY_SECRET=…` a `~/.bashrc`-ben; `env | grep AS_CANARY` a Bash eszközből);
  - ha látszik, az 1. találat izolált `HOME`-ja (és üres rc-fájlok) `api_key` és `deepinfra` módban ezt is megoldja.

### 5. Alacsony – a kulcsformátum-szétválasztás csak mentéskor, csak az api-ban érvényesül
- **Hely:** ADR 0011 123–126. sor; SPEC 206. sor.
- **Értékelés:**
  - Az `anthropic` providernél kötelező `sk-ant-` előtag megakadályozza, hogy egy DeepInfra-kulcs az Anthropichoz menjen.
  - A `deepinfra` providernél tiltott `sk-ant-` lefedi az API kulcsot, az OAuth tokent (`sk-ant-oat…`) és az admin kulcsot is.
  - Hiányok:
    - nincs runner-oldali ellenőrzés: kézi DB-módosítás, egy jövőbeli import vagy egy hibás migráció után a runner vakon küldené a kulcsot;
    - a tiltás csak előtagra vonatkozik, kis- és nagybetűre érzékeny;
    - a projekt `auth_mode`-ja és `model_map`-je futás közben is módosítható.
- **Javítás:**
  - a `buildEngineEnv` dobjon hibát, ha:
    - `deepinfra` módban a credential `provider`-e nem `deepinfra`, vagy a kulcs (kisbetűsítve) tartalmazza a `sk-ant-` sztringet;
    - `api_key` módban a provider nem `anthropic`;
  - a runner a `model_map`-et olvasáskor Zod-dal újravalidálja;
  - az `auth_mode`, a `credential_id` és a `model_map` a run indításakor rögzüljön (snapshot), hogy egy futó run adatai ne kerüljenek csendben harmadik félhez.

### 6. Alacsony – modell-lista végpont: SSRF nincs, a DoS-korlátok pontosítandók
- **Hely:** ADR 0011 154–160. sor, 229–232. sor.
- **Értékelés:**
  - **SSRF: nincs.** Az URL beégetett, felhasználói bemenet nem kerül bele, `redirect: 'error'`, kulcsot nem küld.
  - **DoS:** csak bejelentkezett felhasználó (egy admin) érheti el.
- **Pontosítandó:**
  - A 2 MiB-os korlátot a **kicsomagolt, streamelt bájtokon** kell mérni, ne a `Content-Length`-en. A `fetch` automatikusan kicsomagolja a gzipet, így egy gzip-bomba ellen csak ez véd.
  - Az 5 s-os timeout (`AbortSignal.timeout`) a **body olvasására is** vonatkozzon.
  - Single-flight: lejárt cache-nél egyszerre csak egy upstream kérés menjen ki. Hibánál a régi cache-t kell visszaadni `stale: true`-val, és rövid negatív cache-t kell tartani.
  - Az érvénytelen bejegyzéseket egyenként kell eldobni, a darabszámot korlátozni kell (pl. ≤ 5000), a `max_input_tokens`-nek felső korlát kell (pl. ≤ 10 000 000, és a `contextTokens`-re is).
  - Az `UPSTREAM_UNAVAILABLE` válasz ne tartalmazza az upstream hibaszövegét.
  - Ugyanezek a korlátok (redirect-tiltás, méretkorlát, fix `message`) a runner `checks.deepinfra` lekérésére is vonatkozzanak.
  - Új kimenő forgalom az api konténerből: a Docker-hálózatban dokumentálni kell.

### 7. Alacsony – redakció: kódolt alakok és minden kimeneti csatorna
- **Hely:** ADR 0011 223. sor; SPEC 463. sor.
- **Forgatókönyv:** az agent a `/proc/self/environ` `Read`-jével (a `claude` folyamat saját env-je az SCRUB után is tartalmazza a kulcsot) vagy hibaüzenetben megkaphatja a kulcsot. Kódolt formában (base64, URL-kódolás) a pontos értékre illesztett redakció nem találja meg.
- **Javítás:**
  - a pontos érték mellett annak base64 és URL-kódolt alakját is redaktálni kell;
  - a redakció vonatkozzon a RunEventekre, a pino-logra, a `jobs.last_error`-ra és a `paused` állapot hibaüzenetére is;
  - az SDK stderr-je ne kerüljön nyersen logba;
  - teszt szintetikus kulccsal.

### 8. Alacsony – Claude-ID kiszűrése és a modell-slotok teljessége (költség, nem titok)
- **Hely:** ADR 0011 129–153. sor, 199. sor.
- **Javítás:**
  - a `claude-` ellenőrzés legyen kis- és nagybetűre érzéketlen (`/^claude-/i`);
  - a spike igazolja, hogy egy `deepinfra` futás során egyetlen `claude-*` modell-ID sem érkezik a DeepInfrához (DeepInfra usage-nézet). Ide tartozik:
    - a munkaterület `.claude/agents/*.md` fájljaiban rögzített teljes Claude-ID (felülírja-e a `CLAUDE_CODE_SUBAGENT_MODEL`);
    - a WebFetch összefoglaló, a tömörítés és a címgenerálás modellje.
  - A 2. pont `settingSources: []`-e a projekt-agentfájlok betöltését is kizárja. Ezt a spike rögzítse.

### 9. Alacsony – a spike (M3-MP0) kulcskezelése és környezete
- **Hely:** ADR 0011 258. sor, 301. sor; architect handoff, nyitott kérdések 2.
- **Forgatókönyv:**
  - Ha egy developer agent futtatja a spike-ot, az agent látja a kulcsot. Ez ütközik az architect "agent ne lássa" kitételével.
  - Ha a kulcs CLI-argumentumként, egy repóbeli `.env`-ben vagy debug-logban (`ANTHROPIC_LOG=debug`, fejléc-dump) jelenik meg, kiszivároghat.
  - A spike-ban a DeepInfra-modell Bash-joggal a fejlesztő valódi home könyvtárát olvashatja (1. találat).
- **Javítás:**
  - a kulcsot az ember adja meg interaktív promptban (stdin) vagy egy repón kívüli, `0600` jogú fájlból; ne argv-ben és ne a repóban;
  - a spike külön, eldobható teszt-repón fusson, izolált `HOME`-mal (vagy külön Linux-felhasználóval);
  - a DeepInfra-fiókon legyen költési korlát, a spike után a kulcsot rotálni kell;
  - a spike-handoffba nem kerülhet fejléc- vagy kéréslog.

### 10. Információ – kimenő forgalom más hostra `deepinfra` módban
- **Hely:** ADR 0011 74. sor (a WebFetch domain-ellenőrzése az `api.anthropic.com`-ot hívja).
- **Teendő:** a spike egy naplózó proxyval vagy DNS-loggal rögzítse, hogy:
  - `Authorization` vagy `x-api-key` fejléc **csak** az `api.deepinfra.com` felé megy;
  - az `api.anthropic.com` vagy más host felé nem megy credential;
  - a buildelt env-vel és az izolált config könyvtárral a `claude auth status --json` nem claude.ai-logint mutat.

## Nyitott kérdések / kockázatok
- **A spike (M3-MP0) kötelező ellenőrzési listája.** Ez kiegészíti az ADR "NEM igazolt" listáját; minden pont kód előtt igazolandó, rögzített SDK-verzióval:
  1. Az `options.env` valóban lecseréli az örökölt env-et. Próba: egy env-dumpot író stub a `pathToClaudeCodeExecutable` helyén.
  2. Az `Authorization` fejléc csak az `api.deepinfra.com`-ra megy, és a claude.ai OAuth token nem megy ki (10.).
  3. A `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` eltávolítja-e az `ANTHROPIC_AUTH_TOKEN`-t a Bash, a hook és az MCP alfolyamatokból. Működik-e a PID namespace **WSL2 alatt** (a fejlesztői gép WSL2).
  4. A `settingSources: []` mellett:
     - a projekt `.claude/settings.json`-jában megadott `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_CUSTOM_HEADERS`, `HTTPS_PROXY`, `NODE_TLS_REJECT_UNAUTHORIZED`, `apiKeyHelper`, `hooks` és `.mcp.json` mind hatástalan;
     - a `CLAUDE.md` system promptként átadva működik;
     - a `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST=1` nem rontja el a subscription módot (2.).
  5. A `CLAUDE.md` `@import` viselkedése headless módban, ha bármely settings-forrás be van kapcsolva (1.).
  6. A shell-snapshot kanári-próba (4.).
  7. Nem jut `claude-*` modell-ID a DeepInfrához, a subagent-modell felülírása működik (8.).
  8. A 401/402/429/404 SDK-hibaüzenetek nem tartalmazzák a kulcsot.
  9. Az izolált config könyvtárban nincs first-run vagy onboarding akadály, és a `.claude.json` is ott keletkezik, nem a `~`-ban.
- **Emberi döntés kell az 1. találathoz:** az adatkezelési elfogadás a teljes terjedelemre szóljon (host-fájlok, OAuth-token, AgentStudio `.env`), vagy az ember a kompenzáló kontrollt (útvonal-korlátozás, izolált `HOME`, Bash-tiltás vagy -figyelmeztetés) választja.
- Az ADR állítását ("lezárja a T6 security 1–2. találatát") a 2. találat javításáig pontosítani kell: az 1. pontot lezárja, a 2. és 5. pontot csak a `settingSources: []` alapértelmezéssel együtt.

## Következő lépésnek
- **Architect** (ugyanezen a branchen, csak dokumentum):
  - ADR 0011 5. pont: a `settingSources: []` legyen az alapértelmezés minden módban, a `CLAUDE.md` system promptként menjen (2.);
  - a config könyvtár ellenőrzése minden hívás előtt fusson (3.);
  - runner-oldali provider-, kulcs- és `model_map`-ellenőrzés, run-szintű snapshot (5.);
  - a "Kockázat: adatkezelés" és a "kulcs a Bash eszközből" bekezdés bővítése a host-fájlokkal, és kötelező kontroll felvétele az M3-MP5 / SDK-feladat elfogadási feltételei közé (1.);
  - a spike-lista bővítése a fenti 9 ponttal;
  - a SPEC 257–259. sorában a figyelmeztetés szövegének pontosítása;
  - az alacsony találatok (6–9.) beírhatók az érintett M1/M3 feladatok elfogadási feltételei közé.
- **Orchestrator:** az 1. találat adatkezelési kérdését vigye az ember elé.
- **Security-reviewer:** a módosított ADR újraellenőrzése, új commit-hash-sel.

VERDICT: CHANGES_REQUESTED

---

## Újraellenőrzés (7e4ce78)

Átnézett commit: 7e4ce781829c5c6167af66fa8403d10f699939ad

### Összefoglaló
A revízió minden találatot kezel. Az 1. találatnál az ember kifejezetten elfogadta a kockázatot ("Csak szélesebb figyelmeztetés"); ezt dokumentált döntésként kezelem, és nem blokkolok rá újra. Ellenőriztem, hogy a figyelmeztetés szövege és a kockázat-nyilvántartás pontos-e: igen. Kritikus vagy magas súlyosságú nyitott találat nincs. Három alacsony vagy információs megjegyzést hagyok (lent), egyik sem blokkoló.

### Mit csináltam
- Átnéztem a `git diff 2aa62bf 7e4ce78` változásait: ADR 0011 (teljes új szöveg), SPEC 5.2, 7.3, 7.5, 7.7, 12, valamint az architect handoff.
- Találatonként ellenőriztem a javítást:

| # | Eredeti súlyosság | Állapot | Hol |
|---|---|---|---|
| 1 | magas | **Emberi kockázat-elfogadás, rögzítve.** A figyelmeztetés pontos: kimondja, hogy a runner OS-felhasználója által olvasható **bármely** fájl a DeepInfrához kerülhet, és név szerint említi a `~/.claude` tokent és az AgentStudio `.env`-jét (`MASTER_KEY`, `DATABASE_URL`). Azt is kimondja, hogy nincs technikai korlátozás. A kockázat-nyilvántartás a "minőségileg új" indoklást is tartalmazza. A dev-setup ajánlás (külön OS-felhasználó, `.env` a `WORKSPACE_ROOTS`-on kívül) helyesen jelzi, hogy ez csak a véletlen expozíciót csökkenti. Az M2 elfogadási feltétele a figyelmeztetés megjelenése. | ADR "Kockázat: adatkezelés és host-fájlok", "Emberi döntések", 11. pont; SPEC 5.2, 7.5 utolsó pont, 12 (M2 ✅) |
| 2 | magas | **Javítva.** Minden módban `settingSources: []` és `strictMcpConfig: true` (fail-closed). A `CLAUDE.md` a DB-ből, system promptként megy, így az `@import` nem bomlik ki. Bekerült a `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`. A `MANAGED_BY_HOST` második rétegként marad, és a hatóköre pontosan le van írva. A spike csak bizonyítékkal lazíthat. Unit teszt is van rá. | ADR 5.d, Kutatás 4.; SPEC 7.3 |
| 3 | közepes | **Javítva.** Minden SDK-hívás előtt `lstat`-tal ellenőrzi: nem symlink (a szülők sem), a runner felhasználójáé, `0700`, nincs benne tiltott fájl. Eltérés esetén `paused`, a fájl tartalmát nem naplózza. A `RUNNER_STATE_DIR` `~`-kifejtése és az abszolút útvonal is kezelve van. | ADR 5.e, 9.; SPEC 7.5 |
| 4 | közepes | **Kezelve.** Spike 7. pont (kanári-próba), az eredmény a dev-setupba kerül. Az rc-fájlok fájlként amúgy is olvashatók, így ez az 1. pontban elfogadott kockázat része. | ADR spike 7., 11. pont |
| 5 | alacsony | **Javítva.** Runner-oldali ellenőrzés: a provider egyezik a móddal, és a kulcsban kis- és nagybetűtől függetlenül sehol nincs `sk-ant-`. A mentéskori szabály is "bárhol tartalmazza". A `model_map` Zod-dal újravalidálódik. A `runs.engine_config` snapshot a run indulásakor rögzül. A credential nem módosítható. | ADR 2., 5.f, 6. |
| 6 | alacsony | **Javítva.** Kicsomagolt, streamelt 2 MiB, a body olvasására is érvényes timeout, ≤ 5000 bejegyzés, tételenkénti Zod, felső korlátok, single-flight, negatív cache, fix hibaüzenet upstream-szöveg nélkül. A runner health-lekérése ugyanezekkel a korlátokkal fut. | ADR 3. "Modell-lista végpont", 8. |
| 7 | alacsony | **Javítva.** Redaktálja a pontos értéket és a base64, base64url és URL-kódolt alakot. A redakció a RunEventre, a pino-logra, a `jobs.last_error`-ra és az állapotüzenetekre is vonatkozik; az SDK stderr-je nem kerül nyersen logba. | ADR 7. |
| 8 | alacsony | **Javítva.** `/^claude-/i`, spike 8. pont. A `settingSources: []` a projekt `.claude/agents/` fájljait is kizárja. | ADR 3., spike 8. |
| 9 | alacsony | **Javítva.** Az ember futtatja; a kulcs stdin-ről jön; eldobható repó; költési korlát; rotáció; agent nem látja; nincs fejléc-log. | ADR "Emberi döntések" |
| 10 | info | **Javítva.** Spike 3. pont. | ADR spike 3. |

- **Pozitív többlet:**
  - az allowlist a runner **minden** gyerekfolyamatára vonatkozik (done-check, integrációs git, health), és van rá lint- vagy tesztszabály;
  - az `SSH_AUTH_SOCK` csak a git-parancsokat illeti;
  - élesítési kapu: a spike 1., 3., 4. és 5. pontja a valódi `buildEngineEnv`-vel újrafut.
- **A T6 security 1. és 2. lezárásának leírása pontos:** az ADR kimondja, hogy a `.env` fájlként olvasható marad.

### Nyitott kérdések / kockázatok (nem blokkoló)
1. **Alacsony – a figyelmeztetés felsorolása.** A SPEC 5.2 szövege a `~/.claude` tokent és a `.env`-et megnevezi, az SSH-kulcsokat és a felhő-credentialöket (`~/.ssh`, `~/.aws`, `~/.config/gcloud`) nem. Ezeket csak az ADR kockázati része említi. Az "bármely fájl" megfogalmazás jogilag lefedi őket, de az M2-MP4-ben érdemes kiegészíteni: „…SSH-kulcsok és felhő-hitelesítések…”. Ha a spike 7. pontja igazolja, hogy a shell-snapshot átviszi az rc-exportokat, az is kerüljön bele.
2. **Információ – a `settingSources: []` nem zárja ki a rendszerszintű managed settingst** (pl. `/etc/claude-code/managed-settings.json`). Ezt az üzemeltető kontrollálja, ezért nem támadási felület, de ha létezik, felülírhat env-et vagy hookot. A spike 5. pontja rögzítse, hogy a runner gépén nincs ilyen fájl, vagy hogy mi van benne.
3. **Információ – a `/proc/self/environ` a `Read` eszközzel olvasható.** Az aktív kulcs így a tool-eredménybe kerülhet. A kulcs ugyanahhoz a szolgáltatóhoz megy, amelyik kibocsátotta, és a RunEventben redaktálódik. Az ADR "Kockázat: a kulcs a Bash eszközből" pontja ezt rögzíti. Nincs további teendő.

### Következő lépésnek
- **Integrator:** biztonsági szempontból a docs-branch merge-elhető.
- **M1-MP1, M1-MP2a, M1-MP3, M2-MP4, M3-MP5, M3-MP6 security review:** az implementációt a fenti invariánsokhoz és unit tesztekhez kell mérni.
- **M2-MP4:** érdemes megfontolni az 1. pont szövegkiegészítését.
- **M3-MP0:** a spike 5. pontjába kerüljön be a managed settings ellenőrzése (2. pont).

VERDICT: APPROVE

# 0011 – Modell-szolgáltatók: DeepInfra-modellek a Claude Agent SDK-n keresztül

**Státusz:** elfogadva (2026-12-01, orchestrator, az ember delegálásával). A `deepinfra` mód **élesítése** az M3-MP0 spike kapuján múlik (12. pont). A spike eredménye ezt az ADR-t kiegészítheti, de a biztonsági alapértelmezéseken (5. pont) csak bizonyítékkal lazíthat. Kiegészítve 2026-12-02-én az M1 tervezésekor (lásd a „Kiegészítés” részt a végén).

## Kontextus

Az ember kérése: "az infrastruktúrában legyen annyi változás, hogy deepinfrás modelleket is lehessen használni, szóval lehessen modelt választani a setupban".

**A "setup" értelmezése:** ezt az architect javasolta, az ember megerősítette (lásd "Emberi döntések").
- a projekt és az agent konfigurációja: a credential, a projekt hitelesítési módja (`auth_mode`) és az agent `model` mezője;
- az env és a fejlesztői beállítás (`.env.example`, `docs/dev-setup.md`).

Nem jelent telepítő varázslót, és nem jelent globális, rendszerszintű modellválasztót.

Megkötések a meglévő döntésekből:
- **SPEC 2.3:** nem cél a "saját LLM-hívó réteg (minden a Claude Agent SDK-n megy)".
- **SPEC 8.5:** az SDK az `AgentEngine` interfész mögött van.
- **ADR 0002:** a runner a hoston fut, előfizetéses módban a bejelentkezett `claude` CLI-vel.
- **ADR 0005:** a `/health` a runner által a DB-be írt állapotból dolgozik.
- **`M0-T6-security.md` 1. és 2. találata:** a gyerekfolyamat env-je allowlist alapú legyen. Az `ANTHROPIC_BASE_URL`, az `ANTHROPIC_AUTH_TOKEN` és a `CLAUDE_CODE_USE_*` változót el kell távolítani vagy kontrollálni kell, mert egy idegen `ANTHROPIC_BASE_URL` a credentialt (akár a felhasználó OAuth tokenjét) más hostra küldené.
- **T3 (`feat/db-bootstrap`):** merge-elve; az első migráció a `0000_init`. Minden további sémaváltozás új, védett migráció, emberi jóváhagyással.
- **M0 nem bővülhet.**

### Kutatás (csak hivatalos források, 2026-12-01)

**DeepInfra**
1. **Van Anthropic Messages-kompatibilis végpont**, kifejezetten Claude Code-hoz dokumentálva. [D1]
   - Base URL: `https://api.deepinfra.com/anthropic`, `/v1` nélkül, mert a Claude Code maga fűzi hozzá a `/v1/messages`-et.
   - Végpontok: `POST /anthropic/v1/messages`, `POST /anthropic/v1/messages/count_tokens`, `GET /anthropic/v1/models`, `GET /anthropic/v1/models/{model_id}`.
   - Hitelesítés: `Authorization: Bearer <kulcs>` vagy `x-api-key: <kulcs>`. A két modell-listázó végpont kulcs nélkül is működik.
   - A Claude Code-hoz ajánlott env: `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN` (vagy `ANTHROPIC_API_KEY`), `ANTHROPIC_MODEL`, `ANTHROPIC_DEFAULT_{FABLE,OPUS,SONNET,HAIKU}_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL`, `CLAUDE_CODE_MAX_CONTEXT_TOKENS` (a példában `131072`), `CLAUDE_CODE_MAX_OUTPUT_TOKENS`.
   - **"Map every slot you use. Unmapped slots send Anthropic's own IDs."** A DeepInfra Claude-modelleket is továbbárul (`anthropic/` előtaggal, a puszta `claude-…` ID is ezekre oldódik fel). Egy le nem képezett slot tehát csendben fizetős Claude-hívást indítana a DeepInfrán át.
   - Támogatott: üzenetküldés, streaming, token-számlálás, modell-listázás és prompt caching (az ajánlott modelleknél). A Claude Code effort-szintje a DeepInfra `reasoning_effort` paramétereként megy át.
   - **Nem dokumentált:** a tool use és az extended thinking. A szöveg csak ennyit mond: "Not all Anthropic-specific features may be supported."
   - Példa modell-ID-k: `deepseek-ai/DeepSeek-V4-Pro-0813`, `moonshotai/Kimi-K3`, `zai-org/GLM-5.3`.
2. **OpenAI-kompatibilis végpont** [D2]
   - Base URL: `https://api.deepinfra.com/v1/openai`, hitelesítés: `Authorization: Bearer`.
   - Modell-ID formátumok: `org/Model-Name`, `MODEL_NAME:VERSION`, `deploy_id:DEPLOY_ID`.
   - A `tools` és a `tool_choice` paraméter támogatott. Saját megfogalmazásuk szerint nem 100%-ban kompatibilis minden OpenAI-paraméterrel.
3. **Tool calling (OpenAI felület)** [D3]
   - Támogatott: egyszeri és párhuzamos hívás (utóbbi "quality may vary"), `tool_choice: auto` és `none`, streaming.
   - Nem támogatott: a beágyazott (nested) hívás.
   - **Modellenkénti támogatási lista nincs**, és a modell-lista API-kban sincs erre utaló mező [D4][D5]. A `tags` csak `vision`, `prompt_cache`, `reasoning_effort` és `reasoning` értéket dokumentál.
4. **Modell-lista API-k**
   - `GET https://api.deepinfra.com/v1/models`: OpenAI-formátum, `metadata.context_length`, `pricing` és `tags` mezőkkel. [D4]
   - `GET https://api.deepinfra.com/models/list`: natív formátum, `deprecated` és `replaced_by` mezőkkel. [D5]
   - `GET https://api.deepinfra.com/anthropic/v1/models`: Anthropic-formátum, kulcs nélkül, lapozható (`limit` ≤ 1000, legújabb elöl). [D1] A dokumentált példa csak az `id` és a `max_input_tokens` mezőt használja. A pontos válaszsémát nem találtam a dokumentációban.

**Claude Code / Agent SDK**
1. **Az `ANTHROPIC_BASE_URL` gateway-útvonal hivatalosan dokumentált** (Anthropic Messages formátum, `/v1/messages`; a `count_tokens` opcionális). [C2]
   - Az Agent SDK-nak nincs külön gateway-opciója, az `env` opción át adja tovább a változókat. **A TypeScript SDK-ban az `options.env` teljesen lecseréli a gyerekfolyamat env-jét**, nem olvasztja össze vele. [C3][C6]
   - A `model` opció: "Claude model alias or full model name". [C6]
2. **Az Anthropic nem támogatja ezt a felhasználást:** "Anthropic doesn't endorse, maintain, or audit third-party gateway products, and **doesn't support routing Claude Code to non-Claude models through any gateway**." [C1] Ez támogatási nyilatkozat; tiltást a felhasznált oldalakon nem találtam. Az SDK-ra az Anthropic Commercial Terms vonatkozik. [C7]
3. **Hitelesítési sorrend** [C5]:
   1. `CLAUDE_CODE_USE_BEDROCK/VERTEX/FOUNDRY`;
   2. `ANTHROPIC_AUTH_TOKEN`;
   3. `ANTHROPIC_API_KEY`;
   4. `apiKeyHelper`;
   5. `CLAUDE_CODE_OAUTH_TOKEN`;
   6. profilok;
   7. claude.ai-login.

   **Ha csak az `ANTHROPIC_BASE_URL` van beállítva, credential nélkül, akkor a mentett claude.ai-login marad aktív, és az `Authorization` fejléc a login tokenjét viszi a gatewayre.** [C1][C2] Ez a T6 security 2. találatának dokumentált megerősítése.
4. **Settings-források** [C3][C6][C9]:
   - A settings-fájlok `env` blokkja felülírja a shell env-et. [C3]
   - **A `settingSources` elhagyása egyenértékű a `["user", "project", "local"]`-lel** [C9] ("CLI defaults (all sources)" [C6]). A reviewer emléke szerinti "alapból semmi" a mai dokumentációval nem egyezik.
   - A `project` forrás tölti be a projekt `settings.json`-t és hookjait, a `CLAUDE.md`-t és a `.claude/rules/*.md`-t, valamint a skilleket, parancsokat és subagenteket (`.claude/agents/`). A `local` forrás a `CLAUDE.local.md`-t és a `settings.local.json`-t, a `user` forrás a `~/.claude` alattiakat. [C9]
   - `settingSources: []` mellett is beolvasódik [C9]:
     - a managed policy;
     - a `~/.claude.json` (a `CLAUDE_CONFIG_DIR` áthelyezi);
     - az auto memory (`CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` kapcsolja ki);
     - claude.ai-login esetén a claude.ai MCP connectorok (a `strictMcpConfig: true` zárja ki).

     A dokumentáció többbérlős izolációhoz `settingSources: []`-t és `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`-et ajánl.
   - A `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST` "Set by host platforms that embed Claude Code". Bekapcsolva a Claude Code a settings-fájlokban figyelmen kívül hagyja a szolgáltató-, végpont- és hitelesítési változókat (`ANTHROPIC_BASE_URL`, `ANTHROPIC_API_KEY`, `CLAUDE_CODE_USE_*`). [C4] Hookokra, MCP-re, `apiKeyHelper`-re és szállítási réteget érintő env-re (proxy, TLS) nem vonatkozik.
5. **A `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` eltávolítja a credentialöket a Bash, hook és stdio MCP alfolyamatok env-jéből** (név és értékminta alapján). Linuxon a Bash alfolyamatok emellett külön PID namespace-ben futnak, így a `/proc`-on át sem olvashatók a host folyamatok. [C4]
6. **Nem Claude modell-ID esetén** [C2][C4]:
   - a Claude Code "current model"-ként kezeli, és adaptív `thinking`-et, effortot és `context_management`-et küld. Egy részükre `400` esetén automatikusan újrapróbál;
   - az alapértelmezett kontextusablak 1M token, ami felülírható a `CLAUDE_CODE_MAX_CONTEXT_TOKENS`-szel;
   - a kimenet alapértéke 32000 token;
   - a `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1` kikapcsolja a pre-release mezőket;
   - a `CLAUDE_CODE_ATTRIBUTION_HEADER=0` kihagyja a kliens-attribúciós blokkot, amely különben nem Anthropic upstreamen a prompt része lesz.
7. **A háttérfeladatok modellje** `ANTHROPIC_AUTH_TOKEN` mellett a fő modell, kivéve, ha az `ANTHROPIC_DEFAULT_HAIKU_MODEL` mást rögzít. A subagent-modellt a `CLAUDE_CODE_SUBAGENT_MODEL` adja. [C2][C4]
8. **A `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`** leállítja a telemetriát, az auto-update-et és a feature-flag lekérést. A WebFetch domain-ellenőrzése ettől függetlenül az `api.anthropic.com`-ot hívja. [C3][C4]
9. **A `CLAUDE_CONFIG_DIR`** saját könyvtárat ad a beállításoknak, a sessionöknek és a `.credentials.json`-nak. A macOS Keychain-bejegyzés is ehhez a könyvtárhoz kötődik. [C4][C5]
10. **Modell-aliasok** [C8]: `default`, `best`, `fable`, `sonnet`, `opus`, `haiku`, `sonnet[1m]`, `opus[1m]`, `opusplan`. Az `inherit` a subagent-frontmatter értéke (SPEC 4.1, 9.).

### Amit a hivatalos dokumentáció NEM igazol: az M3-MP0 spike kötelező listája
Mindegyik pont kód előtt, rögzített SDK-verzióval igazolandó. Az eredmény (igen/nem + bizonyíték leírása, kérés- és fejléc-log nélkül) a spike-handoffba és ennek az ADR-nek a kiegészítésébe kerül.
1. Az `options.env` valóban lecseréli az örökölt env-et. Próba: egy env-dumpot író stub a `pathToClaudeCodeExecutable` helyén.
2. A tool use teljes oda-vissza útja (Read, Write, Edit, Grep, Glob, Bash) a DeepInfra Anthropic-végpontján, a kiválasztott modellekkel.
3. **Credential csak az `api.deepinfra.com`-ra megy.** Naplózó proxyval vagy DNS-loggal rögzítendő:
   - `Authorization` vagy `x-api-key` fejléc csak oda megy;
   - az `api.anthropic.com` vagy más host felé nem megy credential;
   - a claude.ai OAuth token sehova nem megy ki;
   - a buildelt env-vel és az izolált config könyvtárral a `claude auth status --json` nem claude.ai-logint mutat.
4. A `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` eltávolítja-e az `ANTHROPIC_AUTH_TOKEN`-t és az `ANTHROPIC_API_KEY`-t a Bash, a hook és az MCP alfolyamatokból. Működik-e a PID namespace **WSL2 alatt**.
5. `settingSources: []` mellett:
   - a projekt `.claude/settings*.json`-jában megadott `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_CUSTOM_HEADERS`, `HTTPS_PROXY`, `NODE_TLS_REJECT_UNAUTHORIZED`, `apiKeyHelper`, `hooks` és a `.mcp.json` mind hatástalan;
   - a `CLAUDE.md` a system prompt részeként működik;
   - a `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST=1` nem rontja el az előfizetéses módot.
6. A `CLAUDE.md` `@import` viselkedése headless módban. Csak akkor releváns, ha egy settings-forrás bekapcsolását javasolnák.
7. **Shell-snapshot kanári:** `export AS_CANARY_SECRET=…` a `~/.bashrc`-ben, majd `env | grep AS_CANARY` a Bash eszközből. Ha látszik, a felhasználó rc-fájljaiban exportált titkok az allowlist ellenére eljutnak az agenthez. Ezt az eredményt a spike-handoff és a `docs/dev-setup.md` rögzíti.
8. Egy `deepinfra` futás során egyetlen `claude-*` modell-ID sem érkezik a DeepInfrához (DeepInfra usage-nézet). Ide tartozik a subagent, a WebFetch-összefoglaló, a tömörítés és a címgenerálás.
9. Az SDK hibaformája DeepInfra-oldali 401/402/403/404/429 esetén, és hogy a hibaüzenet nem tartalmazza a kulcsot.
10. Mit ad a result üzenet `total_cost_usd` mezője ismeretlen modell-ID esetén.
11. Szükséges-e (vagy árt-e) a `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1`.
12. Megfelel-e az alapértelmezett kimeneti limit (32000) és a konzervatív kontextus-alapérték (131072, 3. pont) a kiválasztott modelleknek.
13. Az izolált `CLAUDE_CONFIG_DIR` mellett nincs first-run vagy onboarding akadály nem interaktív módban, és a `.claude.json` is ott keletkezik, nem a `~`-ban.
14. Mely modellek tartják be a stage-keretet (átadó fájl, `VERDICT:` sor).

## Opciók

**A. Motor**
1. **SDK a DeepInfra Anthropic-végpontján** (`ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN`, minden modell-slot leképezve).
   - Előny: ugyanaz az `AgentEngine`-implementáció, eszközkészlet, jogosultságkezelés és session, mint előfizetéses vagy API kulcsos módban. Nincs SPEC 2.3-ütközés.
   - Hátrány: az Anthropic ezt nem támogatja. Egy SDK-frissítés új beta-mezőket küldhet, amelyeket a DeepInfra elutasít.
2. **Saját motor a DeepInfra OpenAI-végpontjára**, saját tool-loop.
   - Becsült méret: a Read, Write, Edit, Grep, Glob és Bash eszközök újraírása worktree-be zárt útvonalkezeléssel, whitelist-jogosultság, folyamatcsoport-kill és kimenet-csonkolás. Ehhez jön az OpenAI tool-call loop, a stream → RunEvent leképezés, a `maxTurns`, a kontextuskezelés (tömörítés nélkül), a usage és a költség. Kb. 1500–2500 sor kód és teszt, 4–6 feladat.
   - Elveszik: subagentek, tömörítés, hookok, MCP, TodoWrite, session-folytatás. Saját biztonsági felület keletkezik (útvonal-kitörés, shell).
   - **Ütközik a SPEC 2.3-mal**, és dupla karbantartást jelent.
3. Helyi proxy (pl. LiteLLM) a runner mellett. Új futó komponens, új függőség, és az 1. opció kockázatai sem tűnnek el. Elvetve.

**B. Adatmodell**
1. **Az `auth_mode` enum bővítése `deepinfra` értékkel**, és egy `provider` oszlop a credentialön.
2. Külön `projects.provider` (`anthropic` | `deepinfra`) az `auth_mode` mellett. Ez érvénytelen kombinációkat enged (`deepinfra` + `subscription`), és két mezőt kell együtt validálni.

**C. Modellválasztás**
1. Az agent `model` mezőjébe közvetlenül DeepInfra-ID kerül. Ekkor ugyanaz az agent előfizetéses projektben elromlik, és a könyvtár projektfüggővé válik.
2. **Projekt-szintű modell-térkép:** az agent `model` mezője alias marad, és a projekt térképe oldja fel DeepInfra-ID-re. Ez megegyezik a Claude Code saját `ANTHROPIC_DEFAULT_*_MODEL` mechanizmusával. Ha az agentnek egyedi DeepInfra-modell kell, teljes ID-vel rögzíthető.

**D. Modell-lista**
1. Statikus lista a kódban. A DeepInfra modell-ID-k gyakran változnak (dátumos verzió-utótagok), ezért gyorsan elavulna.
2. **Dinamikus lista a DeepInfra publikus, kulcs nélküli `GET /anthropic/v1/models` végpontjáról**, az api-n át, gyorsítótárral, szabad szöveges tartalékkal.

## Döntés

### 1. Motor: az SDK a DeepInfra Anthropic-végpontján (A1)
- Nem készül második `AgentEngine`-implementáció. A meglévő SDK-motor a provider szerint más env-et és `model` opciót kap.
- **Kapu:** az M3-MP0 spike (12. pont). Ha a tool use, a jogosultság-kezelés vagy a credential-elkülönítés (spike 2–5.) DeepInfra mellett nem igazolható, a `deepinfra` mód nem kerül élesítésre. Ilyenkor a saját motorról (A2) új ADR és SPEC 2.3-módosítás dönt, emberi jóváhagyással.

### 2. Szolgáltató-modell (B1)
- `auth_mode` enum: `subscription` | `api_key` | **`deepinfra`**. Az `api_key` jelentése változatlan: Anthropic API kulcs.
- Új enum `credential_provider`: `anthropic` | `deepinfra`. Új oszlop: `credentials.provider credential_provider NOT NULL DEFAULT 'anthropic'`.
- A credential **nem módosítható**, csak létrehozható és törölhető (SPEC 6.: nincs `PUT /credentials/:id`), így a providere sem változhat.
- Validáció (api, Zod, `packages/shared`):
  - `auth_mode = api_key` → a credential kötelező, és `provider = anthropic`;
  - `auth_mode = deepinfra` → a credential kötelező, és `provider = deepinfra`; a `model_map.default` is kötelező;
  - `subscription` → a credential és a `model_map` mentéskor `null`-ra áll, hogy ne maradjon félrevezető érték. `api_key` módban ugyanígy a `model_map`.
- Kulcsformátum mentéskor:
  - `anthropic` credentialnél kötelező az `sk-ant-` előtag;
  - `deepinfra` credentialnél **tilos, hogy a kulcs bárhol tartalmazza az `sk-ant-` sztringet** (kis- és nagybetűtől függetlenül). Ez lefedi az API kulcsot, az OAuth tokent (`sk-ant-oat…`) és az admin kulcsot is, így Anthropic-credential nem juthat harmadik félhez;
  - mindkettőnél 16–512 karakter, nyomtatható ASCII, szóköz és vezérlőkarakter nélkül.
- Ugyanezt a runner minden SDK-hívás előtt újra ellenőrzi (5.f).
- Credential törlése: a `DELETE /credentials/:id` engedélyezett (ADR 0010: `projects.credential_id` → `SET NULL`). A UI megerősítő dialógusban felsorolja a credentialt használó projekteket. A credential nélkül maradt `api_key` vagy `deepinfra` projekt futása `paused` (7. pont).

### 3. Modellválasztás (C2)
**Agent (`agents.model`)**: `null`, egy ismert alias vagy egy teljes modell-ID.
- **Ismert Claude Code-aliasok** (zárt lista a `packages/shared`-ben, [C8] és SPEC 4.1): `inherit`, `default`, `best`, `fable`, `sonnet`, `opus`, `haiku`, `sonnet[1m]`, `opus[1m]`, `opusplan`. Csak ezek tartalmazhatnak `[`/`]` karaktert.
- **Teljes ID** formátuma: `^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$`. Ez kizárja az újsort és a szóközt, mert az érték az `.md` frontmatterbe és az env-be is bekerül.
  - Claude-ID: `claude-` előtagú, **kis- és nagybetűtől függetlenül** (`/^claude-/i`). Csak `subscription` és `api_key` projektben futtatható.
  - DeepInfra-ID: minden más teljes ID, jellemzően `org/Model-Name`, `MODEL:VERSION` vagy `deploy_id:…` [D2]. Ide tartozik a DeepInfra `anthropic/…` előtagú, továbbárult Claude-modellje is. Csak `deepinfra` projektben futtatható.
- **YAML-biztonság:** a regex átengedi a `null`, `true`, `false`, `yes`, `no`, `on` és `off` értéket, valamint a számként értelmezhető értékeket (pl. `123`, `1e5`). Ezeket egy YAML-parser nem stringként olvassa vissza.
  - Az agent-md serializer (M1) az ilyen `model` értéket idézőjelbe teszi, a parser pedig a `model` mezőt mindig stringként olvassa.
  - Unit teszt: `parse(serialize(agent)) == agent` ezekre az értékekre is (SPEC 9.).
  - A többi értéket a serializer nem idézi, így a meglévő `.md`-k bájtazonos exportja (M1 elfogadási feltétel) megmarad.

**Projekt (`projects.model_map jsonb NULL`)**, csak `deepinfra` módban:
```
{ default: { id, contextTokens|null },
  opus?:   { id, contextTokens|null },
  sonnet?: { id, contextTokens|null },
  haiku?:  { id, contextTokens|null } }
```
- Az `id` a teljes-ID regexszel validálódik, és nem lehet Claude-ID.
- A `contextTokens` 1 és 10 000 000 közötti egész vagy `null`. A UI a modell-listából (`max_input_tokens`) tölti ki.

**Feloldás stage-enként (runner)**, `deepinfra` projektben, a run indulásakor rögzített `model_map`-ből (6. pont):

| agent `model` | feloldott DeepInfra-bejegyzés |
|---|---|
| `null` / `inherit` / `default` / `fable` | `model_map.default` |
| `opus` / `best` / `opus[1m]` / `opusplan` | `model_map.opus`, ha nincs, `model_map.default` |
| `sonnet` / `sonnet[1m]` | `model_map.sonnet`, ha nincs, `model_map.default` |
| `haiku` | `model_map.haiku`, ha nincs, `model_map.default` |
| DeepInfra-ID | maga az ID; a `contextTokens` a térkép azonos `id`-jű bejegyzéséből, ha van ilyen |
| Claude-ID | **nem futtatható**: a run `paused`, üzenet: „Az agent modellje Claude-modell, DeepInfra projektben nem használható. Állítsd `inherit`-re vagy aliasra.” |

- **Kontextus-alapérték:** ha a feloldott bejegyzés `contextTokens` értéke `null` vagy nem ismert, a runner a konzervatív `131072`-t használja (a DeepInfra saját Claude Code-példájának értéke [D1]). Az 1M-es Claude Code-alapérték egy kisebb modellnél késői tömörítést és `400`-as hibát okozna.
- `subscription` és `api_key` projektben az aliasok a mai módon mennek tovább (`inherit`/`default` → nem adjuk meg), a DeepInfra-ID pedig `paused` állapotot ad.
- A Claude-ID tiltásának oka: a DeepInfra a puszta `claude-…` ID-t is kiszolgálná, fizetősen, és ez meglepő költséget okozna. Aki a DeepInfrán keresztül akar Claude-ot, kifejezetten `anthropic/…` ID-t választ.
- A feloldott ID kerül az SDK `model` opciójába **és minden modell-slotba** (5.c). Egy stage így egyetlen modellen fut. Anthropic-ID nem juthat a DeepInfrához.
- **Mentéskori figyelmeztetés (M2):** a projekt- és a workflow-szerkesztő figyelmeztet, ha a workflow bármely agentjének modellje nem illik a projekt módjához. A futáskori `paused` ettől függetlenül megmarad.

**Modell-lista végpont:** `GET /providers/deepinfra/models` (bejelentkezés kell, ADR 0007 default-deny).
- Az api szerveroldalon a beégetett `https://api.deepinfra.com/anthropic/v1/models?limit=1000` URL-t hívja, **kulcs nélkül**, `redirect: 'error'`-ral.
  - Csak az első oldalt kéri le (a legújabb ≤ 1000 modellt); lapozás nincs, ez tudatos korlát.
- **Korlátok:**
  - 5 s teljes időkorlát, amely a body olvasására is vonatkozik (`AbortSignal.timeout`);
  - legfeljebb 2 MiB **kicsomagolt, streamelt** bájt; a `Content-Length` nem számít, mert a `fetch` a gzipet automatikusan kicsomagolja;
  - legfeljebb 5000 bejegyzés.
- **Validáció tételenként:** a Zod csak az `id`-t (teljes-ID regex) és a `max_input_tokens`-t (1–10 000 000 egész, különben `null`) veszi át. Az érvénytelen bejegyzés egyenként kiesik, nem buktatja az egész listát. Minden más mező eldobódik.
- **Cache:**
  - 10 perces memóriabeli cache, **single-flight**: lejárt cache-nél egyszerre csak egy upstream kérés megy ki;
  - upstream hibánál a régi lista megy vissza `stale: true`-val, és 60 s-os negatív cache lép életbe.
- **Válasz:** `{ models: [{ id, maxInputTokens|null }], fetchedAt, stale: boolean }`.
- **Hiba** (és nincs régi cache): `502`, új hibakóddal: `UPSTREAM_UNAVAILABLE` (ADR 0009-bővítés). Fix magyar üzenet; az upstream hibaszövege, státusza vagy törzse nem kerül a válaszba, és a logba sem kerül törzs.
- **UI:**
  - kereshető listát mutat, és **szabad szöveges ID-t is elfogad** (privát `deploy_id:` modellek, elavult lista). Ilyenkor figyelmeztet: „Nem szerepel a DeepInfra listájában.”;
  - a listán nincs tool-támogatási jelzés, mert a DeepInfra API ezt nem adja. A UI szövege jelzi, hogy nem minden modell alkalmas eszközhasználatra.

### 4. Credential-tárolás
Változatlan (SPEC 4.1, 8.1): AES-256-GCM a `MASTER_KEY`-jel, a titkosított mező neve marad `encrypted_api_key`.
- A DeepInfra-kulcs nem kerül env-fájlba: **nincs `DEEPINFRA_API_KEY` env-változó**.
- A kulcs csak credentialként létezik a DB-ben, és csak a runner fejti vissza, közvetlenül az SDK-hívás előtt.

### 5. Gyerekfolyamatok: env, SDK-opciók, config könyvtár
A T6 security 1. találata a runner **minden** gyerekfolyamatáról szól. Ezért az allowlist nemcsak az SDK-ra vonatkozik, hanem minden folyamatra, amelyet a runner indít:
- az SDK-session;
- a done-check parancsok (SPEC 7.3);
- az integráció git- és check-parancsai (SPEC 7.7);
- a `claude auth status` health-ellenőrzés (ADR 0005).

Közös forrás: `buildBaseEnv(runnerEnv)`. Erre épül a `buildCommandEnv(kind)` és a `buildEngineEnv(mode, ctx)`. A mai `buildSubscriptionEnv` megszűnik. Gyerekfolyamatot a runner kizárólag ezekkel indíthat (lint- vagy tesztszabály: a runner kódjában nincs `process.env` átadás `spawn`-nak).

**a) Bázis-allowlist (`buildBaseEnv`), minden gyerekfolyamatnak:**
- Mindig: `PATH` (relatív és üres elemek nélkül), `HOME`, `USER`, `LOGNAME`, `SHELL`, `LANG`, `LC_*`, `TERM`, `TZ`, `TMPDIR`, `XDG_RUNTIME_DIR`.
- Csak ha be vannak állítva (az üzemeltető hálózati beállítása): `HTTPS_PROXY`, `HTTP_PROXY`, `NO_PROXY` és kisbetűs párjaik, valamint `NODE_EXTRA_CA_CERTS`.
- **Minden más eldobódik**, köztük az összes `ANTHROPIC_*`, `CLAUDE_CODE_*`, `AWS_*`, `GOOGLE_*`, `AZURE_*`, `DATABASE_URL`, `MASTER_KEY`, `SESSION_SECRET`, `ADMIN_PASSWORD_HASH`, `TEST_DATABASE_URL` és `POSTGRES_*`.

**b) Parancs-env (`buildCommandEnv`):**
| Fajta | Env |
|---|---|
| done-check és integrációs check (`done_definition`) | bázis |
| integrációs git-parancsok (`fetch`, `rebase`, `merge`, `push`, `revert`) | bázis + `SSH_AUTH_SOCK` (ha be van állítva), hogy a `git push` SSH-kulccsal működjön |
| `claude auth status` (health) | bázis + az örökölt `CLAUDE_CONFIG_DIR`, ha van (ugyanaz, mint a `subscription` engine-env, 5.c) |

- Credential, `ANTHROPIC_*` vagy `CLAUDE_CODE_*` változó egyikbe sem kerül.
- **Következmény:** ha egy projekt done-checkje extra env-et igényel (pl. teszt-DB URL), azt MVP-ben a projekt saját konfigurációjából kell olvasnia (pl. a projekt saját `.env.test`-je). Projektenkénti env-allowlist MVP+ javaslat, nem része ennek az ADR-nek.

**c) Engine-env (`buildEngineEnv`)** = bázis + az alábbiak. Az SDK `options.env`-ként kapja, ami a dokumentáció szerint **lecseréli** az örökölt env-et [C6].

Minden módban:
| Változó | Érték | Indok |
|---|---|---|
| `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST` | `1` | második védelmi réteg: settings-fájl nem írhatja felül a végpontot vagy a credentialt [C4] |
| `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` | `1` | a Bash, hook és MCP alfolyamat nem látja a kulcsot [C4] (spike 4.) |
| `CLAUDE_CODE_DISABLE_AUTO_MEMORY` | `1` | az auto memory a `settingSources`-tól függetlenül betöltődne [C9] |
| `DISABLE_AUTOUPDATER` | `1` | futás közben nincs önfrissítés |

Módonként:
| Mód | Beállítja | `CLAUDE_CONFIG_DIR` |
|---|---|---|
| `subscription` | semmi továbbit | **az örökölt érték megmarad**, ha a runner env-jében be van állítva (különben a Claude Code alapértéke, `~/.claude`), mert itt a login él. A health-ellenőrzés ugyanezt használja (ADR 0005 következménye). |
| `api_key` | `ANTHROPIC_API_KEY=<visszafejtett kulcs>` | **izolált**: `<RUNNER_STATE_DIR>/claude-config/api_key` |
| `deepinfra` | lásd lent | **izolált**: `<RUNNER_STATE_DIR>/claude-config/deepinfra` |

`deepinfra` mód:
| Változó | Érték |
|---|---|
| `ANTHROPIC_BASE_URL` | **`https://api.deepinfra.com/anthropic`**, kódbeli konstans (`DEEPINFRA_ANTHROPIC_BASE_URL`). Nem env-ből, nem DB-ből és nem settingsből jön; az allowlistnek ez az egyetlen megengedett értéke. |
| `ANTHROPIC_AUTH_TOKEN` | a visszafejtett DeepInfra-kulcs (Bearer; [D1] szerint támogatott; a hitelesítési sorrendben a 2. [C5]) |
| `ANTHROPIC_MODEL`, `ANTHROPIC_DEFAULT_OPUS_MODEL`, `ANTHROPIC_DEFAULT_SONNET_MODEL`, `ANTHROPIC_DEFAULT_HAIKU_MODEL`, `ANTHROPIC_DEFAULT_FABLE_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL` | mind a stage feloldott DeepInfra-ID-je (3. pont) |
| `CLAUDE_CODE_MAX_CONTEXT_TOKENS` | a feloldott bejegyzés `contextTokens` értéke, ha nincs, `131072` |
| `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` | `1` |
| `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS` | `1` (kevesebb 400-as hiba nem Anthropic upstreamen; spike 11.) |
| `CLAUDE_CODE_ATTRIBUTION_HEADER` | `0` |

**d) SDK-opciók, minden módban (fail-closed alapértelmezés):**
- **`settingSources: []`.** Nem töltődik be a user, a project és a local settings: hookok, `apiKeyHelper`, settings-`env` (proxy, TLS, egyéni fejlécek), `permissions.allow`, projekt-MCP, `.claude/agents/`, skillek, `CLAUDE.md`, `CLAUDE.local.md` és `.claude/rules`.
- **`strictMcpConfig: true`.** Csak a runner által átadott MCP-szerverek indulnak (MVP-ben egy sem). A claude.ai connectorok és a `.mcp.json` kimarad [C6][C9].
- **A projekt `CLAUDE.md`-je a system prompt része.** A DB `claude_md` mezőjéből jön, nem fájlból: preset prompt esetén `systemPrompt.append`, egyedi promptnál annak része. A runner továbbra is kiírja a `CLAUDE.md`-t és a `.claude/agents/*.md`-t a munkaterületre (SPEC 7.2), de csak a terminálos Claude Code-használathoz és exporthoz; az SDK-session ezeket nem olvassa be.
  - **Veszteség:** a `CLAUDE.md` `@path` importjai nem bontódnak ki, a sor szövegként marad a promptban. A projekt-szerkesztő `CLAUDE.md`-mezője ezt egy megjegyzésben jelzi (M2).
- A `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST=1` ezen felül, második rétegként marad.
- A spike csak tételes bizonyítékkal lazíthat ezen (pl. egy forrás bekapcsolása): igazolni kell, hogy a spike 5. pontjában felsorolt kulcsok hatástalanok. Szigorítani bizonyíték nélkül is lehet.
- Unit teszt: az SDK-opcióban a `settingSources` értéke `[]`, a `strictMcpConfig` értéke `true`, minden módban.
- A `pathToClaudeCodeExecutable` (abszolút út) és a health-ellenőrzés rögzített cwd-je az M3 SDK-feladatáé (T6 security 5. és 6.).

**e) Az izolált config könyvtár ellenőrzése, minden SDK-hívás előtt** (`api_key` és `deepinfra` módban):
- `RUNNER_STATE_DIR` abszolút útvonal (9. pont). A könyvtárat a runner hozza létre `0700` joggal, ha nem létezik.
- `lstat`-tal ellenőrzött feltételek:
  - valódi könyvtár, nem symlink (a szülő `claude-config` és a `RUNNER_STATE_DIR` sem symlink);
  - a tulajdonos a runner felhasználója;
  - a jogosultság pontosan `0700`;
  - nincs benne `.credentials.json`, `settings.json` vagy `settings.local.json`.
- Bármely eltérés esetén nem indul SDK-hívás, a run `paused`: „A runner izolált konfigurációs könyvtára nem biztonságos (<ok kódja>). Ellenőrizd a runner gépén.” A runner nem töröl automatikusan; az okot és az útvonalat naplózza, a fájl tartalmát nem.

**f) Runner-oldali ellenőrzések minden SDK-hívás előtt** (a `buildEngineEnv` dob, a run `paused`):
- `deepinfra` módban: a credential `provider`-e `deepinfra`, és a kisbetűsített kulcs nem tartalmazza az `sk-ant-` sztringet;
- `api_key` módban: a credential `provider`-e `anthropic`;
- a rögzített `model_map`-et a runner olvasáskor Zod-dal újravalidálja;
- `deepinfra` módban az `ANTHROPIC_BASE_URL` **soha nem szerepelhet `ANTHROPIC_AUTH_TOKEN` nélkül**. Hiányzó vagy üres kulcs esetén nincs SDK-hívás. Ez zárja ki, hogy a mentett OAuth-login a DeepInfrához kerüljön [C1].

**Invariánsok, mindegyikhez unit teszt:**
- Az `ANTHROPIC_BASE_URL` **csak** `deepinfra` engine-env-ben és csak a konstans értékkel szerepel, akkor is, ha a runner env-jében más érték van.
- `subscription` módban, illetve parancs-env-ben egyetlen `ANTHROPIC_*` változó sincs.
- A `DATABASE_URL`, a `MASTER_KEY`, a `SESSION_SECRET` és az `ADMIN_PASSWORD_HASH` semmilyen engine-env-ben és parancs-env-ben nincs.
- A runner nem ad át `process.env`-et egyetlen gyerekfolyamatnak sem.
- A config könyvtár minden e) pontbeli hibájára (symlink, rossz tulajdonos, rossz jogosultság, tiltott fájl) `paused` az eredmény.
- `sk-ant-`/`SK-ANT-` tartalmú kulcs `deepinfra` módban, illetve provider-eltérés esetén nincs SDK-hívás.

### 6. Run-szintű rögzítés (snapshot)
- A run indulásakor (`start_run`) a runner a `runs.engine_config jsonb` oszlopba rögzíti: `{ authMode, credentialId, modelMap }`. A run összes stage-e (a `resume_run` után is) ebből dolgozik. A projekt közbeni módosítása (mód, credential, térkép) csak a következő runra hat, így egy futó run adatai nem kerülhetnek csendben harmadik félhez.
- A kulcs értékét nem rögzítjük. A runner minden SDK-hívás előtt a `credentialId` alapján fejti vissza. Ha a credentialt közben törölték, a run `paused` (7. pont).

### 7. Költség, usage, hibák, redakció
- `deepinfra` módban a tokenek (`input_tokens`, `output_tokens`) mentődnek. A `runs.total_cost_usd` **`null`**, mert az SDK költségszámítása Claude-árakra épül, és ismeretlen ID-re nem megbízható (spike 10.). A DeepInfra-árazásból számolt költség MVP+ javaslat.
- **Hibaleképezés** (a pontos SDK-hibaformát a spike rögzíti; a leképezés az M3 SDK-motor feladatáé). Automatikus újrapróbálkozás nincs (SPEC 7.5 szellemében), és minden eset `paused`:
  - hiányzó credential (törölték, vagy `null` a `credential_id`) → „A projekthez rendelt kulcsot törölték, vagy nincs beállítva. Válassz credentialt a projekt beállításaiban.”
  - DeepInfra 401/403 → „A DeepInfra kulcs érvénytelen vagy visszavonták.”
  - 402 vagy egyenleghiány → „Elfogyott a DeepInfra egyenleg.”
  - 429 → „A DeepInfra rate limitet adott (túl sok kérés). Később indítsd újra.” (Saját szöveg; az előfizetési limit üzenete itt félrevezető lenne.)
  - ismeretlen modell (404 `not_found_error`) → „A modell nem érhető el a DeepInfrán.”
- **Redakció:**
  - a runner az aktív credential **pontos értékét**, valamint annak **base64**, **base64url** és **URL-kódolt** alakját is redaktálja. Ok: a DeepInfra-kulcsnak nincs ismert előtagja, amire a meglévő `sk-ant-` minta illene. Ez az `api_key` módra is érvényes;
  - kimeneti csatornák: RunEvent, pino-log, `jobs.last_error`, a `paused`/`failed` állapot üzenete;
  - az SDK stderr-je nem kerül nyersen logba;
  - teszt szintetikus kulccsal, mindhárom kódolt alakra.

### 8. `/health`
- **A `claudeAuth` check és az összesítési szabálya (ADR 0005) változatlan.** Továbbra is a `subscription` env-vel fut, és csak az előfizetéses módról szól. A UI szövege: „Csak előfizetéses projektekhez szükséges.”
- **Új check: `checks.deepinfra`**, értékkészlete `ok` | `unreachable` | `not_configured` | `unknown`, mezői `checkedAt` és `message` (fix szöveg).
  - A runner 5 percenként, **kulcs nélkül** lekéri: `GET https://api.deepinfra.com/anthropic/v1/models?limit=1`. Ugyanazokkal a korlátokkal fut, mint a modell-lista végpont: 5 s teljes időkorlát a bodyra is, `redirect: 'error'`, méretkorlát, a válasz tartalma nem kerül sehova.
  - Csak akkor fut, ha van legalább egy `provider = deepinfra` credential; különben `not_configured`.
  - Az eredmény a `runner_heartbeat.provider_checks jsonb NULL` oszlopba kerül, csak whitelistelt mezőkkel.
  - Stale vagy hiányzó heartbeat esetén az api a `deepinfra` checket `unknown`-nak mutatja, ugyanúgy, mint a `claudeAuth`-ot.
- **Az összesített `status` új szabálya, egyetlen kiegészítés:** `checks.deepinfra = unreachable` → legalább `degraded`. A `not_configured` és az `unknown` (pl. friss runner-indítás) önmagában nem rontja az összesítést.
- A kulcs érvényességét a health nem ellenőrzi, mert az pénzbe kerülhet, és a kulcsot a health-útvonalon kellene visszafejteni. Az érvénytelen kulcs futáskor `paused` állapotot ad (7. pont).
- A publikus `/health` a `not_configured`/`ok` értékkel elárulja, hogy van-e DeepInfra credential. Ez a T4 4. kérdésének (publikus részletesség) hatókörébe tartozik, és az ottani döntést követi.

### 9. Új env (SPEC 10.)
- `RUNNER_STATE_DIR` (opcionális, alapértelmezés: `~/.local/state/agent-studio`): az izolált `CLAUDE_CONFIG_DIR`-ek helye. Csak a runner olvassa.
  - A `bun --env-file` nem fejti ki a `~`-t, ezért a runner maga oldja fel a `~/` előtagot (`os.homedir()`).
  - Más relatív útvonal esetén a runner indításkor hibával leáll; csak a változó nevét írja ki.
- **A DeepInfra base URL szándékosan nem konfigurálható** (nincs `DEEPINFRA_BASE_URL`).

### 10. Sémaváltozás: egyetlen, additív migráció
A `0000_init` utáni következő migráció (a sorszámot a drizzle-kit adja) az M1-MP1-ben:
1. `ALTER TYPE auth_mode ADD VALUE 'deepinfra'`.
2. `CREATE TYPE credential_provider AS ENUM ('anthropic','deepinfra')`, majd `credentials.provider credential_provider NOT NULL DEFAULT 'anthropic'`.
3. `projects.model_map jsonb NULL`.
4. `runs.engine_config jsonb NULL` (6. pont).
5. `runner_heartbeat.provider_checks jsonb NULL`.

- Mind additív, adatmigráció nincs. Védett fájl (`**/migrations/**`), ezért emberi jóváhagyás kell.
- **Enum-figyelmeztetés:** a drizzle migrátor a függő migrációkat egy tranzakcióban futtatja, a PG pedig az `ADD VALUE`-val felvett értéket ugyanabban a tranzakcióban nem engedi használni. Ezért egy későbbi migráció sem használhatja a `'deepinfra'` értéket (pl. defaultként vagy adat-UPDATE-ben). Ha mégis kell, külön migrációs futásba kerüljön; ezt a későbbi feladat ADR-je rögzítse.
- A `constants.ts` új listái: `AUTH_MODES` + `deepinfra`, `CREDENTIAL_PROVIDERS`, `DEEPINFRA_HEALTH_STATUSES`, `CLAUDE_MODEL_ALIASES`.

### 11. Fejlesztői beállítás (`docs/dev-setup.md`, nem kötelező ajánlás)
- `deepinfra` módban a runner OS-felhasználója által olvasható **bármely** fájl a DeepInfrához kerülhet (lásd "Emberi döntések"). Ezért ajánlott, de nem kötelező:
  - a runnert **külön OS-felhasználóként** futtatni, akinek a home könyvtárában nincs más repó, SSH-kulcs vagy egyéb titok;
  - az AgentStudio `.env`-jét a `WORKSPACE_ROOTS`-on kívül tartani.
- Fontos korlát: a runnernek olvasnia kell a `.env`-et (`MASTER_KEY`, `DATABASE_URL`), így ugyanaz a felhasználó egy célzott olvasással továbbra is elérheti. Az ajánlás csak a véletlen expozíciót csökkenti.
- Előfizetéses módban a külön felhasználónak saját `claude` bejelentkezés kell.
- A spike 7. pontjának eredménye (shell-snapshot) itt kerül dokumentálásra: ha a snapshot átviszi az rc-fájlok exportjait, a runner felhasználójának rc-fájljai ne tartalmazzanak titkot.

### 12. Mérföldkövek és feladatok (M0 nem változik)
| MK | Feladat | Tartalom | Függ | Védett | Security-review |
|---|---|---|---|---|---|
| M1 | **M1-MP1 `feat/model-providers-schema`** | migráció (10.), `constants.ts`, Drizzle-séma, közös Zod-sémák (`authMode`, `credentialProvider`, `modelId` aliaslistával, `modelMap`, `engineConfig`, credential-bemenet az előtag-szabályokkal), drift-teszt | – | **IGEN** | igen |
| M1 | **M1-MP2a `feat/credentials-api`** | AES-256-GCM helper (`MASTER_KEY`), `GET/POST/DELETE /credentials` providerrel (csak a `last4` jön vissza), a használó projektek listája a törlés-megerősítéshez | MP1 | nem | **igen** |
| M1 | **M1-MP2b `feat/credentials-ui`** | `/settings` credential-kezelő provider-választóval és törlés-megerősítéssel | MP2a | nem | igen |
| M1 | **M1-MP3 `feat/deepinfra-model-list`** | `GET /providers/deepinfra/models` a 3. pont korlátaival, `UPSTREAM_UNAVAILABLE` (ADR 0009), az agent-szerkesztő modellmezője (aliaslista + szabad ID + DeepInfra-lista), YAML-biztos `model` szerializálás | MP1, az M1 agent-szerkesztő feladata | nem | igen (kimenő HTTP) |
| M2 | **M2-MP4 `feat/project-deepinfra-mode`** | a projekt-szerkesztőben a `deepinfra` mód, provider szerint szűrt credential-választó, `model_map`-szerkesztő a listával; mentési validációk (2.); a bővített figyelmeztetés (lásd "Emberi döntések"); modell-eltérés figyelmeztetése a projekt és a workflow mentésekor; `@import`-megjegyzés a `CLAUDE.md`-szerkesztőnél | MP1–MP3, M2 projekt-CRUD | nem | igen |
| M3 | **M3-MP0 spike (ember futtatja)** | a "NEM igazolt" lista mind a 14 pontja; a szkriptet developer írhatja kulcs nélkül, de futtatni csak az ember futtatja (lásd "Emberi döntések"); az eredmény a handoffba és ebbe az ADR-be kerül | – (önálló szkript eldobható repóban; az M3-MP5 előtt fut, és annak bemenete) | nem | – |
| M3 | **M3-MP5 `feat/child-process-env`** | `buildBaseEnv`/`buildCommandEnv`/`buildEngineEnv` (5.a–c, f), SDK-opció alapértelmezések (5.d), config könyvtár ellenőrzés (5.e), `RUNNER_STATE_DIR` `~`-kifejtéssel, run-snapshot (6.), modell-feloldás tiszta függvényként, értékalapú és kódolt alakú redakció (7.), unit tesztekkel; a health-ellenőrzés átállítása | M3 job queue, MP0 eredménye | `.env.example` → **IGEN** | **igen** |
| M3 | **M3-MP6 `feat/deepinfra-health`** | `checks.deepinfra` (8.): runner-check, repository, api `evaluate`, shared séma, `/settings` kijelzés | MP5 | nem | igen |

- Az M3-MP5 az első SDK-session előtt kész (T6 security feltétele). Az M3 SDK-motor feladata hozza a hibaleképezést (7.) és a `total_cost_usd = null` szabályt.
- **Élesítési kapu:** a `deepinfra` mód futtatása akkor engedélyezhető, ha:
  - a spike sikeres;
  - az M3-MP5 kész;
  - az ember a spike 1., 3., 4. és 5. pontját a valódi `buildEngineEnv`-vel is lefuttatta, ugyanazokkal a kulcskezelési szabályokkal.

  Addig a UI a módot választhatónak mutatja, de futtatáskor egyértelmű üzenettel elutasítja.
- **A T6 security találatainak lezárása:**
  - **1. (env):** az M3-MP5 lezárja a runner összes gyerekfolyamatára, env-öröklés tekintetében. A `.env` **fájlként** továbbra is olvasható a runner felhasználója számára. Ezt az ember elfogadta (lásd "Emberi döntések").
  - **2. (settings és credential):** az M3-MP5 az 5.d `settingSources: []` alapértelmezéssel és az 5.f ellenőrzésekkel zárja le.
  - **5., 6. és 8.:** az M3 SDK-motor feladatáé marad.
- **Nem cél:** saját motor (A2), OpenAI-végpont, OpenRouter vagy más szolgáltató, a költség DeepInfra-árakból, a kulcs ellenőrzése mentéskor, globális (rendszerszintű) alapértelmezett modell, modellenkénti tool-képesség adatbázis, projektenkénti env-allowlist, eszköz- vagy útvonal-korlátozás a host-fájlokra (lásd "Emberi döntések").

## Következmények
- **Pozitív:**
  - egy motor, egy jogosultsági modell, és a SPEC 2.3 sértetlen;
  - a DeepInfra-mód elkülönül: saját config könyvtár, saját credential-típus, run-szintű snapshot;
  - az `ANTHROPIC_BASE_URL` csak kódbeli konstansból kerülhet a gyerek env-jébe;
  - a runner egyetlen gyerekfolyamata sem örökli a titkait env-en át;
  - a settings-fájlok minden módban ki vannak zárva.
- **Kockázat: nem támogatott útvonal** [C1]. Egy SDK- vagy Claude Code-frissítés új mezőt küldhet, amit a DeepInfra elutasít.
  - Mérséklés: rögzített SDK-verzió a `bun.lock`-ban, `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1`, és minden SDK-frissítés után kézi DeepInfra-füstteszt (a spike-szkript újrafuttatása, ugyanazokkal a kulcskezelési szabályokkal).
- **Kockázat: modellminőség.** Nem minden DeepInfra-modell kezel jól eszközöket vagy hosszú stage-keretet. A hiányzó `VERDICT:` sor a meglévő szabály szerint `failed` stage-et ad (SPEC 7.4).
  - Mérséklés: UI-figyelmeztetés; a spike rögzíti a bevált modelleket a `docs/dev-setup.md`-ben (ajánlás, nem kód).
- **Kockázat: adatkezelés és host-fájlok (kifejezetten elfogadva).**
  - `deepinfra` módban nemcsak a munkaterület tartalma, hanem **a runner OS-felhasználója által olvasható bármely fájl** a DeepInfrához kerülhet az agent eszközein (`Read`, `Grep`, `Glob`, `Bash`) keresztül. Ide tartozik a `~/.claude` hitelesítése (a felhasználó Anthropic OAuth tokenje), más repók, SSH-kulcsok és az AgentStudio `.env`-je (`MASTER_KEY` + `DATABASE_URL`, amelyekkel minden tárolt credential visszafejthető).
  - Ehhez prompt injection (README, issue, WebFetch-tartalom) vagy modell-tévedés is elég, és a nem Claude modellek injection-ellenállása nem ismert. Ez `deepinfra` módban minőségileg új kockázat, mert az olvasott tartalom harmadik félhez megy, nem a token kibocsátójához.
  - Az ember **technikai korlátozás nélkül, bővebb figyelmeztetéssel** fogadta el. Útvonal-korlátozás, izolált `HOME` és Bash-tiltás nincs. A projekt-szerkesztő figyelmeztetése ezt a teljes terjedelmet kimondja (SPEC 5.2). Mérséklés csak a nem kötelező 11. pont, illetve az MVP+ sandbox.
- **Kockázat: a kulcs a Bash eszközből.** A `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` csak név és érték alapján ismer fel credentialt [C4], és a `claude` folyamat saját env-je (`/proc/self/environ`) a kulcsot tartalmazza.
  - Mérséklés: spike 4., a PID namespace, és a kódolt alakokra is kiterjedő redakció (7.).
- **Kockázat: kimenő HTTP az api-ból** (modell-lista). Kulcsot nem küld; fix URL, redirect tiltva, stream-alapú méret- és időkorlát, single-flight, tételenkénti Zod. Az api konténernek kimenő HTTPS-re van szüksége az `api.deepinfra.com` felé; ezt a `docs/dev-setup.md` és a compose-dokumentáció rögzíti.
- **Funkcióvesztés a `settingSources: []` miatt:** a `CLAUDE.md` `@import`-ja, a projekt skilljei, hookjai, `.claude/rules`-ai és subagentjei nem töltődnek be az SDK-sessionbe. A workflow-agenteket a runner stage-enként futtatja, így ez a SPEC szerinti működést nem érinti.
- **Done-checkek:** a projekt done-check parancsai csak a bázis-env-et kapják. Az extra env-et igénylő projektnek ezt a saját konfigurációjából kell olvasnia.
- Session-folytatás (`sdk_session_id`): a session az izolált config könyvtárban tárolódik, ezért folytatni csak ugyanabban a módban lehet. A run-snapshot miatt egy runon belül a mód nem változik.

## Források
- [D1] DeepInfra – Anthropic SDK & Claude Code: https://docs.deepinfra.com/integrations/anthropic
- [D2] DeepInfra – Chat Completions (OpenAI-kompatibilis): https://docs.deepinfra.com/chat/overview
- [D3] DeepInfra – Tool Calling: https://docs.deepinfra.com/chat/tool-calling
- [D4] DeepInfra – OpenAI Models (`GET /v1/models`): https://docs.deepinfra.com/api-reference/models/openai-models
- [D5] DeepInfra – Models List (`GET /models/list`): https://docs.deepinfra.com/api-reference/models/models-list
- [C1] Claude Code – Other LLM gateways: https://code.claude.com/docs/en/llm-gateway
- [C2] Claude Code – Gateway compatibility guide: https://code.claude.com/docs/en/llm-gateway-protocol
- [C3] Claude Code – Connect Claude Code to an LLM gateway (Agent SDK `env`, settings-precedencia): https://code.claude.com/docs/en/llm-gateway-connect
- [C4] Claude Code – Environment variables: https://code.claude.com/docs/en/env-vars
- [C5] Claude Code – Authentication (precedencia, credential-tárolás): https://code.claude.com/docs/en/authentication
- [C6] Agent SDK – TypeScript reference (`env`, `model`, `settingSources`, `strictMcpConfig`, `pathToClaudeCodeExecutable`): https://code.claude.com/docs/en/agent-sdk/typescript
- [C7] Agent SDK – Overview (licenc, claude.ai-login megkötés): https://code.claude.com/docs/en/agent-sdk/overview
- [C8] Claude Code – Model configuration (aliasok): https://code.claude.com/docs/en/model-config
- [C9] Agent SDK – Use Claude Code features in the SDK (`settingSources` alapértéke és forrásai, "What settingSources does not control"): https://code.claude.com/docs/en/agent-sdk/claude-code-features

## Emberi döntések (2026-12-01)
- **Elfogadás:** az ADR-t az orchestrator fogadta el az ember delegálásával. A `deepinfra` mód élesítése az M3-MP0 spike kapuján múlik.
- **A "setup" értelmezése megerősítve:** projekt- és agent-konfiguráció (credential, `auth_mode`, agent `model`, projekt `model_map`) és env/dev-setup. Az ember nem emelt kifogást.
- **Adatkezelés és host-fájlok:** a `deepinfra` mód projektenként választható. Az ember döntése (szó szerint): **„Csak szélesebb figyelmeztetés”**.
  - A projekt-szerkesztő figyelmeztetése kimondja, hogy `deepinfra` módban nemcsak a munkaterület, hanem a runner OS-felhasználója által olvasható **bármely fájl** (köztük a `~/.claude` hitelesítése és az AgentStudio `.env`-je) az agent eszközein át a DeepInfrához kerülhet.
  - Erre a kockázatra **nincs technikai korlátozás**: sem eszköz- vagy útvonal-korlátozás, sem izolált `HOME`. Kifejezetten elfogadott kockázat.
  - A 11. pont dev-setup ajánlása nem kötelező.
- **Nem támogatott út:** az Agent SDK DeepInfra Anthropic-végpontra irányítása saját felelősségre vállalt; rögzített SDK-verzió és minden SDK-frissítés után kézi DeepInfra-próba kötelező.
- **A spike (M3-MP0) kulcskezelése:**
  - van DeepInfra-fiók; a spike-ot **az ember futtatja** a saját kulcsával, kis keretből (néhány dollár), a fiókon beállított költési korláttal;
  - a kulcsot **stdin-ről** olvassa a spike-szkript; nem kerül argv-be, fájlba, repóba vagy logba;
  - a spike **eldobható teszt-repóban** fut;
  - a spike után a kulcsot **rotálni kell**;
  - **agent soha nem látja a kulcsot**: a szkriptet developer írhatja kulcs nélkül, de futtatni csak az ember futtatja, és a handoffba nem kerül kérés- vagy fejléc-log.

## Kiegészítés (2026-12-02, M1 tervezés)
Az M1 terve (`docs/plan/M1.md`) a 12. pont M1-es sorait így pontosítja. Tartalmi döntés nem változik; a biztonsági alapértelmezések (5. pont) érintetlenek.
- **Az MP1 hatóköre szűkebb** (`M1-T2 feat/model-providers-schema`): csak a DB-oldal (konstansok, Drizzle-séma, migráció, drift-teszt). A védett feladat így kicsi, és nem ütközik a `packages/shared`-del. A közös Zod-sémák a használó feladatokba kerülnek:
  - a `modelId` és a `modelMap` az M1-T3-ba (`packages/shared/src/model-id.ts`);
  - az `authMode`/`credentialProvider` Zod-sémája és a credential-bemenet az M1-T11-be (MP2a);
  - az `engineConfig` az M3-MP5-be, ahol először használják.
- **Az M1 migrációja egy további oszlopot kap:** `agents.md_source jsonb NULL` (ADR 0012 7.). A migráció ezzel is additív marad.
- **A `CLAUDE_MODEL_ALIASES` helye** a `packages/shared/src/model-id.ts`, nem a `db/constants.ts`, mert nem DB-enum. A 10. pont konstans-listájából ez kikerül.
- **Az MP3 két feladatra bomlik:** az api-végpont (`M1-T13 feat/deepinfra-model-list`) és az agent-szerkesztő modellmezője (`M1-T14 feat/agent-model-field`). A YAML-biztos `model`-szerializálás az M1-T4 (`feat/agent-md`, ADR 0012) része.
- **A modell-listából a Claude-ID-k (`/^claude-/i`) kiesnek**, mert a DeepInfra-listában félrevezetők (a `model_map`-be úgysem kerülhetnek).
- **A YAML-biztonsági szabály (3. pont)** a `yes`/`no`/`on`/`off` értékekre a YAML 1.1 visszaolvasással teljesül (ADR 0012 5.3).
- **A `/health` publikus részletessége (8. pont utolsó bekezdése):** a döntést az ADR 0015 5. pontja hozta meg. Bejelentkezés nélkül csak `{ status, time }` megy ki, így a DeepInfra credential léte nem derül ki.

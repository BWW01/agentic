# 0011 – Modell-szolgáltatók: DeepInfra-modellek a Claude Agent SDK-n keresztül

**Státusz:** javasolt (2026-12-01, architect). Elfogadás: ember vagy orchestrator. Az M3-MP0 spike eredménye visszaigazolja vagy módosítja (10. pont).

## Kontextus

Az ember kérése: "az infrastruktúrában legyen annyi változás, hogy deepinfrás modelleket is lehessen használni, szóval lehessen modelt választani a setupban".

**A "setup" értelmezése (az architect saját értelmezése, nem az emberé):**
- a projekt és az agent konfigurációja: a credential, a projekt hitelesítési módja (`auth_mode`) és az agent `model` mezője;
- az env és a fejlesztői beállítás (`.env.example`, `docs/dev-setup.md`).

Nem jelent telepítő varázslót, és nem jelent globális, rendszerszintű modellválasztót. Ha az ember mást értett rajta, ezt az ADR-t újra kell nyitni.

Megkötések a meglévő döntésekből:
- **SPEC 2.3:** nem cél a "saját LLM-hívó réteg (minden a Claude Agent SDK-n megy)".
- **SPEC 8.5:** az SDK az `AgentEngine` interfész mögött van.
- **ADR 0002:** a runner a hoston fut, előfizetéses módban a bejelentkezett `claude` CLI-vel.
- **ADR 0005:** a `/health` a runner által a DB-be írt állapotból dolgozik.
- **`M0-T6-security.md` 1. és 2. találata:** a gyerekfolyamat env-je allowlist alapú legyen. Az `ANTHROPIC_BASE_URL`, az `ANTHROPIC_AUTH_TOKEN` és a `CLAUDE_CODE_USE_*` változót el kell távolítani vagy kontrollálni kell, mert egy idegen `ANTHROPIC_BASE_URL` a credentialt (akár a felhasználó OAuth tokenjét) más hostra küldené.
- **T3 (`feat/db-bootstrap`):** az első migráció (`0000_init`) most kerül merge-re. Minden további sémaváltozás új, védett migráció, emberi jóváhagyással.
- **M0 nem bővülhet.**

### Kutatás (csak hivatalos források, 2026-12-01)

**DeepInfra**
1. **Van Anthropic Messages-kompatibilis végpont**, kifejezetten Claude Code-hoz dokumentálva. [D1]
   - Base URL: `https://api.deepinfra.com/anthropic`, `/v1` nélkül, mert a Claude Code maga fűzi hozzá a `/v1/messages`-et.
   - Végpontok: `POST /anthropic/v1/messages`, `POST /anthropic/v1/messages/count_tokens`, `GET /anthropic/v1/models`, `GET /anthropic/v1/models/{model_id}`.
   - Hitelesítés: `Authorization: Bearer <kulcs>` vagy `x-api-key: <kulcs>`. A két modell-listázó végpont kulcs nélkül is működik.
   - A Claude Code-hoz ajánlott env: `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN` (vagy `ANTHROPIC_API_KEY`), `ANTHROPIC_MODEL`, `ANTHROPIC_DEFAULT_{FABLE,OPUS,SONNET,HAIKU}_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL`, `CLAUDE_CODE_MAX_CONTEXT_TOKENS`, `CLAUDE_CODE_MAX_OUTPUT_TOKENS`.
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
   - `GET https://api.deepinfra.com/anthropic/v1/models`: Anthropic-formátum, kulcs nélkül, lapozható (`limit` ≤ 1000). [D1] A dokumentált példa csak az `id` és a `max_input_tokens` mezőt használja. A pontos válaszsémát nem találtam a dokumentációban.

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
4. **A settings-fájlok `env` blokkja felülírja a shell env-et.** [C3] A `settingSources` alapértéke "CLI defaults (all sources)"; `[]` esetén a user/project/local settings nem töltődik be. [C6]
   - A `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST` "Set by host platforms that embed Claude Code". Bekapcsolva a Claude Code a settings-fájlokban figyelmen kívül hagyja a szolgáltató-, végpont- és hitelesítési változókat (`ANTHROPIC_BASE_URL`, `ANTHROPIC_API_KEY`, `CLAUDE_CODE_USE_*`). [C4]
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

**Amit a hivatalos dokumentáció NEM igazol, és az M3-MP0 spike-nak kell igazolnia:**
- a tool use teljes oda-vissza útja a DeepInfra Anthropic-végpontján (a Claude Code-integráció ezt implikálja, de kifejezetten nem írják le);
- hogy a `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` az `ANTHROPIC_AUTH_TOKEN`-t is eltávolítja;
- hogy a `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST` nem zavarja meg az előfizetéses módot, és tényleg figyelmen kívül hagy egy projekt `.claude/settings.json`-jában megadott `ANTHROPIC_BASE_URL`-t;
- milyen hibaüzenetet ad az SDK DeepInfra-oldali 401/402/429 esetén;
- mit ad a result üzenet `total_cost_usd` mezője ismeretlen modell-ID esetén;
- hogy a választott DeepInfra-modellek betartják-e a stage-keretet (átadó fájl, `VERDICT:` sor);
- hogy a `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1` szükséges-e, vagy árt-e.

## Opciók

**A. Motor**
1. **SDK a DeepInfra Anthropic-végpontján** (`ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN`, minden modell-slot leképezve).
   - Előny: ugyanaz az `AgentEngine`-implementáció, eszközkészlet, jogosultságkezelés, session és subagent, mint előfizetéses vagy API kulcsos módban. Nincs SPEC 2.3-ütközés.
   - Hátrány: az Anthropic ezt nem támogatja. Egy SDK-frissítés új beta-mezőket küldhet, amelyeket a DeepInfra elutasít.
2. **Saját motor a DeepInfra OpenAI-végpontjára**, saját tool-loop.
   - Becsült méret: a Read, Write, Edit, Grep, Glob és Bash eszközök újraírása worktree-be zárt útvonalkezeléssel, whitelist-jogosultság, folyamatcsoport-kill és kimenet-csonkolás. Ehhez jön az OpenAI tool-call loop, a stream → RunEvent leképezés, a `maxTurns`, a kontextuskezelés (tömörítés nélkül), a usage és a költség. Kb. 1500–2500 sor kód és teszt, 4–6 feladat.
   - Elveszik: subagentek, a `CLAUDE.md`-memória betöltése, tömörítés, hookok, MCP, TodoWrite, session-folytatás. Saját biztonsági felület keletkezik (útvonal-kitörés, shell).
   - **Ütközik a SPEC 2.3-mal**, és dupla karbantartást jelent.
3. Helyi proxy (pl. LiteLLM) a runner mellett. Új futó komponens, új függőség, és az 1. opció kockázatai sem tűnnek el. Elvetve.

**B. Adatmodell**
1. **Az `auth_mode` enum bővítése `deepinfra` értékkel**, és egy `provider` oszlop a credentialön.
2. Külön `projects.provider` (`anthropic` | `deepinfra`) az `auth_mode` mellett. Ez érvénytelen kombinációkat enged (`deepinfra` + `subscription`), és két mezőt kell együtt validálni.

**C. Modellválasztás**
1. Az agent `model` mezőjébe közvetlenül DeepInfra-ID kerül. Ekkor ugyanaz az agent előfizetéses projektben elromlik, és a könyvtár projektfüggővé válik.
2. **Projekt-szintű modell-térkép:** az agent `model` mezője alias marad (`inherit`/`opus`/`sonnet`/`haiku`), és a projekt térképe oldja fel DeepInfra-ID-re. Ez megegyezik a Claude Code saját `ANTHROPIC_DEFAULT_*_MODEL` mechanizmusával. Ha az agentnek egyedi DeepInfra-modell kell, teljes ID-vel rögzíthető.

**D. Modell-lista**
1. Statikus lista a kódban. A DeepInfra modell-ID-k gyakran változnak (dátumos verzió-utótagok), ezért gyorsan elavulna.
2. **Dinamikus lista a DeepInfra publikus, kulcs nélküli `GET /anthropic/v1/models` végpontjáról**, az api-n át, gyorsítótárral, szabad szöveges tartalékkal.

## Döntés

### 1. Motor: az SDK a DeepInfra Anthropic-végpontján (A1)
- Nem készül második `AgentEngine`-implementáció. A meglévő SDK-motor a provider szerint más env-et és `model` opciót kap.
- **Kapu:** az M3 első feladata egy spike (M3-MP0, 10. pont). Ha a tool use vagy a jogosultság-kezelés DeepInfra mellett nem működik megbízhatóan, a `deepinfra` mód nem kerül élesítésre, és a saját motorról (A2) új ADR és SPEC 2.3-módosítás dönt, emberi jóváhagyással.

### 2. Szolgáltató-modell (B1)
- `auth_mode` enum: `subscription` | `api_key` | **`deepinfra`**. Az `api_key` jelentése változatlan: Anthropic API kulcs.
- Új enum `credential_provider`: `anthropic` | `deepinfra`. Új oszlop: `credentials.provider credential_provider NOT NULL DEFAULT 'anthropic'`.
- Validáció (api, Zod, `packages/shared`):
  - `auth_mode = api_key` → a credential kötelező, és `provider = anthropic`;
  - `auth_mode = deepinfra` → a credential kötelező, és `provider = deepinfra`; a `model_map.default` is kötelező;
  - `subscription` → a credential és a `model_map` mentéskor `null`-ra áll, hogy ne maradjon félrevezető érték. `api_key` módban ugyanígy a `model_map`.
- Kulcsformátum mentéskor:
  - `anthropic` credentialnél kötelező az `sk-ant-` előtag;
  - `deepinfra` credentialnél **tilos az `sk-ant-` előtag**, hogy egy Anthropic-kulcs ne juthasson harmadik félhez;
  - mindkettőnél 16–512 karakter, nyomtatható ASCII, szóköz és vezérlőkarakter nélkül.

### 3. Modellválasztás (C2)
- **Agent (`agents.model`)**: a SPEC szerint `inherit` / `sonnet` / `opus` / `haiku` vagy teljes modell-ID.
  - Szigorú formátum: `^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$`. Ez kizárja az újsort és a szóközt, mert az érték az `.md` frontmatterbe és az env-be is bekerül.
  - Két teljes-ID-fajtát különböztetünk meg:
    - Claude-ID: `claude-` előtag. Csak `subscription` és `api_key` projektben futtatható.
    - DeepInfra-ID: minden más teljes ID, jellemzően `org/Model-Name`, `MODEL:VERSION` vagy `deploy_id:…` [D2]. Ide tartozik a DeepInfra `anthropic/…` előtagú, továbbárult Claude-modellje is. Csak `deepinfra` projektben futtatható.
- **Projekt (`projects.model_map jsonb NULL`)**, csak `deepinfra` módban:
  ```
  { default: { id, contextTokens|null },
    opus?:   { id, contextTokens|null },
    sonnet?: { id, contextTokens|null },
    haiku?:  { id, contextTokens|null } }
  ```
  - Az `id` ugyanazzal a regexszel validálódik, és nem lehet Claude-ID.
  - A `contextTokens` pozitív egész vagy `null`; a UI a modell-listából (`max_input_tokens`) tölti ki.
- **Feloldás stage-enként (runner)**, `deepinfra` projektben:
  | agent `model` | feloldott DeepInfra-ID |
  |---|---|
  | `null` / `inherit` | `model_map.default` |
  | `opus` / `sonnet` / `haiku` | `model_map[alias]`, ha nincs, `model_map.default` |
  | DeepInfra-ID | maga az ID (`contextTokens` csak akkor, ha egyezik egy térkép-bejegyzéssel) |
  | Claude-ID | **nem futtatható**: a run `paused`, üzenet: „Az agent modellje Claude-modell, DeepInfra projektben nem használható. Állítsd `inherit`-re vagy aliasra.” |

  - `subscription` és `api_key` projektben a DeepInfra-ID ugyanígy `paused` állapotot ad.
  - A Claude-ID tiltásának oka: a DeepInfra a puszta `claude-…` ID-t is kiszolgálná, fizetősen, és ez meglepő költséget okozna. Aki a DeepInfrán keresztül akar Claude-ot, kifejezetten `anthropic/…` ID-t választ.
- A feloldott ID kerül az SDK `model` opciójába **és minden modell-slotba** (5. pont). Egy stage így egyetlen modellen fut, subagentekkel együtt. Anthropic-ID nem juthat a DeepInfrához.
- **Modell-lista:** új végpont, `GET /providers/deepinfra/models` (bejelentkezés kell).
  - Az api szerveroldalon a beégetett `https://api.deepinfra.com/anthropic/v1/models?limit=1000` URL-t hívja, **kulcs nélkül**.
  - 5 s timeout, `redirect: 'error'`, 2 MiB válaszkorlát.
  - A Zod csak az `id`-t (a fenti regexszel) és az opcionális `max_input_tokens`-t veszi át; minden más mező eldobódik.
  - 10 perces memóriabeli cache.
  - Válasz: `{ models: [{ id, maxInputTokens|null }], fetchedAt, stale: boolean }`.
  - Hiba esetén `502`, új hibakóddal: `UPSTREAM_UNAVAILABLE` (ADR 0009-bővítés).
- **UI:**
  - kereshető listát mutat, és **szabad szöveges ID-t is elfogad** (privát `deploy_id:` modellek, elavult lista). Ilyenkor figyelmeztet: „Nem szerepel a DeepInfra listájában.”;
  - a listán nincs tool-támogatási jelzés, mert a DeepInfra API ezt nem adja. A UI szövege jelzi, hogy nem minden modell alkalmas eszközhasználatra.

### 4. Credential-tárolás
Változatlan (SPEC 4.1, 8.1): AES-256-GCM a `MASTER_KEY`-jel, a titkosított mező neve marad `encrypted_api_key`.
- A DeepInfra-kulcs nem kerül env-fájlba: **nincs `DEEPINFRA_API_KEY` env-változó**.
- A kulcs csak credentialként létezik a DB-ben, és csak a runner fejti vissza, közvetlenül az SDK-hívás előtt.

### 5. Gyerekfolyamat-env: allowlist (a T6 security 1–2. találatának teljesítése)
Egyetlen belépési pont: `buildEngineEnv(mode, ctx)`.
- Ez váltja a `buildSubscriptionEnv`-et. A health-ellenőrzés a `subscription` ágat használja.
- Az SDK `options.env`-ként kapja, ami a dokumentáció szerint **lecseréli** az örökölt env-et [C6].

**a) Örökölhető a runner env-jéből (minden mód):**
- Mindig: `PATH` (relatív és üres elemek nélkül), `HOME`, `USER`, `LOGNAME`, `SHELL`, `LANG`, `LC_*`, `TERM`, `TZ`, `TMPDIR`, `XDG_RUNTIME_DIR`.
- Csak ha be vannak állítva (az üzemeltető hálózati beállítása): `HTTPS_PROXY`, `HTTP_PROXY`, `NO_PROXY` és kisbetűs párjaik, valamint `NODE_EXTRA_CA_CERTS`.
- **Minden más eldobódik**, köztük az összes `ANTHROPIC_*`, `CLAUDE_CODE_*`, `AWS_*`, `GOOGLE_*`, `AZURE_*`, `DATABASE_URL`, `MASTER_KEY`, `SESSION_SECRET` és `ADMIN_PASSWORD_HASH`.

**b) Minden módban a runner állítja be:**
| Változó | Érték | Indok |
|---|---|---|
| `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST` | `1` | settings-fájl nem írhatja felül a végpontot vagy a credentialt [C4] (a spike igazolja) |
| `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` | `1` | a Bash eszköz nem látja a kulcsot [C4] |
| `DISABLE_AUTOUPDATER` | `1` | futás közben nincs önfrissítés |

**c) Módonként:**
| Mód | Beállítja | `CLAUDE_CONFIG_DIR` |
|---|---|---|
| `subscription` | semmi továbbit | a runner env-jéből örökölt érték, ha van (különben `~/.claude`), mert itt a login él |
| `api_key` | `ANTHROPIC_API_KEY=<visszafejtett kulcs>` | **izolált**: `<RUNNER_STATE_DIR>/claude-config/api_key` |
| `deepinfra` | lásd lent | **izolált**: `<RUNNER_STATE_DIR>/claude-config/deepinfra` |

**`deepinfra` mód:**
| Változó | Érték |
|---|---|
| `ANTHROPIC_BASE_URL` | **`https://api.deepinfra.com/anthropic`**, kódbeli konstans (`DEEPINFRA_ANTHROPIC_BASE_URL`). Nem env-ből, nem DB-ből és nem settingsből jön; az allowlistnek ez az egyetlen megengedett értéke. |
| `ANTHROPIC_AUTH_TOKEN` | a visszafejtett DeepInfra-kulcs (Bearer; [D1] szerint támogatott; a hitelesítési sorrendben a 2. [C5]) |
| `ANTHROPIC_MODEL`, `ANTHROPIC_DEFAULT_OPUS_MODEL`, `ANTHROPIC_DEFAULT_SONNET_MODEL`, `ANTHROPIC_DEFAULT_HAIKU_MODEL`, `ANTHROPIC_DEFAULT_FABLE_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL` | mind a stage feloldott DeepInfra-ID-je (3. pont) |
| `CLAUDE_CODE_MAX_CONTEXT_TOKENS` | a feloldott bejegyzés `contextTokens` értéke; ha `null`, nincs beállítva |
| `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` | `1` |
| `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS` | `1` (kevesebb 400-as hiba nem Anthropic upstreamen; a spike igazolja, hogy kell-e) |
| `CLAUDE_CODE_ATTRIBUTION_HEADER` | `0` |

**Invariánsok, mindegyikhez unit teszt:**
- Az `ANTHROPIC_BASE_URL` **csak** `deepinfra` módban és csak a konstans értékkel szerepel a kimenetben, akkor is, ha a runner env-jében más érték van.
- `deepinfra` módban az `ANTHROPIC_BASE_URL` **soha nem szerepelhet `ANTHROPIC_AUTH_TOKEN` nélkül**. Ha a kulcs hiányzik vagy üres, a builder hibát dob, és nem indul SDK-hívás. Ez zárja ki, hogy a mentett OAuth-login a DeepInfrához kerüljön [C1].
- Izolált módban a runner indításkor ellenőrzi, hogy a config könyvtárban nincs `.credentials.json`. Ha van, hibát ad, és a futás nem indul. A könyvtár `0700` jogosultsággal jön létre.
- `subscription` módban egyetlen `ANTHROPIC_*` változó sincs a kimenetben.
- A `DATABASE_URL`, a `MASTER_KEY`, a `SESSION_SECRET` és az `ADMIN_PASSWORD_HASH` semmilyen módban nincs a kimenetben.

Az SDK `settingSources` és `pathToClaudeCodeExecutable` beállítását az M3 SDK-feladata dönti el (T6 security 2., 5. és 6.).
- Ez az ADR csak azt rögzíti, hogy a végpont és a credential settings-fájlból ne jöhessen. Ezt a `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST` biztosítja.
- Ha a spike szerint ez nem elég, a `deepinfra` mód `settingSources: []`-szel fut.

### 6. Költség, usage, hibák
- `deepinfra` módban a tokenek (`input_tokens`, `output_tokens`) mentődnek. A `runs.total_cost_usd` **`null`**, mert az SDK költségszámítása Claude-árakra épül, és ismeretlen ID-re nem megbízható. A DeepInfra-árazásból számolt költség MVP+ javaslat.
- Hibaleképezés (a pontos SDK-hibaformát a spike rögzíti). Automatikus újrapróbálkozás nincs (SPEC 7.5 szellemében).
  - DeepInfra 401/403 → a run `paused`: „A DeepInfra kulcs érvénytelen vagy visszavonták.”
  - 402 vagy egyenleghiány → `paused`: „Elfogyott a DeepInfra egyenleg.”
  - 429 → `paused`, ugyanúgy, mint az előfizetési limitnél.
  - Ismeretlen modell (404 `not_found_error`) → `paused`: „A modell nem érhető el a DeepInfrán.”
- Redakció: a runner az aktív credential **pontos értékét** is redaktálja minden RunEventben és logban. Ok: a DeepInfra-kulcsnak nincs ismert előtagja, amire a meglévő `sk-ant-` minta illene. Ez az `api_key` módra is érvényes.

### 7. `/health` és CLI-állapot
- **A `claudeAuth` check (ADR 0005) változatlan.**
  - Továbbra is a `subscription` env-vel fut, és csak az előfizetéses módról szól. A UI szövege: „Csak előfizetéses projektekhez szükséges.”
  - Az összesített `status` szabálya MVP-ben nem változik.
- **Új check: `checks.deepinfra`**, értékkészlete `ok` | `unreachable` | `not_configured` | `unknown`, mezői `checkedAt` és `message`.
  - A runner (ADR 0005 mintájára) 5 percenként, 5 s timeouttal, **kulcs nélkül** lekéri: `GET https://api.deepinfra.com/anthropic/v1/models?limit=1`.
  - Csak akkor fut, ha van legalább egy `provider = deepinfra` credential; különben `not_configured`.
  - Az eredmény a `runner_heartbeat.provider_checks jsonb NULL` oszlopba kerül, csak whitelistelt mezőkkel.
  - `unreachable` → az összesített `status` `degraded`.
  - A kulcs érvényességét a health nem ellenőrzi, mert az pénzbe kerülhet, és a kulcsot a health-útvonalon kellene visszafejteni. Az érvénytelen kulcs futáskor `paused` állapotot ad (6. pont).

### 8. Sémaváltozás: egyetlen, additív migráció
A T3 `0000_init` migrációja után a következő migráció (a sorszámot a drizzle-kit adja, várhatóan `0001_…`) az M1 első feladatában (M1-MP1) készül:
1. `ALTER TYPE auth_mode ADD VALUE 'deepinfra'`. PG 16-ban tranzakcióban is futtatható, de az új érték ugyanabban a tranzakcióban nem használható; a migráció nem is használja.
2. `CREATE TYPE credential_provider AS ENUM ('anthropic','deepinfra')`, majd `credentials.provider credential_provider NOT NULL DEFAULT 'anthropic'`.
3. `projects.model_map jsonb NULL`.
4. `runner_heartbeat.provider_checks jsonb NULL`.

- Mind additív, adatmigráció nincs.
- Védett fájl (`**/migrations/**`), ezért emberi jóváhagyás kell.
- A `constants.ts` új listái: `AUTH_MODES` + `deepinfra`, `CREDENTIAL_PROVIDERS`, `DEEPINFRA_HEALTH_STATUSES`.

### 9. Új env (SPEC 10.)
- `RUNNER_STATE_DIR` (opcionális, alapértelmezés: `~/.local/state/agent-studio`): az izolált `CLAUDE_CONFIG_DIR`-ek helye. Csak a runner olvassa.
- **A DeepInfra base URL szándékosan nem konfigurálható** (nincs `DEEPINFRA_BASE_URL`).

### 10. Mérföldkövek és feladatok (M0 nem változik)
| MK | Feladat | Tartalom | Védett | Security-review |
|---|---|---|---|---|
| M1 | **M1-MP1 `feat/model-providers-schema`** | migráció (8.), `constants.ts`, Drizzle-séma, közös Zod-sémák (`authMode`, `credentialProvider`, `modelId`, `modelMap`, credential-bemenet előtag-szabályokkal), drift-teszt | **IGEN** | igen |
| M1 | **M1-MP2 `feat/credentials-api-ui`** | `GET/POST/DELETE /credentials` providerrel (titkosítás `MASTER_KEY`-jel, csak `last4` jön vissza), `/settings` credential-kezelő provider-választóval | nem | **igen** |
| M1 | **M1-MP3 `feat/deepinfra-model-list`** | `GET /providers/deepinfra/models` (3.), `UPSTREAM_UNAVAILABLE` hibakód (ADR 0009), az agent-szerkesztő modell-mezője: alias-választó + szabad ID + DeepInfra-lista választó | nem | igen (kimenő HTTP) |
| M2 | **M2-MP4 `feat/project-deepinfra-mode`** | a projekt-szerkesztőben a `deepinfra` mód, provider szerint szűrt credential-választó, `model_map`-szerkesztő a listával; mentési validációk (2.); figyelmeztető szöveg a nem támogatott útvonalról és az adatkezelésről | nem | igen |
| M3 | **M3-MP0 spike (ember + developer)** | valódi DeepInfra-kulccsal, kézzel, CI-n kívül: a "NEM igazolt" lista minden pontja; eredmény a handoffba és ennek az ADR-nek a kiegészítésébe | nem | – |
| M3 | **M3-MP5 `feat/engine-env-allowlist`** | `buildEngineEnv` (5.), izolált config könyvtárak, `RUNNER_STATE_DIR`, értékalapú redakció, a modell-feloldás (3.) tiszta függvényként, unit tesztekkel; a T6 security 1., 2., 5. és 6. pontjának lezárása | `.env.example` → **IGEN** | **igen** |
| M3 | **M3-MP6 `feat/deepinfra-health-errors`** | `checks.deepinfra` (7.), hibaleképezés `paused`-ra (6.), `total_cost_usd = null`, UI-jelzések | nem | igen |

- Az M3-MP5 az M3 SDK-motor feladata előtt vagy azzal együtt készül. Az első SDK-session feltétele (T6 security) változatlanul érvényes.
- **Nem cél:** saját motor (A2), OpenAI-végpont, OpenRouter vagy más szolgáltató, a költség DeepInfra-árakból, a kulcs ellenőrzése mentéskor, globális (rendszerszintű) alapértelmezett modell, modellenkénti tool-képesség adatbázis.

## Következmények
- **Pozitív:**
  - egy motor, egy jogosultsági modell, és a SPEC 2.3 sértetlen;
  - a DeepInfra-mód teljesen elkülönül (saját config könyvtár, saját credential-típus);
  - az `ANTHROPIC_BASE_URL` csak kódbeli konstansból kerülhet a gyerek env-jébe. Ez a T6 security 1–2. találatát is lezárja.
- **Kockázat: nem támogatott útvonal** [C1]. Egy SDK- vagy Claude Code-frissítés új mezőt küldhet, amit a DeepInfra elutasít.
  - Mérséklés: rögzített SDK-verzió a `bun.lock`-ban, `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1`, és minden SDK-frissítés után kézi DeepInfra-füstteszt (a spike-szkript újrafuttatása).
- **Kockázat: modellminőség.** Nem minden DeepInfra-modell kezel jól eszközöket vagy hosszú stage-keretet. A hiányzó `VERDICT:` sor a meglévő szabály szerint `failed` stage-et ad (SPEC 7.4).
  - Mérséklés: UI-figyelmeztetés; a spike rögzíti a bevált modelleket a `docs/dev-setup.md`-ben (ajánlás, nem kód).
- **Kockázat: adatkezelés.** `deepinfra` módban a munkaterület tartalma (kód, `CLAUDE.md`, task spec) harmadik félhez kerül.
  - A projekt-szerkesztő figyelmeztet, és a `.env` kizárásának szabálya (SPEC 8.1) itt különösen fontos.
- **Kockázat: a kulcs a Bash eszközből.**
  - A `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` csak név és érték alapján ismer fel credentialt [C4], ezért a spike-nak igazolnia kell, hogy az `ANTHROPIC_AUTH_TOKEN` eltűnik.
  - A felhasználó `~/.claude/.credentials.json`-ja (előfizetéses login) a Bash-jogú agent számára továbbra is olvasható. Ez nem új kockázat, és nem a DeepInfra-mód okozza; az MVP+ Docker-sandbox kezeli.
- **Kockázat: kimenő HTTP az api-ból** (modell-lista). Kulcsot nem küld; fix URL, redirect tiltva, mérethatár és Zod. Az api konténernek kimenő HTTPS-re van szüksége az `api.deepinfra.com` felé.
- A `/health` CLI-állapota csak DeepInfrát használó üzemben `degraded`-et mutathat. Ez MVP-ben elfogadott, a UI szövege magyarázza.
- Session-folytatás (`sdk_session_id`): a session az izolált config könyvtárban tárolódik, ezért folytatni csak ugyanabban a módban lehet. Módváltás után a stage új sessiont kezd.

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
- [C6] Agent SDK – TypeScript reference (`env`, `model`, `settingSources`, `pathToClaudeCodeExecutable`): https://code.claude.com/docs/en/agent-sdk/typescript
- [C7] Agent SDK – Overview (licenc, claude.ai-login megkötés): https://code.claude.com/docs/en/agent-sdk/overview
- [C8] Claude Code – Model configuration: https://code.claude.com/docs/en/model-config

## Emberi döntések (2026-12-01)
- **Adatkezelés:** a `deepinfra` mód elfogadható, ha a projekt beállításánál egyértelmű figyelmeztetés jelzi, hogy a workspace tartalma a DeepInfrához kerül; projektenként dönthető el.
- **Nem támogatott út:** az Agent SDK DeepInfra Anthropic-végpontra irányítása saját felelősségre vállalt; rögzített SDK-verzió és minden SDK-frissítés után kézi DeepInfra-próba kötelező.
- **Próba-kulcs:** van DeepInfra-fiók; az ember az M3-as kapupróbához (MP0) ad kulcsot, amelyet csak a runner környezetében használunk, sehova nem írunk le.

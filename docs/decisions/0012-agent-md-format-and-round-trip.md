# 0012 – Az agent `.md` formátum: parse, serialize, normalizálás, bájtazonos oda-vissza út

**Státusz:** elfogadva (2026-12-02, architect, M1 tervezés; az ember a döntést az orchestratorra delegálta)

## Kontextus
- **SPEC 9:**
  - `name` = `slug`; a `tools` vesszővel elválasztott lista;
  - üres vagy `inherit` `model` esetén a sor kimarad, a `model` mindig stringként olvasandó;
  - az AgentStudio-mezők `x-agent-studio-` előtaggal szerepelnek;
  - `parse(serialize(agent)) == agent` minden mezőre.
- **SPEC 12, M1 ✅:** „Egy importált `.md` agent módosítás nélküli exportja bájtra azonos (a frontmatter-sorrend normalizálása után).” A `model: "null"`-szerű értékek oda-vissza útja is azonos.
- **ADR 0011, 3. pont:** a serializer csak azt a `model` értéket idézi, amelyet egy YAML-parser nem stringként olvasna vissza.
- **A Claude Code subagent-formátuma** [CC1]:
  - kötelező: `name` (≤ 256 karakter, nincs benne `:`) és `description`;
  - a `tools` „comma-separated string … or a YAML list”, és ha hiányzik, a subagent „inherits every tool”;
  - sok további mező van: `disallowedTools`, `permissionMode`, `maxTurns`, `skills`, `mcpServers`, `hooks`, `memory`, `background`, `effort`, `isolation`, `color`, `initialPrompt`, `experimental`, …;
  - „Claude Code ignores a field it doesn't recognize without reporting an error.”
- **Gyakorlat:** a Claude Code `/agents` varázslója például `color` mezőt is ír. A valós fájlokban a `tools` lehet YAML-lista, a `description` lehet idézett, többsoros vagy példákkal teli szöveg.
- **Ismeretlen:** nem tudjuk, hogy a Claude Code szigorú YAML-parsert használ-e. Egy `description: Használd, ha: …` sor (plain scalar `: `-tal) szigorú YAML szerint hibás, a Claude Code-ban viszont működhet.

A kérdés: hogyan legyen a mérföldkő feltétele (bájtazonosság csak sorrend-normalizálással) teljesíthető valós fájlokra, adatvesztés nélkül.

## Opciók
1. **Tisztán kanonikus serializer, az ismeretlen mezők eldobásával.**
   - Minden nem kanonikus stílusú fájlon elbukik (YAML-listás `tools`, idézett `description`).
   - A `color`, `hooks` stb. csendben elvész. Elvetve.
2. **Kanonikus serializer + az ismeretlen mezők nyers megőrzése.**
   - Az ismert mezők nem kanonikus stílusánál továbbra is elbukik. Elvetve.
3. **A teljes eredeti fájl tárolása, és változatlan agentnél annak visszaadása.**
   - Bármely mező szerkesztése után minden mező kanonikus lesz, a megőrzés „mindent vagy semmit”.
   - A sorrend-normalizálás így is külön szabály. Elvetve.
4. **Bejegyzésenkénti nyers megőrzés:**
   - minden felső szintű frontmatter-bejegyzés nyers szövege megmarad;
   - export: egy ismert mező nyers szövegét akkor használjuk, ha az értéke azóta nem változott, különben kanonikus alakot írunk;
   - az ismeretlen mezők mindig nyersen mennek ki. **Választva.**

## Döntés

### 1. Fájlszerkezet
- **Kódolás:** UTF-8. Érvénytelen bájtsor esetén a fájl elutasítva (`NOT_UTF8`). Az elején álló BOM eltávolításra kerül.
- **Sorvégek:** a CRLF és a magányos CR LF-re alakul. Ez a normalizálás része (6. pont).
- **Frontmatter:**
  - a fájlnak `---\n`-nel kell kezdődnie, különben `NO_FRONTMATTER`;
  - a frontmatter az első olyan későbbi sorig tart, amely pontosan `---` (záró szóköz nélkül); ha nincs ilyen sor, `UNTERMINATED_FRONTMATTER`;
  - mérete legfeljebb 64 KiB (`FRONTMATTER_TOO_LARGE`), és ez a YAML-parse **előtt** ellenőrződik.
- **Törzs:** a záró `---\n` utáni teljes szöveg **bájtra változatlanul** a `system_prompt`. Nincs trimelés, a vezető üres sor és a záró újsor is megmarad. Legfeljebb 200 000 karakter.

### 2. Bejegyzésekre bontás (nyers szöveg)
- **Bejegyzés-kezdő sor:** amely illeszkedik a `^([A-Za-z_][A-Za-z0-9_-]*):(?:[ \t]|$)` mintára.
- **Folytatósor:** minden más sor (behúzott sor, üres sor, `#` komment, 0. oszlopos `- elem`). A folytatósor az előző bejegyzéshez tartozik.
- **Preambulum:** az első kulcs előtti sorok (komment, üres sor).
- **Nyers szöveg:** minden bejegyzés nyers szövege a kezdősortól a következő bejegyzés kezdősoráig tart, záró `\n`-nel.
- **Hibák:**
  - ismétlődő kulcs: `DUPLICATE_KEY`;
  - ha egy ismert bejegyzés YAML-ként nem pontosan egy kulcsot ad: `INVALID_YAML`;
  - legfeljebb 100 bejegyzés.

### 3. Ismert és egyéb kulcsok
- **Ismert kulcsok, kanonikus sorrendben:**
  1. `name`
  2. `description`
  3. `tools`
  4. `model`
  5. `x-agent-studio-name`
  6. `x-agent-studio-max-turns`
  7. `x-agent-studio-tags`
  - A megjelenített név (`agents.name`) a SPEC 9 listáján nem szerepel. Nélküle azonban a `parse(serialize(agent)) == agent` a `name` mezőre nem teljesülne, ezért kapja az `x-agent-studio-name` kulcsot (a SPEC 9 szellemében AgentStudio-specifikus mező).
  - A SPEC `max_turns` és `tags` mezőjéhez rögzített kulcsnevek: `x-agent-studio-max-turns` és `x-agent-studio-tags`.
- **Fenntartott előtag:** minden más `x-agent-studio-*` kulcs hiba (`RESERVED_KEY`), hogy egy elírás ne vesszen el csendben.
- **Egyéb kulcsok** (pl. `color`, `permissionMode`, `maxTurns`, `hooks`, `mcpServers`):
  - nem értelmezzük őket, csak a nyers szövegüket őrizzük meg;
  - az AgentStudio futásra nincsenek hatással (a runner a domain-mezőkből építi az SDK-opciókat, és `settingSources: []`, ADR 0011).

### 4. Értékek olvasása (ismert kulcsok)
- **Parse:** bejegyzésenként a `yaml` csomag `parseDocument`-jével, **`schema: 'failsafe'`** sémával. Ebben minden skalár string, így a `model: null`, a `name: 123` és az `x-agent-studio-max-turns: 30` is stringként jön, és a SPEC 9 „mindig string” szabálya automatikusan teljesül.
- **Engedékeny tartalék:** ha a YAML-parse hibát ad, és a bejegyzés egyetlen sor (`kulcs: maradék`), egy string-típusú ismert kulcs értéke a `maradék` szóközök nélkül. Ilyen kulcs a `name`, a `description`, a `model` és az `x-agent-studio-name`. Más esetben `INVALID_YAML` (a mező nevével).
- **YAML alias, anchor és explicit tag** (`&`, `*`, `!`) egy ismert kulcs értékében: `INVALID_FIELD`. Nincs rájuk szükség, és így alias-bomba sem lehetséges.

| Kulcs | Olvasás | Validáció | Hiányzó érték |
|---|---|---|---|
| `name` | string | slug-regex (`SLUG_PATTERN`), 1–64 karakter | `MISSING_FIELD` |
| `description` | string, változatlanul | trimelve nem üres, ≤ 8192 karakter | `MISSING_FIELD` |
| `tools` | vesszős string (`,` mentén, elemenként trim, üres elem kiesik) vagy stringek YAML-listája | elem: 1–200 nyomtatható karakter, nincs benne `,` és sortörés; ≤ 100 elem; nincs ismétlődés | `[]` |
| `model` | string, trimelve | `''` és `inherit` → `null`; különben az ADR 0011 `modelIdSchema` (alias vagy teljes ID) | `null` |
| `x-agent-studio-name` | string, trimelve | 1–200 karakter | = `slug` |
| `x-agent-studio-max-turns` | string, `^[0-9]{1,4}$` | egész, 1–1000 | `30` (`DEFAULT_AGENT_MAX_TURNS`) |
| `x-agent-studio-tags` | mint a `tools` | elem: `^[\p{L}\p{N}][\p{L}\p{N}_-]{0,49}$`u, ≤ 20 elem, nincs ismétlődés | `[]` |

- Az `inherit` a domainben `null`. Mindkettő azt jelenti, hogy „a modellt nem adjuk meg” (SPEC 7.3), illetve DeepInfra módban `model_map.default` (ADR 0011). A `default` és a többi alias változatlanul megmarad. A SPEC 9 „`inherit` → kimarad” szabálya így ütközés nélkül teljesül a `parse(serialize(a)) == a` követelménnyel.
- Ugyanez a Zod-validáció érvényes az API-bemenetre is (`packages/shared`): az UI-ban létrehozott és az importált agent ugyanazokat a szabályokat követi.

### 5. Szerializálás: `serializeAgentMd(agent, mdSource | null)`
1. Kimenet: `---\n` + [preambulum, ha van `mdSource`] + az ismert kulcsok kanonikus sorrendben + az egyéb bejegyzések az `mdSource`-beli sorrendjükben + `---\n` + `system_prompt`.
2. Egy ismert kulcs kiírása:
   - **(a) nyers:** ha az `mdSource`-ban van ilyen bejegyzés, és a nyers szövegből a 4. pont szerint olvasott érték mélyen egyenlő az agent mostani értékével, a nyers szöveg megy ki változatlanul;
   - **(b) kihagyás:** különben, ha az érték egyenlő a „hiányzó érték” oszlop értékével (pl. `tools = []`, `model = null`, `max_turns = 30`, `name == slug`), a sor kimarad. A `name` és a `description` sosem marad ki;
   - **(c) kanonikus:** különben `kulcs: <skalár>\n`. A listák `elemek.join(', ')` alakban, egyetlen skalárként.
3. **Kanonikus skalár:**
   - plain, ha mind teljesül:
     - nem üres, egysoros, és nincs elején vagy végén szóköz;
     - nincs benne vezérlőkarakter;
     - nem kezdődik a `- ? : , [ ] { } # & * ! | > ' " % @` és a `` ` `` karakterek egyikével;
     - nincs benne `: ` és ` #`, és nem végződik `:`-ra;
     - **a `kulcs: érték` sort a `yaml` alapértelmezett (core) sémájával visszaolvasva pontosan ugyanazt a stringet kapjuk.** Ez szűri ki a `null`, `true`, `123`, `1e5` stb. értékeket;
   - különben `JSON.stringify(érték)`: a JSON-string érvényes YAML double-quoted skalár.
   - A szabály minden string mezőre érvényes, a `name`-re is (a `123` vagy `1e5` slug idézett lesz). A `model`-re ez pontosan az ADR 0011 3. pontja.
4. Egyéb bejegyzés mindig nyersen megy ki, változatlanul.
5. **A preview és az export ugyanaz a függvény**, a `packages/shared`-ben, böngészőben is futtatható (`@agent-studio/shared/agent-md`): az UI-előnézet bájtra azonos az exporttal.

### 6. Normalizálás és a garancia
- **`normalizeAgentMd(text)`:**
  1. BOM eltávolítása;
  2. sorvégek LF-re;
  3. a frontmatter bejegyzésekre bontása (2. pont);
  4. átrendezés: preambulum, az ismert kulcsok kanonikus sorrendben, majd az egyéb bejegyzések eredeti sorrendben;
  5. összefűzés változatlan törzzsel.
- **Garancia (unit és API-teszt):**
  - minden érvényes `F` fájlra: `serializeAgentMd(parse(F).agent, parse(F).mdSource) === normalizeAgentMd(F)`;
  - ha `F` már kanonikus sorrendű és LF-es, akkor `=== F`.
  - A teszt valós stílusú, szintetikus mintafájlokon fut: YAML-listás `tools`, idézett és többsoros `description`, `color`, `hooks`, kommentek, CRLF, BOM, `model: "null"`, `model: null`, `name: "123"`.
- **`parse(serialize(a)) == a`** minden érvényes agentre a domain-mezőkön, `mdSource` nélkül és vele is (az egyéb bejegyzések nyers szövege is egyezik). A teszt táblás és generált (property-szerű) esetekkel készül.

### 7. Tárolás: `agents.md_source jsonb NULL`
- **Alak:** `{ v: 1, preamble: string, entries: [{ key: string, raw: string }] }`, a forrás sorrendjében, az ismert kulcsokkal együtt. A teljes méret ≤ 64 KiB.
- **Az import állítja be.** Felülíró importnál lecserélődik.
- **A PUT nem módosítja:** a kliens nem küldi, a szerver megtartja. Egy szerkesztett ismert mező az 5.2(a) szabály miatt automatikusan kanonikus alakban megy ki.
- **Verziózás:** része az `agent_versions.snapshot`-nak, visszaállításkor vele együtt áll vissza (ADR 0013).
- **Az UI-ban létrehozott agentnél `null`.**
- **Új, nullable oszlop:** additív eltérés a SPEC 4.1-től. Az ADR 0011 M1-MP1 migrációjába kerül (`docs/plan/M1.md` T2), így nincs külön védett migráció.
- **Szerkeszthetőség:** az egyéb mezőket M1-ben az UI nem szerkeszti, csak megmutatja az előnézetben. Törlésük vagy szerkesztésük javaslat (MVP+).

### 8. Import-figyelmeztetések (nem hibák)
- **`NO_TOOLS`:**
  - a fájlban nincs `tools`, ezért a Claude Code minden eszközt örököl, az AgentStudio viszont üres listával tárolja;
  - az AgentStudio-ban az üres lista „nincs eszköz” (fail-closed, SPEC 8.1). A futáskori pontos jelentést az M3 rögzíti.
- **`IGNORED_AT_RUNTIME`:**
  - egyéb mezők, amelyeket az AgentStudio futáskor figyelmen kívül hagy, de az exportban megmaradnak, és a terminálos Claude Code alkalmazza őket;
  - a `hooks`, `mcpServers`, `permissionMode`, `skills` és `disallowedTools` mezőket a UI kiemelten jelzi.
- **`CC_MAX_TURNS`:**
  - van `maxTurns` mező, de az AgentStudio az `x-agent-studio-max-turns`-öt használja;
  - a `maxTurns` egyéb mezőként megmarad.

## Következmények
- **Teljesül:** az M1 ✅ feltétele valós Claude Code-fájlokra is, az ismeretlen mezők elvesztése nélkül.
- **Új függőség:** `yaml` (eemeli/yaml) a `packages/shared`-ben. Indok:
  - nincs függősége, és böngészőben is fut [Y1];
  - van `failsafe` sémája és `parseDocument`-je hibalistával;
  - van alias-korlátja (`maxAliasCount`, alapértelmezés 100).
  - A pontos API-t (a `schema: 'failsafe'` opció, a `doc.errors`, a `YAMLMap` bejárása) a fejlesztő a hivatalos dokumentációból ellenőrzi.
- **Sémaváltozás:** új oszlop (`agents.md_source`) az M1-MP1 migrációban, védett fájl, emberi jóváhagyással.
- **Kockázat (nem bájtazonos esetek):** a kanonikus kiírás a megváltozott ismert mezőkre stílusváltást okozhat. Ez a feltétel szerint megengedett, mert a feltétel a módosítás nélküli exportról szól.
- **Kockázat (szigorúbb validáció):** a nem kebab-case `name` (pl. `Code_Reviewer`) importja hibát ad, mert a slug a fájlnév és az azonosító. A felhasználónak át kell neveznie. Automatikus átnevezés nincs, mert az elrontaná a bájtazonosságot.
- **Kockázat (exportált egyéb mezők):** egy importált `hooks` vagy `permissionMode: bypassPermissions` az exportban (és az M2/M3-ban a munkaterületre kiírt `.claude/agents/*.md`-ben) megmarad, és a terminálos Claude Code alkalmazza. Az AgentStudio futásait nem érinti (`settingSources: []`). Ezt a UI az előnézetben és az importnál kiemelten jelzi.
- **Nyitott javaslat:** a Claude Code natív `maxTurns` mezője helyettesíthetné az `x-agent-studio-max-turns`-öt. Ez SPEC 9-módosítás lenne, M1-ben nem.

## Források
- [CC1] Claude Code – Subagents (frontmatter mezők, `tools` formátuma és hiánya, ismeretlen mezők): https://code.claude.com/docs/en/sub-agents
- [Y1] `yaml` (eemeli) dokumentáció (`parseDocument`, opciók, `range`, sémák, függőségek): https://eemeli.org/yaml/

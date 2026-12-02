# 0012 – Az agent `.md` formátum: parse, serialize, normalizálás, bájtazonos oda-vissza út

**Státusz:** elfogadva (2026-12-02, architect, M1 tervezés; az ember a döntést az orchestratorra delegálta). Átdolgozva 2026-12-02-én a `docs/handoff/M1-plan-reviewer.md` (1–4. blokkoló, 2., 5., 6. javaslat) és a `docs/handoff/M1-plan-security.md` (K1, L4) alapján.

## Kontextus
- **SPEC 9:**
  - `name` = `slug`; a `tools` vesszővel elválasztott lista;
  - üres vagy `inherit` `model` esetén a sor kimarad;
  - a `model` mindig stringként olvasandó, és a serializer idézi, ha egy YAML-parser nem stringként olvasná vissza (pl. `null`, `true`, `no`, `123`);
  - az AgentStudio-mezők `x-agent-studio-` előtaggal szerepelnek;
  - `parse(serialize(agent)) == agent` minden mezőre.
- **SPEC 12, M1 ✅:** „Egy importált `.md` agent módosítás nélküli exportja bájtra azonos (a frontmatter-sorrend normalizálása után).” A `model: "null"`-szerű értékek oda-vissza útja is azonos.
- **ADR 0011, 3. pont:** a regex átengedi a `null`, `true`, `false`, `yes`, `no`, `on`, `off` és a számként értelmezhető értékeket. Ezeket a serializer idézi, a többit nem.
- **A Claude Code subagent-formátuma** [CC1]:
  - kötelező: `name` (≤ 256 karakter, nincs benne `:`) és `description`;
  - a `tools` „comma-separated string … or a YAML list”, és ha hiányzik, a subagent „inherits every tool”;
  - sok további mező van: `disallowedTools`, `permissionMode`, `maxTurns`, `skills`, `mcpServers`, `hooks`, `memory`, `background`, `effort`, `isolation`, `color`, `initialPrompt`, `experimental`, …;
  - „Claude Code ignores a field it doesn't recognize without reporting an error.”
- **Gyakorlat:** a Claude Code `/agents` varázslója például `color` mezőt is ír. A valós fájlokban a `tools` lehet YAML-lista, a `description` lehet idézett, többsoros vagy példákkal teli szöveg.
- **Ismeretlen:** nem tudjuk, milyen YAML-parsert (1.1 vagy 1.2, szigorú vagy engedékeny) használ a Claude Code. Egy `description: Használd, ha: …` sor szigorú YAML szerint hibás, a Claude Code-ban viszont működhet. Egy `yes` érték YAML 1.1 szerint boolean, YAML 1.2 szerint string.
- **Biztonság (security K1):** a nem megbízható, letöltött fájlban egy idézett vagy `?`-es kulcs (`"hooks":`, `? permissionMode`) a valódi YAML-parser számára felső szintű kulcs. Egy soralapú felbontó ezt elrejtheti, és az import-figyelmeztetés elmaradna.

A kérdés: hogyan legyen a mérföldkő feltétele (bájtazonosság csak normalizálással) teljesíthető valós fájlokra, adatvesztés nélkül, és úgy, hogy a parser ne láthasson kevesebbet, mint egy YAML-parser.

## Opciók
1. **Tisztán kanonikus serializer, az ismeretlen mezők eldobásával.**
   - Minden nem kanonikus stílusú fájlon elbukik (YAML-listás `tools`, idézett `description`).
   - A `color`, `hooks` stb. csendben elvész. Elvetve.
2. **Kanonikus serializer + az ismeretlen mezők nyers megőrzése.**
   - Az ismert mezők nem kanonikus stílusánál továbbra is elbukik. Elvetve.
3. **A teljes eredeti fájl tárolása, és változatlan agentnél annak visszaadása.**
   - Bármely mező szerkesztése után minden mező kanonikus lesz, a megőrzés „mindent vagy semmit”.
   - A sorrend-normalizálás így is külön szabály. Elvetve.
4. **Bejegyzésenkénti nyers megőrzés, a teljes dokumentum YAML-ellenőrzésével:**
   - minden felső szintű frontmatter-bejegyzés nyers szövege megmarad;
   - a felbontó kulcsai pontosan egyeznek egy valódi YAML-parse kulcsaival;
   - export: egy ismert mező nyers szövegét akkor használjuk, ha az értéke azóta nem változott, különben kanonikus alakot írunk;
   - az ismeretlen mezők mindig nyersen mennek ki. **Választva.**

## Döntés

### 1. Fájlszerkezet és karakterek
- **Kódolás:** szigorú UTF-8-dekódolás (`TextDecoder('utf-8', { fatal: true })`). Érvénytelen bájtsor: `NOT_UTF8`. Az elején álló BOM eltávolításra kerül.
- **Tiltott karakter:** a `U+0000` (NUL) a fájl bármely pontján `INVALID_CHARACTER`. A Postgres `text` és `jsonb` típusa nem tárolja, ezért a fájl még a DB előtt `invalid` lesz, és nem buktatja az import többi fájlját. A közös szabály a T1 `hasForbiddenChars` helpere (ADR 0014 7.), amely a magányos surrogate-ot is tiltja (szigorú dekódolás után ez amúgy sem fordulhat elő).
- **Sorvégek:** a CRLF és a magányos CR LF-re alakul (normalizálás, 6. pont).
- **Frontmatter:**
  - a fájlnak `---\n`-nel kell kezdődnie, különben `NO_FRONTMATTER`;
  - a frontmatter az első olyan későbbi sorig tart, amely pontosan `---`, záró szóköz nélkül: akár újsorral, akár a fájl végén újsor nélkül (`---<EOF>`). Ha nincs ilyen sor: `UNTERMINATED_FRONTMATTER`;
  - mérete (UTF-8 bájt) legfeljebb 64 KiB, legfeljebb 100 bejegyzéssel; bármelyik túllépése `FRONTMATTER_TOO_LARGE`. A bájtméret a YAML-parse **előtt** ellenőrződik.
- **Törzs:** a záró `---` sor sorvége utáni teljes szöveg **bájtra változatlanul** a `system_prompt`. `---<EOF>` esetén a törzs üres. Nincs trimelés, a vezető üres sor és a záró újsor is megmarad. Legfeljebb 200 000 karakter (`BODY_TOO_LARGE`), üres is lehet.

### 2. Bejegyzésekre bontás és a YAML-ellenőrzés
**a) Lexikális szabály a 0. oszlopra.** A frontmatter minden olyan sora, amely nem szóközzel vagy tabbal kezdődik, csak ezek egyike lehet:
- bejegyzés-kezdő sor: `^([A-Za-z_][A-Za-z0-9_-]*):(?:[ \t]|$)`;
- üres sor;
- `#`-komment;
- `-` vagy `- ` kezdetű listaelem.

Minden más 0. oszlopos sor `INVALID_YAML`. Ilyen például az idézett kulcs (`"hooks":`, `'hooks':`), a `? kulcs`, a `kulcs :`, a pontot tartalmazó kulcs (`a.b:`), a `%YAML`/`%TAG` direktíva és a `...` sor.

**b) Bejegyzések:**
- **folytatósor:** minden nem bejegyzés-kezdő sor, és az előző bejegyzéshez tartozik;
- **preambulum:** az első kulcs előtti sorok. **Csak üres és `#`-komment sor lehet**, más tartalom `INVALID_YAML`;
- **nyers szöveg:** a kezdősortól a következő bejegyzés kezdősoráig tart, záró `\n`-nel;
- a kulcsok nyilvántartása `Map`-ben (vagy `Object.create(null)`-ban) történik, így a `__proto__` és a `constructor` kulcs nem okoz hamis ütközést vagy prototípus-szennyezést;
- ismétlődő kulcs: `DUPLICATE_KEY`.

**c) Teljes dokumentum-parse (security K1).** A frontmattert egyszer egészében is parse-oljuk:
- `parseDocument(fm, { schema: 'failsafe', uniqueKeys: true, maxAliasCount: 0, prettyErrors: false })`;
- az eredménynek hibamentesnek kell lennie, a gyökérnek blokk-mappingnek, és **a felső szintű kulcsok listájának (sorrenddel együtt) pontosan egyeznie kell a felbontó kulcsaival**. Ellenkező esetben `INVALID_YAML`.
- Az engedékeny tartalék (4. pont) esetén a teljes parse egy **ellenőrző dokumentumon** fut: ebben a tartalékkal olvasott, egysoros bejegyzések értéke egy semleges plain skalárra (`kulcs: x`) cserélődik. Így a tartalék sem rejthet el kulcsot.

**d) Bejegyzésenkénti parse.** Minden bejegyzést (az egyébeket is) külön is parse-olunk, ugyanazokkal az opciókkal. Pontosan egy kulcsot kell adnia, a kezdősor kulcsát. Az egyéb bejegyzés eredménye csak ellenőrzés, nem tárolódik.

**e) Tiltott YAML-szerkezetek.** Alias, anchor és explicit tag (`*`, `&`, `!`) a frontmatter **bármely** csomópontjában `INVALID_YAML`. Az ellenőrzés AST-bejárással, a `toJS` előtt fut.

**f) Kivételek.** Minden `yaml`-hívás `try`/`catch`-ben fut. Bármely kivétel (pl. `ReferenceError`, vagy `RangeError` a mély beágyazásnál) `INVALID_YAML`, üzenet nélkül. A parser szövege sem a válaszba, sem a logba nem kerül.

**g) Verzió.** `yaml` ≥ 2.2.2 (CVE-2023-2251), pontosan rögzítve, ajánlottan a 2.9.x.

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
  - a 2.c–e pont szerint ellenőrizzük őket, de az értéküket nem értelmezzük, csak a nyers szövegüket őrizzük meg;
  - az AgentStudio futásra nincsenek hatással (a runner a domain-mezőkből építi az SDK-opciókat, és `settingSources: []`, ADR 0011).

### 4. Értékek olvasása (ismert kulcsok)
- **Parse:** a 2.d pont szerinti bejegyzésenkénti parse eredménye, **`schema: 'failsafe'`** sémával. Ebben minden skalár string, így a `model: null`, a `name: 123` és az `x-agent-studio-max-turns: 30` is stringként jön, és a SPEC 9 „mindig string” szabálya automatikusan teljesül.
- **Engedékeny tartalék:** csak akkor használható, ha mind teljesül:
  - a bejegyzés saját parse-a hibát ad;
  - a bejegyzés egyetlen sor (`kulcs: maradék`);
  - a kulcs string-típusú ismert kulcs (`name`, `description`, `model`, `x-agent-studio-name`);
  - a `maradék` **nem** kezdődik a `"`, `'`, `[`, `{`, `|`, `>`, `&`, `*` vagy `!` karakterek egyikével;
  - a 2.c szerinti ellenőrző dokumentum hibamentes, és a kulcsai egyeznek.
  - Ilyenkor az érték a `maradék`, a két végén lévő szóközök nélkül. Más esetben `INVALID_YAML` (a mező nevével).
- **Listaelem:** a `tools` és a `tags` YAML-listájának minden eleme skalár kell legyen, különben `INVALID_FIELD`.

| Kulcs | Olvasás | Validáció | Hiányzó érték |
|---|---|---|---|
| `name` | string, trimelve | slug-regex (`SLUG_PATTERN`), 1–64 karakter | `MISSING_FIELD` |
| `description` | string, változatlanul | trimelve nem üres, ≤ 8192 karakter | `MISSING_FIELD` |
| `tools` | vesszős string (`,` mentén, elemenként trim, üres elem kiesik) vagy skalárok YAML-listája (elemenként trim) | elem: 1–200 nyomtatható karakter, nincs benne `,` és sortörés; ≤ 100 elem; nincs ismétlődés | `[]` |
| `model` | string, trimelve | `''` és `inherit` → `null`; különben az ADR 0011 `modelIdSchema` (alias vagy teljes ID) | `null` |
| `x-agent-studio-name` | string, trimelve | 1–200 karakter | = `slug` |
| `x-agent-studio-max-turns` | string, trimelve, `^[0-9]{1,4}$` | egész, 1–1000 | `30` (`DEFAULT_AGENT_MAX_TURNS`) |
| `x-agent-studio-tags` | mint a `tools` | elem: `^[\p{L}\p{N}][\p{L}\p{N}_-]{0,49}$`u, ≤ 20 elem, nincs ismétlődés | `[]` |

- Az `inherit` a domainben `null`. Mindkettő azt jelenti, hogy „a modellt nem adjuk meg” (SPEC 7.3), illetve DeepInfra módban `model_map.default` (ADR 0011). A `default` és a többi alias változatlanul megmarad.
- **Paritás az API-sémával (T3):** ugyanez a Zod-validáció érvényes az API-bemenetre.
  - A `slug`, a `name`, a `model` és a `tools`/`tags` elemei a sémában is trimelődnek; a `description` és a `systemPrompt` változatlan marad.
  - A `systemPrompt` üres is lehet.
  - Így az UI-ban létrehozott és az importált agent ugyanazokat a szabályokat követi, és a `parse(serialize(a)) == a` minden séma-kimenetre teljesül.

### 5. Szerializálás: `serializeAgentMd(agent, mdSource | null)`
1. Kimenet: `---\n` + [preambulum, ha van `mdSource`] + az ismert kulcsok kanonikus sorrendben + az egyéb bejegyzések az `mdSource`-beli sorrendjükben + `---\n` + `system_prompt`.
2. Egy ismert kulcs kiírása:
   - **(a) nyers:** ha az `mdSource`-ban van ilyen bejegyzés, és a nyers szövegből a 4. pont szerint olvasott érték mélyen egyenlő az agent mostani értékével, a nyers szöveg megy ki változatlanul;
   - **(b) kihagyás:** különben, ha az érték egyenlő a „hiányzó érték” oszlop értékével (pl. `tools = []`, `model = null`, `max_turns = 30`, `name == slug`), a sor kimarad. A `name` és a `description` sosem marad ki;
   - **(c) kanonikus:** különben `kulcs: <skalár>\n`. A listák `elemek.join(', ')` alakban, egyetlen skalárként mennek ki. Az `x-agent-studio-max-turns` plain decimális egész, idézőjel nélkül.
3. **Kanonikus string-skalár** (minden string mezőre, a `name`-re és a listák összefűzött alakjára is):
   - plain, ha mind teljesül:
     - nem üres, egysoros, és nincs elején vagy végén szóköz;
     - nincs benne vezérlőkarakter;
     - nem kezdődik a `- ? : , [ ] { } # & * ! | > ' " % @` és a `` ` `` karakterek egyikével;
     - nincs benne `: ` és ` #`, és nem végződik `:`-ra;
     - **a `kulcs: érték` sort a `yaml` `core` (YAML 1.2) és `yaml-1.1` sémájával is visszaolvasva mindkét esetben pontosan ugyanazt a stringet kapjuk.** Ez szűri ki a `null`, `~`, `true`, `yes`, `no`, `on`, `off`, `y`, `n`, `123`, `012`, `0o12`, `1e5`, `1_000`, `1:30` és a hasonló értékeket;
   - különben `JSON.stringify(érték)`: a JSON-string érvényes YAML double-quoted skalár.
   - A `model`-re ez pontosan a SPEC 9 és az ADR 0011 3. pontja: a YAML 1.1 bool- és számalakok is idézve mennek ki, minden más érték idézés nélkül.
4. Egyéb bejegyzés mindig nyersen megy ki, változatlanul.
5. **A preview és az export ugyanaz a függvény**, a `packages/shared`-ben, böngészőben is futtatható (`@agent-studio/shared/agent-md`): az UI-előnézet bájtra azonos az exporttal.

### 6. Normalizálás és a garancia
- **`normalizeAgentMd(text)`:**
  1. BOM eltávolítása;
  2. sorvégek LF-re;
  3. ha a záró `---` a fájl végén újsor nélkül áll, `---\n` lesz belőle;
  4. a frontmatter bejegyzésekre bontása (2. pont);
  5. átrendezés: preambulum, az ismert kulcsok kanonikus sorrendben, majd az egyéb bejegyzések eredeti sorrendben;
  6. összefűzés változatlan törzzsel.
- **Garancia (unit és API-teszt):**
  - minden érvényes `F` fájlra: `serializeAgentMd(parse(F).agent, parse(F).mdSource) === normalizeAgentMd(F)`;
  - ha `F` LF-es, BOM nélküli, kanonikus sorrendű, és a záró `---` után van újsor, akkor `=== F`.
  - A teszt valós stílusú, szintetikus mintafájlokon fut: YAML-listás `tools`, idézett és többsoros `description`, `color`, `hooks`, kommentek, CRLF, BOM, `model: "null"`, `model: null`, `name: "123"`, üres törzs `---\n`-nel és `---<EOF>`-fal.
- **`parse(serialize(a)) == a`** minden érvényes (a T3 sémáján átment) agentre a domain-mezőkön, `mdSource` nélkül és vele is (az egyéb bejegyzések nyers szövege is egyezik). A teszt táblás és generált (property-szerű) esetekkel készül.

### 7. Tárolás: `agents.md_source jsonb NULL`
- **Alak:** `{ v: 1, preamble: string, entries: [{ key: string, raw: string }] }`, a forrás sorrendjében, az ismert kulcsokkal együtt.
- **Méret:** a `preamble` és az összes `raw` **UTF-8 bájtösszege** legfeljebb 64 KiB. Ez ugyanaz a mérték, mint a frontmatter-limitnél; a JSON-kódolás többlete nem számít bele, így egy érvényes fájl `md_source`-a mindig átmegy a sémán.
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
  - a `hooks`, `mcpServers`, `permissionMode`, `skills` és `disallowedTools` mezőket a UI kiemelten jelzi. A 2. pont miatt ezek idézett vagy `?`-es kulccsal sem rejthetők el.
- **`CC_MAX_TURNS`:**
  - van `maxTurns` mező, de az AgentStudio az `x-agent-studio-max-turns`-öt használja;
  - a `maxTurns` egyéb mezőként megmarad.

## Következmények
- **Teljesül:** az M1 ✅ feltétele valós Claude Code-fájlokra is, az ismeretlen mezők elvesztése nélkül, és a felbontó nem láthat kevesebb kulcsot, mint egy YAML-parser.
- **Kimondott eltérések a SPEC-től** (a `SPEC.md`-ben `[ADR 0012]` jelöléssel):
  - **SPEC 12:** a bájtazonosság nemcsak a frontmatter-sorrend, hanem a BOM-eltávolítás, a CRLF/CR → LF és a fájlvégi záró `---` sorvégének normalizálása után értendő. Egy CRLF-es fájl exportja LF-es lesz.
  - **SPEC 9, `inherit`:** a változatlan, importált `model: inherit` sor nyersen megmarad az exportban; csak a kanonikus kiírás hagyja ki (5.2(b)).
  - **SPEC 9, `tools`:** a változatlan, importált YAML-listás `tools` listaként marad meg; a vesszős alak a kanonikus kiírásé.
  - **SPEC 9, kulcsnevek:** új `x-agent-studio-name`; a `max_turns` és a `tags` kulcsneve `x-agent-studio-max-turns` és `x-agent-studio-tags`; az `x-agent-studio-*` előtag fenntartott.
  - **SPEC 4.1:** az `inherit` `null`-ként tárolódik; új `agents.md_source` oszlop.
- **Új függőség:** `yaml` (eemeli/yaml) a `packages/shared`-ben. Indok:
  - nincs függősége, és böngészőben is fut [Y1];
  - van `failsafe`, `core` és `yaml-1.1` sémája, `parseDocument`-je hibalistával, valamint `uniqueKeys` és `maxAliasCount` opciója.
  - A pontos API-t (opciók, `doc.errors`, a `YAMLMap` és a `visit` AST-bejáró) a fejlesztő a hivatalos dokumentációból ellenőrzi.
- **Sémaváltozás:** új oszlop (`agents.md_source`) az M1-MP1 migrációban, védett fájl, emberi jóváhagyással.
- **Kockázat (szigorúbb a Claude Code-nál):** egzotikus, de a Claude Code által talán elfogadott fájlok `INVALID_YAML`-t kapnak (idézett kulcs, anchor, direktíva, több soron átnyúló flow-szerkezet). Ez szándékos (fail-closed).
- **Kockázat (nem bájtazonos esetek):** a kanonikus kiírás a megváltozott ismert mezőkre stílusváltást okozhat. Ez a feltétel szerint megengedett, mert a feltétel a módosítás nélküli exportról szól.
- **Kockázat (szigorúbb validáció):** a nem kebab-case `name` (pl. `Code_Reviewer`) importja hibát ad, mert a slug a fájlnév és az azonosító. A felhasználónak át kell neveznie. Automatikus átnevezés nincs, mert az elrontaná a bájtazonosságot.
- **Kockázat (exportált egyéb mezők):** egy importált `hooks` vagy `permissionMode: bypassPermissions` az exportban (és az M2/M3-ban a munkaterületre kiírt `.claude/agents/*.md`-ben) megmarad, és a terminálos Claude Code alkalmazza.
  - Az AgentStudio futásait nem érinti (`settingSources: []`).
  - A UI az előnézetben és az importnál kiemelten jelzi. Az M2 munkaterület-exportja előtt is jelezni kell (átvitt követelmény).
- **Nyitott javaslat:** a Claude Code natív `maxTurns` mezője helyettesíthetné az `x-agent-studio-max-turns`-öt. Ez SPEC 9-módosítás lenne, M1-ben nem.

## Források
- [CC1] Claude Code – Subagents (frontmatter mezők, `tools` formátuma és hiánya, ismeretlen mezők): https://code.claude.com/docs/en/sub-agents
- [Y1] `yaml` (eemeli) dokumentáció (`parseDocument`, opciók, `range`, sémák, függőségek): https://eemeli.org/yaml/

# 0013 – Agent-verziózás és az import/export API szemantikája

**Státusz:** elfogadva (2026-12-02, architect, M1 tervezés; az ember a döntést az orchestratorra delegálta). Átdolgozva 2026-12-02-én a `docs/handoff/M1-plan-reviewer.md` (3. blokkoló, 1., 4., 7. javaslat) és a `docs/handoff/M1-plan-security.md` (L5) alapján.

## Kontextus
- **SPEC 4.1:**
  - az Agent `version` mezője: „minden mentés új verziót ad”;
  - az AgentVersion az Agent mezőinek pillanatképe (`agent_id`, `version`, `snapshot jsonb`), és egy futás mindig egy konkrét verzióra hivatkozik.
- **SPEC 5.1:**
  - verziótörténet, diff nézet, visszaállítás;
  - import ütközés esetén: „felülírás új verzióként / kihagyás”;
  - törlés csak akkor, ha egyik workflow sem használja (különben hibaüzenet a hivatkozó projektekkel).
- **SPEC 6.:** a `/agents` végpontjai. A kéréstörzsek alakját, a párhuzamos szerkesztést, a visszaállítás jelentését és az import ütközéskezelését a SPEC nem rögzíti.
- **ADR 0010:**
  - `workflow_stages.agent_id` → RESTRICT;
  - `stage_executions.agent_version_id` → RESTRICT;
  - `agent_versions.agent_id` → CASCADE;
  - a használt agent törlését az API-nak 409-re kell leképeznie.
- **ADR 0012:** az `.md` formátum és az `agents.md_source`.
- **A projekt-munkaterületre szóló export/import** (`POST /projects/:id/agents/export|import`): projektek még nincsenek (M2). Az api konténerből a host munkaterülete nem is érhető el (ADR 0002), ezért ez nem M1-feladat (lásd „Következmények”).

## Döntés

### 1. Verziók
- **Létrehozás:**
  - a `POST /agents` az `agents` sort `version = 1`-gyel hozza létre, és **ugyanabban a tranzakcióban** az `agent_versions` 1-es sorát is;
  - az `agents.version` mindig a legnagyobb `agent_versions.version` (invariáns, teszttel).
- **Minden sikeres `PUT /agents/:id` új verziót ad** (SPEC 4.1), akkor is, ha a mezők nem változtak. Ilyenkor a UI a „Mentés” gombot letiltja.
- **Optimista zárolás:**
  - a `PUT` törzse kötelezően tartalmazza az `expectedVersion`-t;
  - a frissítés `UPDATE agents … SET version = version + 1 … WHERE id = $id AND version = $expectedVersion`;
  - ha 0 sor változott: nem létező agent → 404 `NOT_FOUND`, különben 409 `VERSION_CONFLICT` (ADR 0014);
  - az új `agent_versions` sor ugyanabban a tranzakcióban jön létre. Az `(agent_id, version)` egyedi kulcs a versenyhelyzetet a DB-ben is kizárja.
- **Pillanatkép (`agentSnapshotSchema`, `packages/shared`):** `{ schemaVersion: 1, slug, name, description, systemPrompt, tools, model, maxTurns, tags, mdSource }`. Az `id`, a `version` és az időbélyegek nem részei.
  - A pillanatkép olvasáskor Zod-dal validálódik. Hibás DB-adat 500, nem 400 (ADR 0009: csak a kérés-validáció ad 400-at).
- **Visszaállítás** (`POST /agents/:id/versions/:v/restore`, törzs: `{ expectedVersion }`):
  - **új verziót** hoz létre (N+1), amelynek tartalma a `v` pillanatképe;
  - az előzmény nem íródik át, és régi verzió soha nem törlődik vagy módosul;
  - ha a pillanatkép slugját közben más agent foglalja: 409 `SLUG_TAKEN`.
- **A slug szerkeszthető** (SPEC 5.1: „minden mező”), egyediség-ellenőrzéssel (409 `SLUG_TAKEN`; a DB `agents_slug_unique` 23505-ös hibája is erre képeződik le). A workflow-k `id`-ra hivatkoznak, a slug változása csak az export fájlnevét érinti; ezt a UI jelzi.
- **Végpontok** (mind bejelentkezést kér):
  - `GET /agents/:id/versions`: `[{ version, createdAt }]` csökkenő sorrendben, pillanatkép nélkül;
  - **új, a SPEC 6.-hoz képest:** `GET /agents/:id/versions/:v` → `{ version, createdAt, snapshot }`. A diff nézethez kell (5.1), hogy a lista ne hozza az összes promptot.
- **A diff a kliensen készül:** a két verzió `serializeAgentMd` kimenetének soronkénti összevetése, így minden mező egységesen látszik.

### 2. Törlés
- A `DELETE /agents/:id` sikeres törlés után 204-et ad (kaszkád: `agent_versions`).
- **409 `AGENT_IN_USE`**, ha:
  - egy `workflow_stages` sor hivatkozik az agentre. A `details.projects` mezőben `[{ id, name }]`, a workflow → project láncból, egyedi és név szerint rendezett;
  - vagy egy `stage_executions` sor hivatkozik az agent bármely verziójára (futási előzmény, RESTRICT). Ilyenkor `details.runHistory: true`.
- Az ellenőrzés előre megtörténik. A versenyhelyzetben érkező `foreign_key_violation` (23503) is 409 `AGENT_IN_USE`-ra képeződik le, **a constraint neve nélkül**.
  - Ilyenkor a szolgáltatás a tranzakció után **újra lekérdezi** a hivatkozásokat a `details`-hez.
  - Ha ez a lekérdezés is hibát ad, a `details` `{ projects: [], runHistory: false }`, és a hiba csak a logba kerül (ADR 0014 8.).
- M1-ben még nincs workflow-szerkesztő. Ezt a szabályt DB-s integrációs teszt igazolja, közvetlenül beszúrt projekt/workflow/stage sorokkal.

### 3. Lista és keresés
- **`GET /agents?tag=&q=`:**
  - a `tag` pontos egyezés (`tags @> ARRAY[tag]`);
  - a `q` kis- és nagybetűtől független részszó-keresés a `name`, a `slug` és a `description` mezőben. A `%`, `_` és `\` karakter escape-elve van;
  - rendezés: `updated_at` csökkenő.
- **Query-paraméterek (ADR 0014 4.):** Zod-sémával, a T1 `parseQuery` helperével validálódnak.
  - Az üres `tag` és `q` hiányzónak számít.
  - 400 `VALIDATION_ERROR`, ha: a `q` 200 karakternél hosszabb; a `tag` nem felel meg a tag-regexnek; bármelyik paraméter ismétlődik; ismeretlen paraméter érkezik; vagy `U+0000` van benne.
- **A válasz összefoglaló:** `id`, `slug`, `name`, `description`, `tools`, `tags`, `model`, `version`, `updatedAt`, `system_prompt` és `md_source` nélkül.
- Lapozás M1-ben nincs (egy felhasználó, kevés agent).
- **`GET /agents/:id`:** a teljes agent, az `mdSource`-szal együtt (az előnézethez kell; nem titok).

### 4. Export
- **`GET /agents/:id/export`:**
  - `200 text/markdown; charset=utf-8`, `Content-Disposition: attachment; filename="<slug>.md"`;
  - a törzs a `serializeAgentMd(agent, mdSource)` kimenete.
- **`POST /agents/export`:**
  - törzs: `{ ids?: uuid[] }` (≤ 1000 elem, ismétlődés nélkül); ha hiányzik, minden agent exportálódik;
  - útvonal-szintű törzs-limit: 64 KiB;
  - ha bármely `id` ismeretlen: 404 `NOT_FOUND`, `details.missingIds`-szel (a `DomainError` a `NOT_FOUND`-ot is ismeri, ADR 0014 2.);
  - válasz: `200 application/zip`, `Content-Disposition: attachment; filename="agents.zip"`;
  - a bejegyzések `<slug>.md` néven, slug szerint rendezve, **rögzített időbélyeggel**, így az azonos bemenet bájtra azonos zipet ad (teszt);
  - a fájlnév kizárólag a slug, amelyet a slug-regex garantál, így path traversal nem lehetséges.
- **Zip-könyvtár:** `fflate` (`zipSync`). Nincs függősége, és kicsi. A pontos API-t a fejlesztő a dokumentációból ellenőrzi.
- **Zip-import nincs** az M1-ben. Ha később bekerül, bejegyzésszám-, méret-, tömörítésiarány-korlát és névellenőrzés kell hozzá.

### 5. Import (`POST /agents/import`, multipart)
- **Content-type:** csak `multipart/form-data`, különben 415.
- **CSRF:** a `multipart/form-data` CORS „simple” típus, ezért a kézi `Sec-Fetch-Site`/`Origin`-ellenőrzés (ADR 0007) erre is kötelező; teszttel igazolva.
- **Törzs-olvasás:** a törzset egyetlen helper olvassa (`apps/api/src/middleware/multipart.ts`, a `parseJsonBody` mintájára), `c.req.formData()`-val. A route-ok a lint-szabály szerint nem olvashatnak törzset.
- **Mező-allowlist:**
  - csak a `files` (ismételt, 1–50 `File`), a `dryRun` (`"true"` vagy `"false"`, alapértelmezés `"false"`) és az `overwrite` (ismételt slug, ≤ 50) mező engedett;
  - ismeretlen mezőnév, nem `File` típusú `files`, vagy hibás `dryRun`/`overwrite` → 400 `VALIDATION_ERROR`.
- **Korlátok:**
  - route-szintű `bodyLimit` 1 MiB (a globális limittel egyezik, de kifejezett);
  - fájlonként 256 KiB, efölött a fájl `invalid` (`FILE_TOO_LARGE`);
  - csak `.md` kiterjesztés (kis- és nagybetűtől függetlenül), különben `NOT_MD_FILENAME`;
  - `U+0000` a fájlban: `INVALID_CHARACTER` (ADR 0012 1.), csak az adott fájl `invalid`.
- **A fájlnév:** csak megjelenítésre szolgál. A basename-ből a `\p{Cc}` és a `\p{Cf}` karakterek (köztük a bidi-vezérlők, pl. U+202E) kikerülnek, és legfeljebb 255 karakter marad. Soha nem útvonal, és nem ebből lesz a slug.
- **Feldolgozás fájlonként:** parse (ADR 0012), majd összevetés a meglévő agentekkel a slug alapján.
  - Ugyanaz a slug két fájlban: mindkettő `invalid` (`DUPLICATE_SLUG_IN_UPLOAD`).
- **Eredmény-státuszok:**

| Helyzet | `dryRun: true` | `dryRun: false` |
|---|---|---|
| hibás fájl | `invalid` + `issues` | `invalid` (nem íródik) |
| új slug | `new` | `created` (új agent, 1. verzió) |
| létező slug, az export bájtra azonos lenne (`serializeAgentMd(meglévő) === normalizeAgentMd(fájl)`) | `unchanged` | `unchanged` (nincs új verzió) |
| létező slug, eltérő tartalom, a slug nincs az `overwrite`-ban | `conflict` | `skipped` |
| létező slug, eltérő tartalom, a slug benne van az `overwrite`-ban | `conflict` | `updated` (új verzió) |

- **A felülírás jelentése:** az agent pontosan a fájl tartalmát kapja (új verzióként). A hiányzó mezők a fájl szerinti alapértékeket veszik fel (ADR 0012, 4. pont: pl. `name = slug`), és az `md_source` is lecserélődik. Az előző állapot a verziótörténetben megmarad.
- **Tranzakció:** a nem `dryRun` kérés minden írása egy tranzakcióban fut.
  - Ha közben DB-hiba vagy slug-verseny lép fel, semmi nem íródik (409 `SLUG_TAKEN` vagy 500).
  - Az `invalid` fájlok nem akadályozzák a többit. Mivel a NUL és a többi DB-oldalon elutasított bemenet már a parse-nál `invalid`, egyetlen hibás fájl nem buktathatja el a többit DB-hibával.
- **Válasz:**
  - `200 { dryRun, results: [{ filename, slug|null, status, agentId?, version?, issues: [{ code, field? }], warnings: [{ code, field? }] }] }`, a feltöltés sorrendjében;
  - az issue- és warning-kódok zárt listák a `packages/shared`-ben (ADR 0012, ADR 0014), a magyar szövegük a webben van;
  - a fájl tartalma, és a YAML-parser szövege sem kerül a válaszba vagy a logba, mert idézheti a fájlt.
- **Ajánlott UI-folyamat:**
  1. feltöltés `dryRun: true`-val;
  2. a felhasználó ütközésenként választ: felülírás vagy kihagyás;
  3. ugyanazok a fájlok `dryRun: false`-szal és a kiválasztott `overwrite` listával.

## Következmények
- **Reprodukálhatóság:** a verziók megváltoztathatatlanok, így a futások reprodukálhatók (SPEC 4.1). A visszaállítás és az import sem ír át előzményt.
- **Párhuzamos szerkesztés:** két böngészőfül nem írja felül egymást csendben (409 `VERSION_CONFLICT`). A UI ilyenkor újratöltést ajánl.
- **Új függőség:** `fflate` (api).
- **SPEC-eltérések** (a `SPEC.md`-ben `[ADR 0013]` jelöléssel):
  - SPEC 6.: új végpont (`GET /agents/:id/versions/:v`); a `PUT` és a `restore` törzse `expectedVersion`; az import mezői (`dryRun`, `overwrite`); az export `ids` korlátai;
  - SPEC 4.1: a `version` optimista zárral nő; a `snapshot` alakja `schemaVersion`-nel és `mdSource`-szal;
  - SPEC 5.1: a törlést a futási előzmény is tiltja; az import próbafuttatásos.
- **A projekt-munkaterületre szóló export/import (`/projects/:id/agents/*`) az M2-be kerül.** Ehhez az M2-nek el kell döntenie (ADR), hogyan éri el az api a host munkaterületét. Ugyanez a kérdés a SPEC 5.2 útvonal-validációjánál, a `claude-md` pull/push-nál és a done-check próbafuttatásnál is felmerül.
  - Lehetőségek: a `WORKSPACE_ROOTS` csatolása az api konténerbe, vagy a runner által végrehajtott job.
  - Az importált egyéb mezők (`hooks`, `mcpServers`, `permissionMode`) munkaterületre írása előtt ugyanaz a kiemelt figyelmeztetés kell, mint az importnál.

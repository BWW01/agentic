Átnézett commit: ed112b40969d6665425997b5da0bf78f4c0234f3

# M1 terv – security review

Branch: `feat/m1-plan` (worktree: `/home/richrd/projects/agent-studio-wt/m1-plan`), csak dokumentáció. Diff: `git diff main...feat/m1-plan` (a `main` = `b324eaf`, a `pre-m1-hardening` már benne van).

## Összefoglaló
- A terv biztonsági szempontból erős:
  - a korábbi döntéseket (ADR 0007 default deny + CSRF, ADR 0009 zárt hibakódok, ADR 0011 credential- és modell-lista-keményítés) nem gyengíti;
  - több M0-ból halasztott találatot lezár (superuser app-szerep, lapos hálózat, digestek, `/health`-expozíció, lock határidő nélkül).
- **Kritikus vagy magas súlyosságú találat nincs.**
- **Három közepes találat**, mindegyik egy konkrét feladat elfogadási feltételeibe írható:
  1. Az ADR 0012 bejegyzés-felbontója eltér a valódi YAML-parsertől. Ezzel a `hooks`/`permissionMode` figyelmeztetés megkerülhető. Próbával igazolva.
  2. Az XSS elleni kontroll (nincs `v-html`, csak szöveges megjelenítés) nincs kimondva a nem megbízható `.md` tartalmat megjelenítő UI-feladatokban.
  3. A Drizzle `Failed query … params:` hibaszövege az 500-as error logba kerül. Ebben a system prompt, az `md_source` és a credential-blob is benne lehet. Rendszerszintű javítás kell a T1-ben.
- A többi alacsony vagy információs jellegű, implementációs útmutatás.

## Mit csináltam
- Elolvastam:
  - a teljes diffet: `docs/plan/M1.md`, ADR 0012–0016, `docs/handoff/M1-architect.md`;
  - az ADR 0007-et, a 0009-et és a 0011-et (3., 4., 8. pont);
  - a SPEC 8.1-et és a 10.-et;
  - a `PROGRESS.md` nyitott pontjait;
  - a korábbi `*-security.md` handoffokat (M0-T1…T9, `model-providers`, `pre-m1-hardening`) M1-re halasztott pontokat keresve.
- A tervet a meglévő kódhoz mértem:
  - `apps/api/src/app.ts`, `auth/middleware.ts`, `auth/session.ts`, `middleware/error.ts`, `env.ts`;
  - `packages/db/src/migrate.ts`, `packages/db/src/schema/projects.ts`, `packages/shared/src/redact.ts`;
  - `docker-compose.yml`, `Caddyfile`, `docker/web/Caddyfile`, `scripts/csp-header.ts`, `.dockerignore`, `eslint.config.js`.
- Próba (scratchpad, a repón kívül) a helyben telepített `yaml@2.9.1`-gyel. Ezt a csomagot választja az ADR 0012. Eredmények:
  - az ADR 0012 bejegyzés-regexe 3 kulcsot lát (`name`, `description`, `color`);
  - ugyanabból a frontmatterből a `yaml` `parse` 6 felső szintű kulcsot ad: a fentiek mellett `hooks` (idézett kulcs), `hooks2` (`kulcs :` alak) és `permissionMode` (`? kulcs` alak);
  - a `maxAliasCount: 0` aliasnál `ReferenceError`-t dob a `toJS`-ben;
  - a 20 000 szintű flow-beágyazás hibát ad, de nem omlik össze.
- Repó-fájlt nem módosítottam, csak ezt a handoffot írtam (commit nélkül).

## Találatok

### K1 – közepes – Az ADR 0012 bejegyzés-felbontója eltér a YAML-tól: rejtett felső szintű kulcsok, a figyelmeztetés megkerülhető
- **Felelős feladat:** T4 (a T6 és a T10 importtesztje erre épül).
- **Hely:** `docs/decisions/0012-agent-md-format-and-round-trip.md:49-51` (bejegyzés-kezdő regex, folytatósor, preambulum), `:70-72` (egyéb kulcsok, nem értelmezzük), `:133-138` (8. `IGNORED_AT_RUNTIME`); `docs/plan/M1.md` T4.
- **Forgatókönyv:**
  - Egy internetről letöltött agent-fájlban egy egyéb bejegyzés (pl. `color: blue`) után 0. oszlopban `"hooks": {...}`, `hooks :` vagy `? permissionMode` / `: bypassPermissions` sor áll.
  - Az AgentStudio ezt a `color` folytatásának tekinti, és nem parse-olja. Az importnál csak a `color`-t jelzi, a kiemelt `hooks`/`permissionMode` figyelmeztetés elmarad.
  - A Claude Code YAML-parsere viszont felső szintű `hooks`/`permissionMode` kulcsot lát. Ugyanígy egy rejtett `"tools": Bash, Write` sor más eszközlistát adhat a terminálos Claude Code-nak, mint amit a UI mutat.
  - Az exportált fájl (és az M2-től a munkaterületre írt `.claude/agents/*.md`) így shell-parancsot futtató hookot vihet a felhasználó terminálos Claude Code-jába, figyelmeztetés nélkül.
  - Az AgentStudio saját futásait ez nem érinti (`settingSources: []`, a domain-mezők).
- **Javítás (T4 elfogadási feltételei közé):**
  1. a teljes frontmattert egyszer YAML-dokumentumként is parse-olni kell (`failsafe`, `uniqueKeys: true`, `maxAliasCount: 0`). A felső szintű kulcsok halmaza és sorrendje pontosan egyezzen a felbontó kulcsaival, különben `INVALID_YAML`;
  2. minden **egyéb** bejegyzést is külön parse-olni kell, és pontosan egy kulcsot kell adnia, a felbontó kulcsával egyezőt;
  3. a preambulum csak üres és `#` komment sor lehet. A `%YAML`/`%TAG` direktíva, a `...` és más tartalom `INVALID_YAML`;
  4. az engedékeny tartalék (ADR 0012 4.) csak akkor használható, ha a teljes dokumentum-parse is ugyanazt a kulcskészletet adja. Ha a teljes parse a tartalék miatt hibás, a felbontó kulcsai és a 0. oszlopos `kulcs\s*:` / idézett kulcs / `?` sorok összevetése legyen a minimális ellenőrzés;
  5. tesztek mintafájlokkal: `"hooks":`, `'hooks':`, `hooks :`, `? permissionMode`, rejtett `"tools":`/`"name":` egy egyéb bejegyzés után, és preambulumbeli kulcs.
- Az ADR 0012 2. pontját ennek megfelelően ki kell egészíteni (a T4 developere vagy az architect, a T4 előtt).

### K2 – közepes – A nem megbízható `.md` tartalom megjelenítésére nincs kimondott XSS-kontroll
- **Felelős feladat:** T7 (lint-szabály, mert ez az első webes feladat az 1. hullámban); T9 (előnézet); T10 (diff, import-eredménytábla); T8 (lista: `description`, tagek).
- **Hely:** `docs/plan/M1.md:481-486` (T9 előnézet), `:516` (T10 diff), `:525` (import-eredménytábla); `eslint.config.js` (a `flat/essential` nem tartalmazza a `vue/no-v-html`-t); ADR 0013 3. (`GET /agents/:id` az `mdSource`-szal).
- **Forgatókönyv:**
  - Az importált fájlok (system prompt, `description`, egyéb bejegyzések nyers szövege, fájlnév) nem megbízható, jellemzően letöltött tartalmak.
  - Ha a preview-t, a diffet vagy a `description`-t valaki `v-html`-lel vagy markdown-rendererrel jeleníti meg, egy `<img onerror>` vagy `<a href="javascript:">` a session nevében hívhatja az API-t. Az M3-tól ez agent-futtatást, azaz shell-parancsot jelent.
  - A compose-stack CSP-je (`script-src 'self'` + hash-ek) ezt jórészt blokkolja. A `bun run dev` (Nuxt dev szerver) alatt viszont nincs CSP.
- **Javítás:**
  - **T7:** `vue/no-v-html: 'error'` az `eslint.config.js`-ben, és a `innerHTML`/`outerHTML`/`insertAdjacentHTML` tiltása `no-restricted-properties`/`no-restricted-syntax`-szal az `apps/web/**` alatt;
  - **T9/T10 elfogadási feltétel:**
    - az előnézet, a diff és az import-eredmény csak szöveges interpolációval jelenik meg (`<pre>{{ … }}</pre>`), markdown-renderer nélkül;
    - új renderer-függőség csak új security-review-val vehető fel;
    - DOM-teszt: egy `<img src=x onerror=…>`-t tartalmazó system prompt és fájlnév szövegként jelenik meg, `img` elem nem jön létre;
  - **T10:** a letöltéshez (`requestBlob`, object URL) a CSP-t nem szabad lazítani (`script-src`-be nem kerülhet `blob:`).

### K3 – közepes – A Drizzle `Failed query` hibaszövege (SQL + paraméterek) az 500-as error logba kerül
- **Felelős feladat:** T1 (az `error.ts` és a `db-errors.ts` gazdája). A T5, a T6 és a T11 a saját log-tesztjével igazolja.
- **Hely:** `apps/api/src/middleware/error.ts:108-112` (`loggableError` csak `SyntaxError` esetén szűr) és `:167` (`logger.error({ err })`); `packages/db/src/migrate.ts` kommentje maga rögzíti, hogy „a Drizzle `Failed query` message quotes the SQL and its parameters”; `packages/shared/src/redact.ts:420-430`.
- **Forgatókönyv:**
  - Egy nem leképezett DB-hiba INSERT/UPDATE közben az `err.message`-ben a paramétereket is logolja: a T5/T6 a system promptot és az `md_source`-ot, a T11 a titkosított blobot és a `last4`-et.
  - A tartalomalapú redakció csak az `sk-ant-` mintát és az URL-jelszót ismeri, a kulcsalapú pedig nem lát bele a stringbe.
  - A DeepInfra-kulcsnak nincs előtagja. Ha egy jövőbeli kódút a plaintextet SQL-paraméterként adná át, az redaktálatlanul a logba kerülne.
- **Javítás (T1):**
  - a `loggableError` (vagy egy új `db-errors.ts` helper) a cause-láncban felismert Postgres/Drizzle hibából csak a `name`-et, a SQLSTATE `code`-ot és a constraint-nevet adja tovább, a `message`-et, a `query`-t és a `params`-t nem. Ugyanaz a minta, mint a `describeMigrationError`;
  - teszt: egy szintetikus `Failed query: insert … params: KANARI` hiba a logban nem jelenik meg.
  - A T6 tranzakciós tesztje (fake repository) ezt nem fedi, ezért kell a rendszerszintű megoldás.

### L1 – alacsony – `MASTER_KEY`: szigorú base64-dekódolás, üres érték, kulcs-ujjlenyomat, rotáció
- **Felelős feladat:** T11 (a dokumentáció a T15-ben).
- **Hely:** `docs/plan/M1.md:555`; ADR 0015 6. (`docs/decisions/0015-m1-operations-hardening.md:88-96`).
- **Forgatókönyv:**
  - A Node `Buffer.from(s, 'base64')` engedékeny: kihagyja az érvénytelen karaktereket, és a base64url-t is elfogadja. Egy elgépelt vagy hex formátumú érték is kiadhat véletlenül 32 bájtot.
  - A compose `MASTER_KEY: ${MASTER_KEY:-}` üres stringet ad át.
  - A blob nem jelzi, melyik kulcs titkosította. Egy `MASTER_KEY`-csere után az M3 runner csak általános dekódolási hibát lát, és rotációs útvonal nincs.
- **Javítás:**
  - `^[A-Za-z0-9+/]{43}=$`, valamint `Buffer.from(…).toString('base64') === input` oda-vissza ellenőrzés;
  - az üres string „nincs beállítva”, a csak szóköz érvénytelen (env-tesztek);
  - javaslat: egy kulcs-ellenőrző érték (pl. `HMAC-SHA256(key, "agent-studio:key-check")` első 8 bájtja) a blobban vagy egy oszlopban (oszlopot csak a T2 adhat hozzá; ha nem fér bele, maradjon a blobban), hogy a rossz kulcs egyértelmű hibát adjon;
  - a `docs/dev-setup.md` mondja ki:
    - a `MASTER_KEY` cseréje után a tárolt credentialök használhatatlanok;
    - rotáció = törlés és újra-létrehozás;
    - a kulcsot a DB-mentéstől külön kell menteni.
  - A rotáció tényleges megvalósítása maradhat „Nem cél”.

### L2 – alacsony – AES-GCM: a tag hossza és a blob minimális hossza
- **Felelős feladat:** T11.
- **Hely:** `docs/plan/M1.md:552-563`.
- **Forgatókönyv:** a Node `decipher.setAuthTag` `authTagLength` nélkül a 16 bájtnál rövidebb taget is elfogadja. Ha a feldarabolás a blob hosszából számol, egy csonkított blob gyengébb hitelesítéssel fejtődhet vissza.
- **Javítás:**
  - `createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 })`;
  - a blob hossza legalább `1 + 12 + 1 + 16` bájt, különben fix hiba;
  - teszt csonkított blobbal.
  - Az AAD-ban az `id` kanonikus, kisbetűs UUID legyen. Teszt: a DB-ből visszaolvasott `id`-vel a visszafejtés sikerül.

### L3 – alacsony – `/health`: opcionális session-ellenőrzés fail-closed módon, cache-fejlécek
- **Felelős feladat:** T15 (a globális `no-store` a T1-ben is lehet).
- **Hely:** `docs/decisions/0015-m1-operations-hardening.md:77-86`; `docs/plan/M1.md:714-720`.
- **Forgatókönyv:**
  - Ha a handler a session-ellenőrzés hibáját (DB-hiba vagy timeout) nem kapja el, 500 megy ki, vagy rossz esetben a teljes válasz.
  - A cookie-tól függő válasz `Cache-Control` nélkül egy köztes cache-ben vagy a böngészőben a másik alakkal keveredhet.
- **Javítás:**
  - a handler a meglévő `sessionTokenOf` + `sessions.isValid` párost hívja; bármilyen hiba vagy timeout esetén az összefoglalót adja;
  - a session-ellenőrzés nem állít be cookie-t, és nem hosszabbít;
  - `Cache-Control: no-store` és `Vary: Cookie`; javasolt a `no-store` minden api-válaszra (credentials, agents, export);
  - teszt: DB-hiba érvényes cookie mellett → `{ status, time }` + 503.

### L4 – alacsony – A YAML-parser kivételei, alias-tiltás, prototípus-kulcsok
- **Felelős feladat:** T4.
- **Hely:** `docs/decisions/0012-agent-md-format-and-round-trip.md:49-56`, `:75-77`.
- **Forgatókönyv:**
  - A `maxAliasCount: 0` (javasolt) és a mély beágyazás kivételt dob (`ReferenceError`, `RangeError`). Ha a parser ezt nem kapja el, az import 500-at ad egy `invalid` sor helyett, és a hibaszöveg a logba kerülhet.
  - A kulcsonkénti nyilvántartás sima objektumban a `__proto__` és a `constructor` kulcsnál hibás `DUPLICATE_KEY`-t ad, vagy prototípus-szennyezést okoz. A bejegyzés-regex megengedi ezeket a kulcsokat.
- **Javítás:**
  - minden `yaml`-hívás try/catch-ben fut, bármely kivétel `INVALID_YAML`, üzenet nélkül;
  - `maxAliasCount: 0` és `prettyErrors: false`;
  - az alias-, anchor- és tag-ellenőrzés a `toJS` előtt fut, AST-bejárással;
  - a `tools`/`tags` listaelem csak skalár lehet;
  - `Map`/`Set` vagy `Object.create(null)` a kulcsokhoz;
  - tesztek: `__proto__:` és `constructor:` kulcs, 20 000 szintű `[[[…`, `*alias` egyéb bejegyzésben.
  - Verzió: `yaml` ≥ 2.2.2 (CVE-2023-2251); javasolt a 2.9.x, ami helyben már telepítve van.

### L5 – alacsony – Multipart: mező-allowlist, fájlnév, CSRF-teszt, lint-hatókör
- **Felelős feladat:** T6 (a lint-bővítés a T1-ben vagy a T6-ban).
- **Hely:** `docs/decisions/0013-agent-versioning-and-import-export.md:77-86`; `docs/plan/M1.md:360-369`.
- **Forgatókönyv:**
  - A `multipart/form-data` CORS „simple” content type, így a CSRF-védelem csak a kézi `Sec-Fetch-Site`/`Origin` ellenőrzésen és a `SameSite=Strict`-en múlik.
  - A Hono `parseBody` objektumba gyűjti a mezőket. Egy ismeretlen mező csendben elnyelődik.
  - A fájlnévben lévő Unicode bidi-vezérlők (U+202E) megtévesztő nevet mutathatnak az eredménytáblában.
  - A body-olvasási lint-szabály csak a `routes/**` alatt él (a pre-M1 security L2 nyitott). Egy `agents/io.ts`-ben hívott `c.req.formData()` nem bukna el.
- **Javítás:**
  - a helper `c.req.formData()`-t használ, és csak a `getAll('files')`, `get('dryRun')` és `getAll('overwrite')` mezőt olvassa; ismeretlen mezőnév vagy nem `File` típusú `files` esetén 400;
  - a fájlnévből a `\p{Cc}` és a `\p{Cf}` (bidi) karakterek is kikerülnek;
  - tesztek: `Origin: https://evil.example` és `Sec-Fetch-Site: cross-site` mellett a multipart import 403;
  - a pre-M1 L2 lint-bővítése: `files: apps/api/src/**`, kivéve a `middleware/error.ts`-t és a `middleware/multipart.ts`-t; `no-restricted-imports` a `hono/validator` és a `@hono/zod-validator` ellen.

### L6 – alacsony – `ensureAppRole` és a DB-szerepkörök részletei
- **Felelős feladat:** T16.
- **Hely:** `docs/decisions/0015-m1-operations-hardening.md:24-48`; `docs/plan/M1.md:754-783`.
- **Forgatókönyv és javítás:**
  - **Jelszó a Postgres szerverlogban:** egy elbukó `ALTER ROLE … PASSWORD '<plain>'` utasítást a Postgres a `log_min_error_statement = error` alapértelmezés miatt szövegestül a konténerlogba írja.
    - Javítás: a jelszót kliensoldalon számolt SCRAM-SHA-256 verifierként kell átadni (`PASSWORD 'SCRAM-SHA-256$4096:…'`), ahogy a `psql \password` is teszi.
    - Ha ez nem fér bele, a handoff rögzítse a maradék kockázatot.
  - **Azonosítók:** a tulajdonos és az adatbázis neve (`ALTER DEFAULT PRIVILEGES FOR ROLE …`, `GRANT CONNECT ON DATABASE …`) env-ből vagy `current_user`-ből jön. Ezeket is idézni kell: a postgres.js `sql(identifier)` vagy a Drizzle `sql.identifier()`, string-összefűzés nélkül.
  - **Cluster-szintű szerepkörök:** az integrációs teszt a teszt-clusteren fut, de a szerepkörök cluster-szintűek. Egy `agent_studio_app` nevű tesztszerep a fejlesztői app-szerep jelszavát írná át, vagy törölné.
    - Javítás: kötelező tesztelőtag (pl. `as_test_role_<rand>`), és a teszt-helper más nevet visszautasít.
  - **Compose:** az api `DATABASE_URL`-je `${APP_DB_USER:?…}` és `${APP_DB_PASSWORD:?…}` alakú legyen, hogy hiányzó érték esetén ne induljon csendben a superuser felé.
    - Javaslat: az api indításkor `warn` sort ír, ha `current_setting('is_superuser') = 'on'`. Ez a fejlesztői `.env` elfelejtett átállását mutatja.
  - **A host `.env` továbbra is superuser-URL-eket tárol** (`MIGRATION_DATABASE_URL`, `TEST_DATABASE_URL`).
    - Az M3-tól egy Bash/Read-jogú agent ezt elolvashatja (ADR 0011 kockázat), és superuserként `COPY … TO PROGRAM`-mal parancsot futtathat a db-konténerben.
    - Ez nem regresszió (ma a `DATABASE_URL` is superuser), de az ADR 0015 „kompromittált api nem tud DDL-t” állítása a hostra nem igaz.
    - Javítás: a `dev-setup.md` mondja ki, és javasolja a `MIGRATION_DATABASE_URL` alkalmankénti megadását (`MIGRATION_DATABASE_URL=… bun run db:migrate`) a `.env` helyett.
    - Az új nevek kerüljenek fel az M3 redakciós és allowlist-listájára (az „Átvitt követelmények” közé).
  - **Pre-M1 security L1 (NUL- és vezérlőkarakter a DB-URL query részében):** nincs ütemezve. Mivel a T16 új DB-URL-t vezet be (`MIGRATION_DATABASE_URL`), ide illik, vagy kerüljön vissza a `PROGRESS.md` követő listájára.

### L7 – alacsony – Migrációs lock: csatlakozási timeout
- **Felelős feladat:** T15.
- **Hely:** `docs/decisions/0015-m1-operations-hardening.md:71-75`; `packages/db/src/migrate.ts:35-45`.
- **Megjegyzés:**
  - A `pg_try_advisory_lock` ciklus maradjon a `max: 1`-es poolon. Így a lock, a migráció és az unlock ugyanazon a kapcsolaton fut; a meglévő kommentet és tesztet meg kell tartani.
  - A pre-M1 I3 (csatlakozási timeout a `db:migrate`-nek) nincs ütemezve. A 120 s-os határidő csak a lockra vonatkozik, egy függő TCP-csatlakozásra nem. Javítás: `connect_timeout` a migrációs kapcsolaton.

### L8 – alacsony – Dev-függőségek verziója (happy-dom)
- **Felelős feladat:** T7 (a T4, a T6 és a T10 a saját csomagjára).
- **Hely:** `docs/decisions/0016-web-dom-component-tests.md`; `docs/plan/M1.md:118-124`.
- **Forgatókönyv:** a happy-dom régebbi verzióiban kódfuttatási sérülékenységek voltak (a 15.10.2 és a 20.0.0 előtt javítva; a 20-as főverzió alapból kikapcsolja a JS-kiértékelést). A tesztek csak saját komponenseket renderelnek, így a kockázat kicsi, de a dev-függőség az agentek környezetében is fut.
- **Javítás:**
  - `@happy-dom/global-registrator` és `happy-dom` ≥ 20, pontos verzióval;
  - a developer-handoff rögzíti az advisory-ellenőrzést (pl. `bun audit`, ha elérhető) mind a négy új csomagra (`yaml`, `fflate`, `diff`, happy-dom, `@vue/test-utils`).
  - A csomagok karbantartottak és ismertek: az `yaml` (eemeli) és az `fflate` függőség nélküliek, a `diff` (jsdiff) és a `@vue/test-utils` széles körben használt. Ezt rendben lévőnek tartom.

### I1 – info – Aszimmetrikus titkosítás megfontolása (nem M1)
- **Felelős feladat:** T11 handoff, nyitott kérdés; a döntés egy későbbi ADR (SPEC 8.1-módosítás).
- Az ADR 0011 szerint „csak a runner fejti vissza”, de az AES-GCM szimmetrikus. Az api a `MASTER_KEY` birtokában vissza is tudna fejteni, így egy api-kompromittálás (pl. a feltöltés-feldolgozásban) az összes credentialt felfedi.
- Hibrid séma lehetséges: X25519 + HKDF + AES-256-GCM. Az api csak a nyilvános kulcsot kapná, a runner a titkosat. Ez az M1-ben nem kötelező; a `decryptCredential` „az api nem hívja” szabályhoz javaslok egy lint- vagy importtesztet a T11-ben.

### I2 – info – Átvitt követelmények kiegészítése
- **Felelős feladat:** a terv „Átvitt követelmények” része (architect, csak dokumentáció); a T6 handoff.
- **M2, projekt-export a munkaterületre:**
  - az importált egyéb mezők (`hooks`, `mcpServers`, `permissionMode`) kiírása előtt ugyanaz a kiemelt figyelmeztetés kell, mint az importnál;
  - az M3-MP0 spike 8. pontja igazolja, hogy a `settingSources: []` mellett a munkaterület `.claude/agents/*.md` fájljainak `hooks`/`permissionMode`/`mcpServers` mezői sem hatnak az SDK-futásra (eddig csak a modellre szólt).
- **M2, `WORKSPACE_ROOTS`:**
  - elemenként abszolút útvonal; indításkor `realpath`;
  - a `/` elutasítva;
  - a tartalmazás-ellenőrzés `root + path.sep` előtaggal (a `/home/u/proj` ne fedje a `/home/u/project2`-t);
  - a symlinkek feloldása minden használatkor.
- **Hálózat:**
  - a `web` és az `api` egy `edge` hálózaton van, így a web-konténer a Caddy nélkül is eléri az api-t. Az api saját host-allowlistje és auth-ja ezt fedi; később szétválasztható `edge-web`/`edge-api` hálózatra;
  - az api kimenő internet-elérése indokolt (DeepInfra); egress-proxy MVP+.

## Ellenőrzőlista (a nem jelzett pontok ellenőrizve, rendben)
1. **Titkok:**
   - AES-256-GCM; `MASTER_KEY` env-ből, base64, 32 bájt;
   - 12 bájtos véletlen IV titkosításonként; verzióbájt;
   - AAD `agent-studio:credential:v1:<id>:<provider>`: a sorhoz és a providerhez köt, kizárja a blob-cserét és a provider-átírást; jó döntés;
   - csak a `last4` jön vissza; nincs `PUT`/`PATCH`; minden végpontra teszt, hogy nincs blob vagy plaintext;
   - kanári-kulcsos log-tesztek (400 és DB-hiba);
   - a web nem importálhatja a `secret-box`-ot.
   - A kulcsalapú redakció az `apiKey` mezőt fedi.
   - Hiányosság: K3, L1, L2.
2. **Hitelesítési mód elkülönítése:** az M1 nem indít gyerekfolyamatot és nem hívja az SDK-t. Nincs új `ANTHROPIC_*` útvonal. Az ADR 0011 5. pontja érintetlen.
3. **Fájlrendszer:**
   - az export fájlneve csak a slug (regex), a zip-bejegyzések neve is;
   - az import fájlneve soha nem útvonal;
   - **zip-import nincs** az M1-ben (csak `.md` fájlok multipartban), így zip-slip és zip-bomba nem releváns. Ha később bekerül, bejegyzésszám-, méret- és tömörítésiarány-korlát, valamint névellenőrzés kell;
   - a `WORKSPACE_ROOTS` csak komment (M2, I2).
4. **Parancsfuttatás:** az M1-ben nincs. Az egyetlen string-összefűzött SQL az `ensureAppRole` (regex-szel validált név és jelszó, idézve). Az L6 szerint az összes azonosítót idézni kell.
5. **Agent-jogosultságok:**
   - az M1 nem futtat agentet;
   - az üres `tools` fail-closed (ADR 0012 8.);
   - a nem értelmezett mezők a futásra nem hatnak (`settingSources: []`). A terminálos Claude Code-ra gyakorolt hatásukat lásd K1 és I2.
6. **API és WebSocket:**
   - minden új végpont a default-deny alatt van (401-teszt végpontonként);
   - a kézi CSRF-ellenőrzés minden content type-ra fut, a multipartra is (teszt: L5);
   - a `/health` publikus marad, a session-ellenőrzés a handlerben (L3);
   - a T7 periodikus `/auth/me`-je mellékhatásmentes: a `session.ts` `isValid`-je nem hosszabbít, így a 60 s-os poll nem teszi a 7 napos sessiont örökké élővé. Rejtett lapon szünetel, single-flight. Rendben;
   - WebSocket nincs (ADR 0015 10.); az M3-as Origin- és session-kötelezettség az átvitt listán van.
7. **Bemenetek:**
   - Zod mindenhol (agent-, credential- és snapshot-séma, olvasáskori snapshot-validáció → 500);
   - a hibás UUID- és verzió-paraméter 404;
   - a `q` LIKE-escape; a `tag` paraméterezve;
   - útvonal-szintű `bodyLimit` (1 MiB import, 64 KiB export), fájlonként 256 KiB, 1–50 fájl;
   - a frontmatter a parse **előtt** ≤ 64 KiB; ≤ 100 bejegyzés; a törzs ≤ 200 000 karakter;
   - szigorú UTF-8;
   - a fájltartalom és a parser-szöveg nem kerül a válaszba vagy a logba (kanári-teszt).
   - Javaslat a T5-höz: a query-paraméterek (`tag`, `q`) is Zod-sémával validálódjanak.
   - Hiányosság: K1, L4, L5.
8. **Függőségek:** `yaml`, `fflate`, `diff`, `@happy-dom/global-registrator`, `@vue/test-utils`; mind ismert és karbantartott (L8).
- **T13 (DeepInfra modell-lista):** pontosan követi az ADR 0011 3. pontját:
  - kódbeli URL-konstans, `redirect: 'error'`, nincs `Authorization`/`x-api-key`;
  - 5 s a body olvasására is; 2 MiB kicsomagolt, streamelt bájt; ≤ 5000 bejegyzés;
  - tételenkénti Zod; `/^claude-/i` kiszűrés;
  - 10 perces cache, single-flight, 60 s-os negatív cache; 502 `UPSTREAM_UNAVAILABLE` upstream-szöveg nélkül;
  - bejelentkezést kér.
  - Az ID-regex miatt a lista elemei biztonságosan megjeleníthetők. Eltérést nem találtam.
- **ADR 0015, a korábbi döntések és találatok viszonya:**
  - nem gyengít; lezárja a T3-sec L4-et és a T9-sec L2–L4-et, valamint az I5–I7-et;
  - a `MASTER_KEY` hiánya fail-closed (503), nem gyengítés;
  - a `/health` szűkítése az ADR 0011 8. pontjának nyitott kérdését is megoldja;
  - a globális login-limiter a Caddy mögött indokolt (lokális DoS-lehetőség marad, loopback/VPN mellett elfogadható);
  - a cookie port-szeparáció M2 előtti döntése megegyezik a korábbi halasztással.
- **Korábbi nyitott pontok, amelyeket a terv nem ütemez** (a `PROGRESS.md` „Következő kis követő feladat” listája):
  - pre-M1 L1 → T16 (L6);
  - pre-M1 L2 → T6/T1 (L5);
  - pre-M1 I3 → T15 (L7);
  - az ADR 0007 kiegészítése a kézi CSRF-szabályokkal (doc), a szigorú `loginExpiresAt`, valamint a caddy újraindulási hibája (`restart`/`depends_on`; a T15 érinti a compose-t): ezeket a T15-be érdemes felvenni, vagy a `PROGRESS.md`-ben nyitva hagyni.

## Nyitott kérdések / kockázatok
- A K1 javítása (teljes dokumentum-parse és kulcshalmaz-egyezés) egzotikus, de a Claude Code által elfogadott fájlokat `INVALID_YAML`-lal elutasíthat. Ez az ADR 0012 szellemében elfogadható (fail-closed), és a bájtazonosságot nem érinti, mert csak érvényes fájlokra szól.
- Az L6 SCRAM-verifier javaslata kb. 20 sor `node:crypto`-kód (PBKDF2 + HMAC + SHA-256). Ha a T16 diffjébe nem fér bele, a maradék kockázat (jelszó a konténerlogban, csak hibás `ALTER ROLE` esetén) dokumentálva elfogadható.
- Az I1 (aszimmetrikus titkosítás) emberi vagy architect döntés, SPEC 8.1-módosítással. Az M1-et nem blokkolja.

## Következő lépésnek
- **Architect / orchestrator (ezen a branchen vagy közvetlenül a merge után, csak dokumentáció):**
  - a K1, K2 és K3 javítását fel kell venni a T4, T7/T9/T10 és T1 elfogadási feltételei közé;
  - az ADR 0012 2. pontját ki kell egészíteni (teljes dokumentum-parse, kulcshalmaz-egyezés, preambulum-szabály);
  - az I2 pontjait fel kell venni az „Átvitt követelmények” közé.
  - Az alacsony pontok (L1–L8) a feladatok developerének implementációs útmutatásként mehetnek. Azokat a feladat-szintű security-review számon kéri.
- **Feladat-szintű security-review (T2, T4, T5, T6, T7, T11, T12, T13, T15, T16):** a fenti találatokat és az ADR 0011 invariánsait kell mérni.
- **Integrator:** biztonsági szempontból a docs-branch merge-elhető. A közepes találatok a feladatok elfogadási feltételeibe kerülnek, egyik sem igényel kódot ezen a branchen.

VERDICT: APPROVE

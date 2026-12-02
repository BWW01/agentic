# 0015 – Üzemeltetési keményítés az M1-ben: DB-szerepkörök, hálózatok, image-ek, `/health`, `MASTER_KEY`

**Státusz:** elfogadva (2026-12-02, architect, M1 tervezés; az ember a döntést az orchestratorra delegálta). Átdolgozva 2026-12-02-én a `docs/handoff/M1-plan-reviewer.md` (6. blokkoló) és a `docs/handoff/M1-plan-security.md` (L1, L3, L6, L7, I2) alapján. A végrehajtás védett fájlokat érint (`docker-compose.yml`, `.env.example`, `Caddyfile`), ezért a merge emberi jóváhagyást kér (`docs/plan/M1.md` T15, T16).

## Kontextus
- **Az M0 security-review-k M1-re halasztott pontjai** (`PROGRESS.md`; `M0-T3-security.md` L4/L5, `M0-T9-security.md` L2–L4, I5–I7, `M0-T4-security.md` 4., `M0-T5-security.md` 4.):
  - az app superuserként csatlakozik;
  - az image-ek csak taggel vannak rögzítve;
  - a compose-hálózat lapos (a web és a caddy eléri a db-t);
  - a `.dockerignore` túl tág;
  - a `.env.example` `CHANGE_ME` értékeket tartalmaz;
  - a web image-ben nincs `USER`;
  - a migrációs lock határidő nélkül vár;
  - a `/health` hitelesítés nélkül ad részleteket;
  - a cookie nem port-szeparált.
- **A `PROGRESS.md` további M1-es tételei** (`pre-m1-hardening-security.md`, `pre-m1-hardening-reviewer.md`):
  - a caddy konténer egy Docker Desktop-újraindítás után 127-es kóddal leállt, és nem állt helyre magától;
  - a `db:migrate`-nek nincs csatlakozási timeoutja (I3);
  - a DB-URL-ek query részében a vezérlőkarakterek (NUL stb.) nincsenek elutasítva (L1);
  - a runner-kiesés észlelési ideje a dokumentációban 20 s, a `PROGRESS.md`-ben 25 s;
  - a runner által tárolt `loginExpiresAt` az api-ban nincs szigorúan validálva.
- **ADR 0011:**
  - az M1-ben a credential-API-hoz `MASTER_KEY` kell az api-ban;
  - az api-nak kimenő HTTPS kell az `api.deepinfra.com` felé;
  - a publikus `/health` később elárulná, van-e DeepInfra credential.
- **M0-T3 reviewer 6.:** el kell dönteni a `WORKSPACE_ROOTS` elválasztóját.

## Döntés

### 1. Nem-superuser alkalmazás-szerepkör és egyszeri migrációs szolgáltatás
- **Két szerepkör:**
  - **tulajdonos:** a Postgres image `POSTGRES_USER`-e (superuser). Csak migrál, és a konténerek közül csak a migrációs szolgáltatás kapja meg;
  - **alkalmazás:** `APP_DB_USER` (alapértelmezés `agent_studio_app`), `APP_DB_PASSWORD`.
    - Jogok: `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`, `CONNECT` az adatbázisra, `USAGE` a `public` sémán, `SELECT, INSERT, UPDATE, DELETE` minden táblán, `USAGE, SELECT` minden szekvencián.
    - Nincs DDL, `TRUNCATE` és jog a `drizzle` sémához.
    - A jövőbeli migrációk tábláit is eléri: `ALTER DEFAULT PRIVILEGES FOR ROLE <tulajdonos> IN SCHEMA public …`.
- **`ensureAppRole`** (`packages/db/src/app-role.ts`): idempotens, a `db:migrate` futtatja minden migráció után, ha az `APP_DB_USER` és az `APP_DB_PASSWORD` be van állítva.
  - Szerepkör-létrehozás, ha nincs; jelszó- és attribútum-beállítás; jogosultságok.
  - Így meglévő volume-on is működik; az init script csak üres volume-on futna.
  - Validáció:
    - a név `^[a-z_][a-z0-9_]{0,62}$`;
    - a jelszó `^[A-Za-z0-9_-]{24,128}$`;
    - ha az alkalmazás-szerepkör a tulajdonossal egyezik, a futás hibával áll le.
  - **A jelszó SCRAM-verifierként megy át** (security L6): a kliens számolja ki a `SCRAM-SHA-256$4096:<salt>$<StoredKey>:<ServerKey>` értéket (PBKDF2 + HMAC-SHA-256, `node:crypto`, ahogy a `psql \password`), és az `ALTER ROLE … PASSWORD '<verifier>'` csak ezt tartalmazza. Így egy elbukó utasítás a Postgres szerverlogjába sem írja ki a nyers jelszót.
  - **Minden azonosító idézett:** a szerepkör, a tulajdonos és az adatbázis neve (`current_user`, `current_database()`) a postgres.js `sql(identifier)` vagy a Drizzle `sql.identifier()` segítségével kerül az utasításba, string-összefűzés nélkül.
  - Kimenet: fix szövegek; a jelszó, a verifier és az URL soha nem jelenik meg.
- **Compose:**
  - új, egyszeri `migrate` szolgáltatás (az api image-ből; `command: bun packages/db/src/migrate.ts`; `restart: "no"`).
    - Env: `MIGRATION_DATABASE_URL` (tulajdonos) és `APP_DB_*`.
  - az `api` a `migrate` szolgáltatás `service_completed_successfully` állapotától függ.
    - Csak az alkalmazás-szerepkör URL-jét kapja (`DATABASE_URL`), a tulajdonosét nem. Az URL `${APP_DB_USER:?…}` és `${APP_DB_PASSWORD:?…}` alakból épül, így hiányzó érték esetén a compose el sem indul, és csendben sem esik vissza a superuserre.
    - Indításkor már nem migrál (az `api.Dockerfile` `CMD`-je csak a szervert indítja).
    - Induláskor `warn` sort ír, ha `current_setting('is_superuser') = 'on'`. Ez az elfelejtett fejlesztői átállást mutatja.
- **Host:**
  - a `bun run db:migrate` a `MIGRATION_DATABASE_URL`-t használja; ha nincs, a `DATABASE_URL`-t, figyelmeztetéssel;
  - a runner és a `bun run dev` api-ja a `DATABASE_URL`-t (alkalmazás-szerepkör);
  - a tesztek továbbra is a `TEST_DATABASE_URL`-t (tulajdonos), mert a teszt-DB-t migrálják és csonkolják (ADR 0006).
  - **A host `.env` továbbra is tárolhat superuser-URL-t** (`MIGRATION_DATABASE_URL`, `TEST_DATABASE_URL`). Az M3-tól egy fájlolvasó agent ezt elérheti (ADR 0011 kockázata), és superuserként parancsot futtathat a db-konténerben. A `docs/dev-setup.md` kimondja ezt, és javasolja a `MIGRATION_DATABASE_URL` alkalmankénti megadását (`MIGRATION_DATABASE_URL=… bun run db:migrate`) a `.env` helyett.
- **DB-URL-ek ellenőrzése (pre-M1 security L1):** az `assertDatabaseUrl` és a teszt-DB guard a dekódolt query-kulcsokban és -értékekben elutasítja a vezérlőkaraktereket (`\p{Cc}`, köztük a NUL-t), és query-név allowlistet használ. Ez a `MIGRATION_DATABASE_URL`-re is érvényes.

### 2. Compose-hálózatok és újraindulás
- **`edge`:** `caddy`, `web`, `api`.
- **`backend`:** `api`, `migrate`, `db`.
- A `web` és a `caddy` nincs a `backend` hálózaton, így nem éri el a db-t.
- Egyik hálózat sem `internal: true`:
  - a db hostra publikált portjához (`127.0.0.1:5432`, a runnernek) és a caddy portjához nem-internal hálózat kell;
  - az api-nak kimenő HTTPS kell a DeepInfra modell-listához (ADR 0011).
- A `web` a Caddy nélkül is eléri az api-t az `edge` hálózaton. Ezt az api host-allowlistje és auth-ja fedi; `edge-web`/`edge-api` szétválasztás és egress-proxy: MVP+.
- **Újraindulás:** a hosszan futó szolgáltatások (`db`, `api`, `web`, `caddy`) `restart: unless-stopped`. A `caddy` `depends_on` feltételei nem akadályozhatják a Docker-démon újraindulása utáni automatikus helyreállást. A T15 reprodukálja a 127-es kilépést (Docker Desktop-újraindítás), és a `depends_on`/`restart` beállítást úgy állítja be, hogy a stack kézi beavatkozás nélkül helyreálljon.

### 3. Image-ek, build context, futtatás
- **Digest-rögzítés:** minden base image `tag@sha256:` alakban (`oven/bun`, `caddy`, `postgres`).
  - Frissítés: kézi, mérföldkövenként egyszer (`docker buildx imagetools inspect <tag>`). A digest a handoffba kerül.
  - Renovate vagy CI: MVP+.
  - A `# syntax=docker/dockerfile:1` sort, ha nincs rá szükség, el kell hagyni, vagy azt is digesttel kell rögzíteni.
- **`.dockerignore`:**
  - az `!apps/web` helyett csak a szükséges web-fájlok és -könyvtárak;
  - további kizárások: `**/.npmrc`, `**/.envrc`, `**/id_*`, `**/*.p12`, `**/*.pfx`, `**/secrets*`, `apps/web/dist`.
  - Egy új web-könyvtár felvétele a `.dockerignore` módosítását is igényli. Ha elmarad, a build hibásan, hangosan elbukik, nem csendben.
- **A web image-ben `USER 65534`**, a Caddy XDG-könyvtáraival. Compose nélkül sem fut rootként.
- **Log-rotáció:** minden szolgáltatáson `logging: { driver: json-file, options: { max-size: 10m, max-file: "3" } }` (compose `x-` horgonnyal).
- **Opcionális fejlécek** a meglévő biztonsági fejlécek mellé: `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`. A CSP nem lazul (pl. a `script-src`-be nem kerül `blob:`).

### 4. Migrációs lock és csatlakozás határidővel
- A `runMigrations` továbbra is egyetlen kapcsolatos (`max: 1`) poolon fut, így a lock, a migráció és az unlock ugyanazon a kapcsolaton marad. A meglévő komment és teszt megmarad.
- **Csatlakozási timeout** (pre-M1 security I3): a migrációs kapcsolat `connect_timeout`-ot kap (10 s). Egy függő TCP-csatlakozás nem tartja vissza a migrátort.
- **Lock:** a `pg_advisory_lock` helyett `pg_try_advisory_lock`-ot próbál ciklusban (1 s szünettel).
  - 10 s-onként fix szövegű „waiting for migration lock” sort ír.
  - **120 s** után fix üzenettel, 1-es kóddal kilép.
- Az időzítés injektálható órával tesztelhető.

### 5. A `/health` hitelesítés nélkül csak összefoglalót ad
- **Bejelentkezés nélkül** a `/health` válasza `{ status, time }`.
  - A HTTP-kód szabálya változatlan: 200, illetve 503, ha a DB nem érhető el.
  - A Docker healthcheck csak a státuszkódot nézi, így nem változik.
- **Érvényes sessionnel** a teljes válasz megy: `checks.db`, `checks.runner`, `checks.claudeAuth`, az M3-tól `checks.deepinfra`.
  - Indok: az `authMethod`, a `loginExpiresAt`, a heartbeat kora és (ADR 0011 8.) a DeepInfra credential léte nem tartozik a hitelesítés nélküli felületre.
- **Megvalósítás:**
  - a `/health` publikus útvonal marad (ADR 0007). A handler maga ellenőrzi a sessiont, opcionálisan, a meglévő `sessionTokenOf` + `sessions.isValid` párossal;
  - **fail-closed:** a session-ellenőrzés bármilyen hibája vagy időtúllépése (pl. DB-hiba) esetén az összefoglaló megy ki;
  - a session-ellenőrzés nem állít be cookie-t, és nem hosszabbítja a sessiont;
  - `Cache-Control: no-store` és `Vary: Cookie` (ADR 0014 9.);
  - a `packages/shared/src/health.ts` két sémát exportál: `healthSummarySchema` és `healthResponseSchema`;
  - a web `HealthCard` az összefoglaló alakot „bejelentkezés szükséges” állapotként kezeli, és auth-frissítést indít.
- **Szigorú `loginExpiresAt`:** az api a runner által tárolt `claudeAuth.loginExpiresAt`-et ISO-dátumként (vagy `null`-ként), az `authMethod`-ot pedig rövid, nyomtatható ASCII stringként (vagy `null`-ként) validálja. Hibás érték esetén `null` megy ki, nem nyers szöveg.

### 6. `MASTER_KEY` az api-ban
- **Formátum:** szigorú base64, dekódolva pontosan 32 bájt (SPEC 10.):
  - regex: `^[A-Za-z0-9+/]{43}=$`;
  - oda-vissza ellenőrzés: `Buffer.from(v, 'base64').toString('base64') === v`. A Node engedékeny dekódolója így nem fogad el elgépelt, base64url- vagy hex-értéket.
- **Üres és szóközös érték:** az üres string „nincs beállítva”. A csak szóközből álló vagy bármilyen más hibás érték esetén az api indításkor leáll, és csak a változó nevét írja ki.
- **Ha nincs beállítva:** az api elindul.
  - A `POST /credentials` 503 `NOT_CONFIGURED` választ ad (ADR 0014).
  - A `GET` és a `DELETE /credentials` működik, mert nem fejt vissza.
  - Indok: az M0 funkciói (login, health) és az agent-könyvtár ne álljon le egy még nem használt kulcs hiánya miatt. A titkosítást igénylő művelet viszont fail-closed.
- **Kulcs-ellenőrző érték:** a titkosított blob tartalmazza a `HMAC-SHA256(MASTER_KEY, "agent-studio:key-check")` első 8 bájtját (formátum: `docs/plan/M1.md` T11). Egy `MASTER_KEY`-csere után a visszafejtés egyértelmű „rossz kulcs” hibát ad, nem általános hitelesítési hibát.
- **Rotáció:** nincs megvalósítva (MVP+). A `docs/dev-setup.md` kimondja:
  - a `MASTER_KEY` cseréje után a tárolt credentialök használhatatlanok;
  - rotáció = törlés és újra-létrehozás;
  - a kulcsot a DB-mentéstől külön kell menteni.
- **A compose** az api-nak `MASTER_KEY: ${MASTER_KEY:-}` értéket ad át.
- **A `.env.example`:** a `MASTER_KEY` üres, és mellette ott a generáló parancs.

### 7. `.env.example`
- **A `CHANGE_ME` értékek helyett üres értékek** és generáló parancsok.
  - A két DB-URL (fejlesztői és teszt) kommentezett sablonsorként szerepel; a sablon jelszó helyén `<…>` jelölő áll.
- **Az elavult `ALLOWED_HOSTS` kommentek** frissítése (`docker-compose.yml:48`, `.env.example:33-34`). Az api a literális loopback IP-ket (`127.0.0.1`, `::1`) mindig engedi (`pre-m1-hardening`).
  - A `127.0.0.1` csak a Caddy miatt kell a listába, ha a böngésző a `127.0.0.1:8080` címet használja.
- **`WORKSPACE_ROOTS`:**
  - az elválasztó a **`:`** (mint a `PATH`-nál és a Node `path.delimiter`-nél); minden elem abszolút útvonal, üres elem nem lehet;
  - a feldolgozás és a validáció az M2 projekt-CRUD feladata; az M1 csak a kommentet frissíti.

### 8. Cookie port-szeparáció
- **Az M1 csak dokumentál** (`docs/dev-setup.md`):
  - a böngésző cookie-jai nem portfüggők, így egy ugyanazon a hostnéven (pl. `localhost`) futó másik szolgáltatás megkapja az `as_session` cookie-t;
  - ne fusson megbízhatatlan szolgáltatás ugyanazon a hostnéven.
- **A technikai megoldás az M2 előtt dönthető el:**
  - `__Host-` előtag (csak `Secure`, azaz HTTPS mellett működik);
  - dedikált hostnév (pl. `agent-studio.localhost`);
  - rövidebb élettartam.

### 9. Lezárt vizsgálatok
- **Kliensenkénti rate limit:** a login-limiter globális (nem kliensenkénti). Ez a Caddy mögött szándékos: minden kliens címe azonos (`apps/api/src/auth/rate-limit.ts`). A `PROGRESS.md` „felülvizsgálat a T9 után” pontja ezzel lezárható, nincs teendő.
- **A runner-kiesés észlelési ideje:** a 15 s-os stale-küszöb, az 5 s-os UI-poll és a 4 s-os kérés-timeout miatt **legrosszabb esetben kb. 25 s**. A `docs/dev-setup.md` (T15) és a `PROGRESS.md` (integrator) ezt az egy értéket használja.

### 10. WebSocket
Az M1 nem vezet be WebSocketet. A WS upgrade saját Origin- és session-ellenőrzése (`M0-T5-security.md`) az M3 event-stream feladatának kötelező eleme marad.

## Következmények
- Egy kompromittált `web`/`caddy` konténer nem éri el a Postgrest. Egy kompromittált **api konténer** nem tud DDL-t futtatni és nem tud szerepköröket módosítani. A hoston ez csak akkor igaz, ha a superuser-URL nincs a `.env`-ben (1. pont, Host).
- **Új env-változók** (SPEC 10. bővítés): `APP_DB_USER`, `APP_DB_PASSWORD`, `MIGRATION_DATABASE_URL`.
  - Meglévő telepítésnél a `.env`-et kézzel kell bővíteni. Az átállás lépéseit a `docs/dev-setup.md` leírja: a `migrate` szolgáltatás első futása létrehozza a szerepkört, a `DATABASE_URL` átírandó az alkalmazás-szerepkörre.
  - Az új nevek az M3 redakciós és gyerekfolyamat-allowlist listáján is szerepelnek (átvitt követelmény): a runner gyerekfolyamatai nem kaphatják meg őket.
- **Fejlesztés:** a host `.env`-ben két DB-URL lehet (alkalmazás, tulajdonos).
- **Integrációs teszt:** az `ensureAppRole` tesztje a teszt-clusteren cluster-szintű szerepkört hoz létre. Ezért a teszt-helper csak `as_test_role_<véletlen>` nevet fogad el, így egy tesztfutás sem írhatja át vagy törölheti a fejlesztői `agent_studio_app` szerepkört.
- **A `/health` összefoglalója** a login előtti hibakeresést kevésbé részletessé teszi. Ezt a bejelentkezett `/settings` oldal pótolja.
- **Digest-frissítés:** a kézi folyamat elmaradhat; a mérföldkő-lezárási ellenőrzőlistán szerepel.
- **SPEC-eltérések** (a `SPEC.md`-ben `[ADR 0015]` jelöléssel): 3. (konténerek, hálózatok), 5.6 (`NOT_CONFIGURED`), 6. (`/health`), 10. (új env-változók, `MASTER_KEY`, `WORKSPACE_ROOTS`), 12. (az M1 része az üzemeltetési keményítés).

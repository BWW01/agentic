Átnézett commit: 8f496bb38c801081c709272268eef60013f77afb

# M0-T3 – DB bootstrap – security review

Branch: `feat/db-bootstrap`. A kódcommit `1fbd1b4`, utána csak ADR és docs commitok jöttek (`a34fa28`, `8f496bb`, majd a tester handoffja: `039a529`).

## Összefoglaló
Nincs kritikus, magas vagy közepes súlyosságú találat. A truncate elleni védelem két rétegű:
- URL-ellenőrzés kapcsolat előtt;
- szerveroldali `current_database()` ellenőrzés minden truncate előtt.

Az URL-réteg megkerülhető (L1), de valódi Postgresen igazoltam, hogy ilyenkor a szerveroldali ellenőrzés megállítja a futást, és a dev DB nem sérül.

Titok sem a migrátor, sem a `test:db`, sem a drizzle-kit kimenetében nem jelent meg. A compose csak loopbackre köt, és `${VAR:?}`-t használ. A migráció nem tartalmaz GRANT-ot vagy extensiont. Öt alacsony súlyosságú találat és néhány megjegyzés maradt.

## Mit csináltam
- Átnéztem a `git diff main...feat/db-bootstrap` diffet. Elolvastam:
  - a CLAUDE.md-t;
  - a `docs/plan/M0.md` T3 szakaszát;
  - az ADR 0006-ot és 0010-et;
  - a SPEC 5.7 és 10. fejezetét;
  - a developer és a tester handoffját.
- Átnéztem a postgres.js 3.4.10 forrását (`parseOptions`, `parseUrl`, `StartupMessage`), hogy lássam, mit küld ténylegesen a szervernek egy adott URL.
- Docker-próbát futtattam egy eldobható compose projekttel (`-p secprobe-t3`). A véletlen jelszavas env-fájl a repón kívül volt, a futás után `down -v`-vel leállítottam, az env-fájlt `shred`-del töröltem. A `dms-tenants-*` konténerekhez nem nyúltam.
- `bun run test:db` a próba-DB-n: 1352 pass, 0 fail, 0 skip. A jelszó 0-szor fordult elő a kimenetben. `bun test` DB nélkül: 21 skip, 1 todo, 0 fail.

### 1. Truncate-biztonság (`packages/db/src/testing.ts`)
A dev DB-be (`agent_studio`) előbb egy canary sort tettem, aztán `createTestDb` különféle `TEST_DATABASE_URL`-ekkel futott. A canary minden esetben megmaradt.

| Próba | Eredmény |
|---|---|
| `.../agent_studio_test?database=agent_studio` | URL-guard átengedi, **a szerveroldali ellenőrzés elutasítja** (L1) |
| `...?db=agent_studio` | a kapcsolat elbukik, elutasítva |
| multihost `h1:1,h2:5432/...` | URL-guard elutasítja (érvénytelen URL) |
| `agent%5Fstudio_test` | a postgres.js nem dekódolja a path-t, ezért nem létező DB, elutasítva (L3) |
| `[::1]` | a kapcsolat elbukik (a port csak IPv4-loopbacken van), elutasítva |
| `?options=-c search_path=public` | elfogadva, de csak a `_test` DB-n belül hat; ez rendben van |
| nagybetűs `_TEST`, `_test_old`, üres név, hiányzó URL | elutasítva (unit tesztek, és én is ellenőriztem) |

- Szerveroldali ellenőrzés: `createTestDb` először a `current_database()`-t ellenőrzi, csak utána migrál, és a `truncate()` minden híváskor újra ellenőriz (testing.ts:101, 106, 114). Ha nem jön vissza sor, a `row?.name.endsWith` ág szintén hibát dob.
- A táblanevek a statikus Drizzle sémából jönnek, `sql.identifier`-rel; injekcióra nincs lehetőség.
- Az ellenőrzés kapcsolatnyitás előtt fut; a hamis TCP-listeneres unit teszt ezt igazolja.

### 2. Titokszivárgás
- `db:migrate` hibás jelszóval, nem létező DB-vel, `sslmode=require`-rel és hibás percent-encodinggal is csak fix szöveget vagy a Drizzle `Failed query: ...` üzenetét írja ki. URL és jelszó nem jelenik meg.
- `assertDatabaseUrl` szándékosan nem csatolja `cause`-ként a parser hibáját; ez helyes, mert a Bun `URL` hibaüzenete idézi a bemenetet.
- `drizzle-kit push` hibás jelszóval és elérhetetlen porttal: a kimenet sem a jelszót, sem az URL-t nem tartalmazza (a `verbose` SQL-t ír ki, hitelesítő adatot nem). A `drizzle.config.ts` nem tartalmaz beégetett URL-t.
- `test:db`: az üzenetek fix szövegek, a unit teszt ezt rögzíti.

### 3. Compose
- A port `127.0.0.1:5432:5432`. Ellenőriztem: `ss` szerint a listener `127.0.0.1:5432`.
- `POSTGRES_USER`, `POSTGRES_PASSWORD` és `POSTGRES_DB` `${VAR:?}` formában szerepel, beégetett titok nincs. A healthcheck a `$$`-escape miatt a konténeren belül fejti ki a változókat.
- `pg_hba`: a konténeren belüli loopback `trust` (az image alapértelmezése), minden más `scram-sha-256`. A hostról hibás jelszóval csatlakozva `28P01`-et kaptam, vagyis a hitelesítés a hostról érvényesül.
- Nevesített volume. Az init script `:ro` mounttal kerül be, és csak `CREATE DATABASE agent_studio_test`-et tartalmaz.

### 4. `.env.example`
- Csak placeholderek vannak benne (`CHANGE_ME` vagy üres). A `.gitignore` kizárja a `.env` és `.env.*` fájlokat, a `.env.example` kivétel.
- `SESSION_SECRET` (`openssl rand -hex 32` = 64 karakter) és `MASTER_KEY` (`openssl rand -base64 32` = 32 bájt): az útmutatás helyes.
- `ADMIN_PASSWORD_HASH="\$argon2id\$..."`: próbával igazoltam, hogy a Bun literális `$`-t ad vissza, a `docker compose config` pedig `$$`-t, ami szintén literális `$`. A kommentnek az az állítása is igaz, hogy a Bun egyszeres idézőjelen belül is kifejti a `$`-t (`'$argon2id$v=19'` → `=19`). A `hash-password` generátor helyesen escape-el (scripts/hash-password.ts:17).

### 5. Migráció
- `0000_init.sql`: nincs benne GRANT, REVOKE, `CREATE EXTENSION` vagy függvény. A `gen_random_uuid()` a PG13+ beépített függvénye; a DB-ben csak a `plpgsql` extension van.
- A 16 FK akciója egyezik az ADR 0010 táblázatával (soronként összevetettem).

### 6. Commitolt fájlok
A diffben nincs valódi titok. A tesztekben csak nyilvánvalóan hamis értékek vannak (`fake-pw`, `secret-ish-pw`, `fake-pw-t3`). Új függőség nincs, a `bun.lock` nem változott.

## Nyitott kérdések / kockázatok
**L1 – alacsony – az URL-guard nem nézi a query paramétereket** (`packages/db/src/testing.ts:28-35`, `assertSafeTestDatabaseUrl`)
- Forgatókönyv: a postgres.js minden ismeretlen query paramétert startup-paraméterként küld, és ezek felülírják a path-ból vett adatbázist (postgres.js `StartupMessage`, `Object.assign({user, database}, options.connection)`). Így a `postgres://...@127.0.0.1/agent_studio_test?database=agent_studio` URL átmegy a névellenőrzésen, de a dev DB-hez kapcsolódik.
- Jelenleg a szerveroldali `current_database()` ellenőrzés megállítja; próbával igazoltam.
- Javaslat: `assertSafeTestDatabaseUrl` utasítsa el a `database`, `db`, `user` és `options` query paramétert, vagy csak allowlistet engedjen (pl. `sslmode`). Kell hozzá egy unit teszt is.

**L2 – alacsony – az azonos DB felismerése host-string alapú** (`testing.ts:32`, 62-75)
- Forgatókönyv: `localhost`, `127.0.0.1`, `[::1]` vagy egy DNS-alias ugyanarra a szerverre különbözőnek számít. Ha a dev DB neve maga is `_test` végű (pl. `DATABASE_URL=.../x_test` localhosttal, `TEST_DATABASE_URL=.../x_test` 127.0.0.1-gyel), a guard átengedi. Ilyenkor a szerveroldali ellenőrzés sem segít, és a dev DB kiürül.
- Ez csak szokatlan elnevezésnél fordulhat elő.
- Javaslat: utasítsa el, ha a `DATABASE_URL` adatbázisneve is `_test` végű, vagy rögzítse ezt a dokumentációban.

**L3 – alacsony – dekódolási eltérés** (`testing.ts:34`; `client.ts` doc-komment)
- A guard `decodeURIComponent`-tel dekódolja a path-t, a postgres.js 3.4.10 viszont nem (`database: (url.pathname || '').slice(1)`). A `client.ts` kommentje ("postgres.js decodes them") a path esetében téves.
- A hatás jelenleg csak konzervatív irányú (elutasítás vagy nem létező DB), de a két parser eltérése a guardok gyenge pontja.
- Javaslat: a komment javítása, és/vagy a percent-encodingot tartalmazó adatbázisnév elutasítása.

**L4 – alacsony (defense in depth) – az alkalmazás Postgres superuserként csatlakozik**
- A hivatalos image a `POSTGRES_USER`-t superuserként hozza létre (ellenőriztem: `rolsuper = t`), és a `DATABASE_URL` ezt használja.
- Forgatókönyv: egy későbbi SQL-injekció az api-ban a superuser jogai miatt `COPY ... TO PROGRAM` útján parancsfuttatássá válhat a db-konténerben.
- Javaslat: a T9-ben vagy az M1-ben legyen egy külön, nem superuser alkalmazás-szerep (például init scripttel), ADR-rel.

**L5 – alacsony – a `CHANGE_ME` placeholder érvényes jelszóként működik** (`.env.example:13`, 18, 24)
- Forgatókönyv: ha a felhasználó módosítás nélkül másolja a fájlt, a DB jelszava `CHANGE_ME` lesz. A `:?` csak a hiányzó vagy üres értéket szűri.
- A port csak loopbacken érhető el, és SCRAM védi, ezért a kockázat kicsi.
- Javaslat: a T9 `docs/dev-setup.md` hangsúlyozza a cserét, vagy az api/runner env-validáció utasítsa el a `CHANGE_ME` jelszót a `DATABASE_URL`-ben.

**Megjegyzések (nem találatok):**
- `postgres:16-alpine` digest nélkül van rögzítve. Elfogadható dev-célra; a T9-ben érdemes digestet megfontolni.
- A `db:migrate` hibaüzenete elrejti a valódi okot: hibás jelszónál is csak `Failed query: CREATE SCHEMA ...` jelenik meg. A `cause.code` (pl. `28P01`) és a `cause.message` biztonságosan kiírható lenne, mert a postgres.js üzenete nem tartalmaz jelszót. Ez használhatósági kérdés.
- Párhuzamos migráció advisory lock nélkül (a developer 3. pontja): T9.

## Következő lépésnek
- Az L1–L3 egy kis követő commitban javítható (query-param allowlist, `_test` végű `DATABASE_URL` elutasítása, a komment javítása); merge-blokkolónak nem tartom őket.
- L4 és L5: T9 (compose stack, dev-setup dokumentáció), szükség szerint ADR-rel.
- Ember: a védett fájlok (`migrations/**`, `docker-compose.yml`, `.env.example`) jóváhagyása a merge előtt.

VERDICT: APPROVE

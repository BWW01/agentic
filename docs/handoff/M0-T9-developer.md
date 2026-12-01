# M0-T9 – Teljes compose stack – developer

Branch: `feat/compose-stack` (worktree: `/home/richrd/projects/agent-studio-wt/compose-stack`). A T3 tetejére épül (`8f496bb`). A rebase-t az új `main`-re az integrator végzi.
Commitok: `6f9ff3f` (api/db/runner keményítés), `34f164a` (image-ek, compose, Caddy, dokumentáció), valamint ez a handoff.
**Védett fájlokat érint:** `docker-compose.yml`, `Caddyfile`, `.env.example`. Az ember előre jóváhagyta.

## Összefoglaló
- A `docker compose up` elindítja a `db`, `api`, `web` és `caddy` szolgáltatást. Hostra csak a caddy (`127.0.0.1:8080`) és a db (`127.0.0.1:5432`, ADR 0002) publikált.
- A `PROGRESS.md` összes T9-es kötelező pontja elkészült, mindegyik teszttel vagy kézi ellenőrzéssel.
- Az M0 end-to-end 1–6. lépése Dockerrel lefutott, mind zöld (részletek lent). A teljes stack után a `bun run test:db` 1417 pass, 0 skip, 0 fail.
- Közben találtam és javítottam egy hibát: a `hash-password` ajánlott, rejtett promptja valódi TTY-n nem működött (a második prompt „The operation was aborted” hibával kilépett). A javításhoz pty-s regressziós teszt tartozik.
- Eredmények: `bun test` 1429 teszt, 0 fail (25 skip DB nélkül); `bun run lint` zöld; `bun run typecheck` zöld.
- Diff a `bun.lock` és a `docs/` nélkül, a T3 tetejéhez (`8f496bb`) mérve: **1059 +, 47 −** (28 fájl). Új npm-függőség nincs, a `bun.lock` nem változott.

## Mit csináltam

### Örökölt WIP (Host allowlist)
Megtartottam és befejeztem:
- `apps/api/src/middleware/host.ts`: ha a kérés `Host` fejléce és URL-hostja nincs a listán, a válasz 403 `FORBIDDEN`. Ez minden más middleware előtt fut (body limit, CSRF, session, rate limit), így egy rebindelt login a rate limitből sem fogyaszt.
- Változtatások a WIP-hez képest:
  - az `ALLOWED_HOSTS` **csak szóközzel** tagolható, mert a Caddy `host` matcherje ugyanezt az értéket kapja; a vesszős alak hibás env-ként elutasítva;
  - a `name:port` bejegyzést elutasítjuk (az IPv6-hoz legalább két kettőspont kell);
  - bekötöttem az `index.ts`-be, ami eddig hiányzott.
- Az alapértelmezett lista: `localhost 127.0.0.1 ::1`.
- ADR 0009: a 403 sor kiegészítve a Host-elutasítással.

### API (`apps/api`)
- **Hash ellenőrzése induláskor:** a `Bun.password.verify` (1.4.5) hibás hash-re **nem dob**, hanem `false`-t ad, ezért egy próba-verify nem fogná meg. Helyette az env-séma szigorú PHC-ellenőrzést végez (`isWellFormedArgon2Hash`):
  - `v=19`;
  - `m`/`t`/`p` tartomány;
  - legalább 8 bájt só és 16 bájt hash, base64-ben.

  Hibás hash esetén exit 1, a log csak ennyit ír: `invalid environment: ADMIN_PASSWORD_HASH`. Teszt: `env.test.ts`, `index.test.ts`.
- **`maxRequestBodySize`:** 2 MiB (`MAX_REQUEST_BODY_BYTES`). Az app 1 MiB-os limitje alatta van, így 1–2 MiB között a 413 API-formátumú marad, efölött a Bun utasít el. Teszt: valódi szerver, nyers sockettel.
- **`/health` keményítés (T4 security 6.):**
  - külön health pool: `max: 2`, `connect_timeout` 2 s, szerveroldali `statement_timeout` 2000 ms. Ez a postgres.js `connection` startup-paramétere (a README alapján ellenőrizve);
  - single-flight: a párhuzamos kérések egy DB-ellenőrzést osztanak meg;
  - `warn` log csak az ok → hiba váltáskor, utána `debug`.

  Tesztek: `health-flood.test.ts`, `client.test.ts` (connect timeout), `pool-options.test.ts` (DB-s).
- **Compose `$`-kezelés:** kézzel ellenőriztem, lásd az E2E részt.

### DB (`packages/db`)
- `createDb` új opciói: `connectTimeoutSeconds`, `statementTimeoutMs`.
- `runMigrations`: `pg_advisory_lock(72093001)` egy `max: 1` poolon. A lock, a migráció és az unlock ugyanazon a kapcsolaton fut, a kapcsolat zárása is elengedi a lockot. DB-s teszt igazolja, hogy a migráció a más session által tartott lockra vár.

### Runner
- `exec.ts`: a timeout a stdout olvasását is lezárja, ha egy leválasztott unoka nyitva tartja a pipe-ot (T6 security 3.). Teszt: valódi unokafolyamattal; a régi kóddal elbukik.
- A gyökér `runner` script: `bun apps/runner/src/index.ts`. Közvetlenül indít, a gyökér `.env`-et a Bun automatikusan betölti. A `bun run runner`-nek küldött SIGTERM eljut a runnerhez (T6 security 4.). Teszt: `index.test.ts`; a régi `--filter` scripttel elbukik. Az E2E-ben is kipróbáltam.

### `hash-password` (hibajavítás)
- Ok: egy `for await` ciklusból való korai kilépés lezárja a stdint, ezért a második prompt azonnal hibával kilépett. A javítás `data` listenerrel olvas.
- Teszt: `script(1)`-gyel pty-t foglal, kétszer beírja a jelszót, és ellenőrzi, hogy a jelszó nem jelenik meg a kimeneten, a hash pedig ellenőrizhető. Ha nincs `script` bináris, a teszt kimarad.

### Docker / Compose / Caddy
- **`docker/api.Dockerfile`:**
  - alap: `oven/bun:1.4.5-slim`, a helyi Bun verziója;
  - `bun install --frozen-lockfile --production --filter '@agent-studio/api...'` (a `...` a workspace-függőségeket is kiválasztja, Bun docs `pm/filter`);
  - csak a forrásokat és a migrációkat másolja;
  - `USER bun`;
  - CMD: `sh -c "bun packages/db/src/migrate.ts && exec bun apps/api/src/index.ts"` (az `exec` miatt a SIGTERM a Bunhoz jut).

  Image-méret kb. 337 MB.
- **`docker/web.Dockerfile`:** multi-stage. A `nuxi generate` után a `scripts/csp-header.ts` legenerálja a CSP-t, majd a futó image egy `caddy:2.11-alpine`, `docker/web/Caddyfile`-lal, kb. 92 MB.
  - SPA fallback: `try_files {path} {path}/index.html /200.html`.
  - A Caddy image-et a `caddy` szolgáltatás is használja, így nincs külön statikus szerver image (pl. nginx).
- **Új image-ek indoklása:**
  - `oven/bun` (a terv előírja);
  - `caddy:2.11-alpine` (a terv Caddyt ír elő, a web is ezt használja).
- **CSP:** a Nuxt minden oldalba egy inline `window.__NUXT__` configot ír, buildenként változó buildId-vel. `'unsafe-inline'` helyett a build idején számolt `sha256` hash kerül a policyba (`scripts/csp-header.ts`, unit tesztekkel).
  - A policy: `default-src 'self'`, `script-src 'self' 'sha256-…'`, `style-src 'self'`, `img-src 'self' data:`, `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, `frame-ancestors 'none'`.
  - Ezt a web konténer küldi.
- **`Caddyfile` (front):**
  - `admin off`, `auto_https off`;
  - `header` blokk `defer`-rel: `nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `-Server`, valamint `?Content-Security-Policy "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"`. A `?` csak ott állítja be, ahol az upstream nem küld CSP-t, vagyis az api JSON-jára;
  - `@allowed host {$ALLOWED_HOSTS:localhost 127.0.0.1}`;
  - beágyazott `handle`: `handle_path /api/*` → `api:3001`, a többi → `web:8080`;
  - idegen Host → 403;
  - kommentben a localhost/VPN-only elérés és a VPN-interfészre kötés lépései.
- **Ellenőrzött dokumentáció:**
  - Caddy: env-helyettesítés (parse előtt, több tokenre is bomolhat), a `header` `defer`/`?`, a `host`/`not` matcher, a beágyazott `handle`, a globális opciók;
  - Compose: interpoláció és `--env-file`;
  - Bun: `--filter` install, Docker guide, `maxRequestBodySize` (bun-types);
  - postgres.js: README.
- **`docker-compose.yml`:**
  - `api`: nincs `ports`, `API_HOST=0.0.0.0`. Csak a felsorolt változókat kapja (nem `env_file`-t, így a `MASTER_KEY` és a `POSTGRES_*` nem jut be). A `DATABASE_URL` a `db` service-névre mutat;
  - healthcheck: `bun -e fetch(...)`, mert az image-ben nincs curl; timeout 5 s (> 3 s), start_period 30 s;
  - minden új szolgáltatás: `read_only`, `cap_drop: [ALL]`, `no-new-privileges`;
  - a web és a caddy `65534` userrel fut, a Caddy adatkönyvtárai tmpfs-en (`/tmp`) vannak;
  - a `caddy` az `api` healthy és a `web` started állapotától függ.
- **`.dockerignore`:** allowlist (`*`, majd `!` kivételek), utána újra kizárva: `**/.env*`, kulcsok, `node_modules`, `.nuxt`, `.output`, `test`. Ellenőrizve: az image-ekben nincs `.env` (csak a rendszer CA `.pem`-jei).
- **`.env.example`:**
  - új `ALLOWED_HOSTS="localhost 127.0.0.1"` kommenttel;
  - `SESSION_SECRET`: megjegyzés, hogy a cseréje mindenkit kiléptet (a generáló parancs már a T3-ban bekerült);
  - pontosított `API_HOST` komment.
- **`docs/dev-setup.md`** (magyar, lépésről lépésre):
  - `.env`, a `SESSION_SECRET` generálása;
  - a `hash-password` prompt ajánlása, a pipe kerülése (vagy `read -rs` minta);
  - a `$`-kezelés;
  - `compose up`, `claude auth login`, `bun run runner`, ellenőrzés;
  - `test:db`, az `agent_studio_test` létrehozása meglévő volume-on;
  - jelszócsere és session-visszavonás (`DELETE FROM sessions`, `SESSION_SECRET`-csere, `docker compose up -d api`, mert a `restart` nem tölti újra az env-et);
  - VPN, leállítás, fejlesztői mód.

  A psql parancsokat a futó stacken kipróbáltam.

### M0 end-to-end (Docker 29.9.1, Compose v5.6.0)
Beállítás:
- eldobható env fájl a scratchpadben (`chmod 600`), véletlen DB-jelszóval, `SESSION_SECRET`-tel és admin jelszóval;
- projekt: `-p agentstudio-t9`;
- a `5432` és a `8080` szabad volt; a `dms-tenants-*` konténerekhez nem nyúltam;
- a végén `down -v --rmi local`, az env fájl és a jelszó `shred`-del törölve.

Értéket (jelszó, hash, CLI-kimenet) nem írtam ki: a hash-t csak sha256-ujjlenyomattal hasonlítottam, a CLI-ből csak a `/health` státusz látszott.

Lépések:
1. `docker compose up -d --build --wait`: mind a négy fut; `api` healthy, `db` healthy. A hostról a `3001` és a `3000` nem érhető el.
2. `bun run runner` a hoston: `runner started`.
3. Login a `http://localhost:8080`-on (curl, `Origin` fejléccel):
   - rossz jelszó 401, jó jelszó 200 + `HttpOnly` cookie;
   - `/api/auth/me` 200, cookie nélkül 401;
   - logout után 401.

   Headless Chrome (Windows, eldobható profil) a `/login`-t a CSP mellett hibátlanul renderelte; CSP-sértés nem volt a konzolon.
4. `/api/health`: `status ok`, `db ok`, `runner ok`, `claudeAuth ok` (a host valódi `claude` CLI-jével). A tmpfs-módosítás után újra ellenőrizve: ugyanígy.
5. SIGTERM a `bun run runner` folyamatnak: a runner `runner shutting down`-nal kilépett, árva folyamat nem maradt. A `/health` 12 s múlva `runner: stale`, `status: degraded`. A UI 10 s-onként frissít, tehát legfeljebb kb. 25 s alatt mutatja „A runner nem fut” üzenetet; tipikusan kb. 15–20 s.
6. `bun run test:db` a compose Postgresen: **1417 pass, 0 skip, 0 fail**. A DB-jelszó 0-szor fordul elő a kimenetben.

Kiegészítő ellenőrzések:
- **Compose `$`:** a konténerben a `process.env.ADMIN_PASSWORD_HASH` ujjlenyomata megegyezett a Bun `--env-file` által betöltöttével (`$argon2id$v=19$`-cel kezdődik).
- A `docker compose config` a `$`-t `$$`-ként írja ki; ez csak megjelenítés (dokumentálva).
- Idegen `Host` a Caddyn 403 (`/api/*` és a web is), a `127.0.0.1` 200.
- Biztonsági fejlécek minden válaszon; az oldalakon a hash-es CSP, az api-n a szigorú CSP; nincs `Server` fejléc.
- `docker compose restart api` közben a hostról futó `bun run db:migrate`: mindkettő „up to date”, az api `api shutting down`-nal állt le (graceful).
- A `hash-password` rejtett promptja pty-ben kézzel is kipróbálva: a javítás előtt hibás volt, utána jó.

## Nyitott kérdések / kockázatok
1. **Interaktív böngészős E2E nem volt teljes.** WSL NAT módban a Windows Chrome DevTools-portja nem érhető el, így a kattintásos login, a health-kártya és a runner-leállás DOM-szinten nem automatizálható. Ellenőrizve: a `/login` renderel CSP alatt, és az API-szintű folyamat működik. Ajánlott az embernek egyszer kézzel végigkattintani (`docs/dev-setup.md` 6. pont).
2. **`ALLOWED_HOSTS`-ból nem hagyható ki a `127.0.0.1`**, mert az api healthcheckje ezt kéri; ez kommentben és a dokumentációban szerepel. Alternatíva: a literál loopback IP mindig engedélyezett, mert DNS rebindinggel nem állítható elő. Döntést igényel.
3. **A `hash-password` hibajavítása a T5 kódját érinti.** Azért javítottam itt, mert a T9 dokumentációja ezt a promptot ajánlja, és a „kézi TTY-prompt ellenőrzés” T9-es pont volt. Kicsi, teszttel lefedett változás.
4. **A UI-ban a „runner nem fut” megjelenése** legrosszabb esetben kb. 25 s (15 s stale + 10 s poll). A terv „kb. 15 s”-ot ír; ez a meglévő ADR 0005 és T8 paraméterek következménye, nem a T9-é.
5. **Az `oven/bun:1.4.5-slim` és a `caddy:2.11-alpine` tag szerint van rögzítve, digest nélkül.** Digest-pinning és frissítési folyamat később (CI-feladattal) jöhet.
6. **Az api image tartalmazza az összes workspace `package.json`-ját és a `bun.lock`-ot** (a frozen lockfile miatt). Kód nincs benne, csak manifest.
7. **A Caddy globális rate limit vagy `request_body` limit nincs beállítva;** a Bun és az app limitje véd. A kliensenkénti rate limit (T5 security 2.) továbbra is M1.
8. **Eldobható Chrome-profil** maradt a Windows oldalon: `C:\Windows\Temp\as-t9-chrome`. Az én próbám hozta létre; a worktree-n kívül van, ezért nem töröltem.
9. **A T3 közben a `main`-re került.** A branch még a régi T3-tipre (`8f496bb`) épül; a rebase az integratoré.

## Következő lépésnek
- **Reviewer + security-reviewer** (infra és expozíció, a security-review kötelező):
  - `apps/api/src/middleware/host.ts` és `env.ts` (`ALLOWED_HOSTS`, PHC-regex);
  - `Caddyfile` (host matcher, `header defer`/`?CSP`, `handle_path`);
  - `docker-compose.yml` (nincs publikált api/web port; env-lista; `read_only`/`cap_drop`);
  - `.dockerignore` allowlist;
  - `scripts/csp-header.ts`;
  - `packages/db/src/migrate.ts` (advisory lock);
  - `apps/runner/src/exec.ts`.
- **Tester:** a DB-s tesztekhez `bun run test:db` kell; az új DB-s teszt a `packages/db/test/pool-options.test.ts`. A pty-teszthez a `script` (util-linux) kell.
- **Integrator:** rebase az új `main`-re (a T3 már bent van), védett fájlok: az ember előre jóváhagyta. A `PROGRESS.md`-ben lezárhatók a T9-es blokkolók; nyitva maradnak a Nyitott kérdések 1., 2. és 5. pontjai.
- **Ember:** egy kézi, böngészős végigkattintás (1. pont), és döntés a 2. pontról.

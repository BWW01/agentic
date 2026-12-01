Átnézett commit: 5cfe11227662d7a95b96872dbd446a8bfc1ae022

# M0-T9 – Teljes compose stack – security review

Branch: `feat/compose-stack`. A review közben a branch a `c582bf0`-ra lépett, de ez csak a `docs/handoff/M0-T9-tester.md`-t adja hozzá (`git diff --stat 5cfe112 c582bf0`), kódváltozás nincs benne.

## Összefoglaló
- Kritikus, magas vagy közepes találat nincs. Négy alacsony és néhány info szintű pontot találtam.
- Expozíció: a hoston csak a `127.0.0.1:<caddy>` és a `127.0.0.1:<db>` figyel; a Windows oldalon is csak a `127.0.0.1` (Docker Desktop). Az api és a web hostra nincs publikálva, és a WSL-ből a konténer IP-k sem érhetők el.
- A Host allowlist a Caddyben és az api-ban is működik: idegen, trailing dotos, decimális vagy hex IP-s, `127.0.0.2`-es és `localhost.evil…` Host esetén 403; hiányzó vagy duplikált Host esetén 400 vagy 403. Az egyetlen hiba fail-closed: egy érvénytelen portú Host 500-at és error logot ad (L1).
- A biztonsági fejlécek és a CSP rendben vannak. A web CSP-jében nincs `unsafe-inline`, a hash egyezik a kiszolgált inline scripttel. Az api JSON szigorú CSP-t kap. Minden oldalon van `frame-ancestors 'none'`, XFO DENY, nosniff és `no-referrer`.
- Titkok: az image-ekben nincs `.env`. Az api csak a felsorolt 7 változót kapja. A konténerek non-root userrel, `read_only`, üres capability-halmazzal és `NoNewPrivs=1`-gyel futnak (élőben ellenőrizve).
- A T9-es kötelező biztonsági pontok le vannak zárva. A még nyitott, nem T9-diffbeli kötelezettségeket lent felsorolom.

## Mit csináltam
Kontextus: `CLAUDE.md`, `docs/plan/M0.md` (T9), `PROGRESS.md`, a T3/T4/T5a/T5/T6/T8 security handoffok, a developer handoff, és a teljes `git diff main...feat/compose-stack`.

Futtatások:
- `bun test`: 1403 pass, 25 skip, 0 fail.
- `bun run lint` és `bun run typecheck`: zöld.
- `packages/db/test/pool-options.test.ts` a saját compose Postgresen: 2 pass. Ez a `statement_timeout`-ot és az advisory lockra várakozást ellenőrzi.

Docker-próba:
- Projekt: `-p assec9`, eldobható env fájl a `/home/richrd/.claude/jobs/c407262a/tmp/t9sec`-ben (`chmod 600`), véletlen értékekkel.
- Mivel a tester stackje akkor a 8080-on és az 5432-n futott, egy repón kívüli override-dal a portokat `127.0.0.1:18080`-ra és `127.0.0.1:15432`-re tettem (`ports: !override`). A konfiguráció többi része változatlan.
- A végén `down -v --rmi local`, az env fájl és a jelszó `shred`-del törölve. A `dms-tenants-*` konténerekhez nem nyúltam.

### Ellenőrzőlista
1. **Titkok.**
   - Az `.env` nem kerül sem a contextbe, sem az image-be:
     - a `.dockerignore`-t szintetikus fájlokkal próbáltam: `.env`, `.env.local`, `apps/web/.env*`, `apps/api/src/.env`, `*.pem`, `*.key`, `credentials.json`, `.git`, `.claude/settings.local.json` mind kimarad;
     - az api image-ben `find`-dal nem volt `.env*`, `.npmrc`, `.git` vagy kulcs, csak a rendszer CA-ja;
     - a `docker history`-ban nincs titok, ARG vagy ENV.
   - Az api env-je (`docker inspect`): `ADMIN_PASSWORD_HASH`, `SESSION_SECRET`, `COOKIE_SECURE`, `ALLOWED_HOSTS`, `DATABASE_URL`, `API_HOST`, `API_PORT`, plusz az image saját PATH/NODE_ENV/BUN_* változói. Nincs `MASTER_KEY` és `POSTGRES_*`. A caddy csak az `ALLOWED_HOSTS`-ot kapja.
   - A hibás hash esetén csak a változó neve jelenik meg (`invalid environment: ADMIN_PASSWORD_HASH`). Ezt az `index.test.ts` értékkel és prefixszel is ellenőrzi.
   - A hash ellenőrzése: szigorú PHC-regex (`v=19`, m/t/p tartomány, ≥ 8 bájt só, ≥ 16 bájt hash), lineáris regex, backtracking-veszély nélkül.
   - A Compose `$`-kezelése: a `hash-password` kimenetét változatlanul az env fájlba írtam, és a stacken a valódi jelszóval sikerült a login (200 + `HttpOnly; SameSite=Strict`). A hash tehát sértetlenül érkezik meg.
   - A diffben nincs titok, csak hamis tesztértékek.
2. **Hitelesítési mód:** a T9 nem érinti. A gyökér `runner` script ugyanazt a `.env`-et tölti, mint a régi `--env-file=../../.env`; a gyerekfolyamat env-allowlistje továbbra is M3-teendő.
3. **Fájlrendszer:**
   - az api image fájljai root tulajdonúak, a `bun` user nem írhatja őket (`touch` → Permission denied);
   - mindhárom új konténer root FS-e read-only;
   - a web és a caddy csak a `/tmp` tmpfs-re ír.
4. **Parancsfuttatás:**
   - a healthcheck exec-formájú (`CMD`), shell nélkül;
   - a CMD `sh -c` csak konstans stringet futtat, az `exec` miatt a PID 1 a bun;
   - az advisory lock kulcsa paraméterezett SQL-ben megy;
   - `exec.ts`: a timeout most a stdout olvasását is lezárja, ezt teszt igazolja (az unoka processz-csoportos kilövése M3).
5. **Agent jogosultságok:** a T9 nem érinti.
6. **API / expozíció:**
   - `ss -ltn` (WSL) és `netstat` (Windows): csak a `127.0.0.1:18080` és a `127.0.0.1:15432`;
   - a konténer IP-k (api :3001, web :8080, db :5432) a WSL-ből zártak.
   - **Caddy Host-próbák** (nyers sockettel):

     | Host | Eredmény |
     |---|---|
     | `localhost`, `LOCALHOST`, `localhost:18080`, `127.0.0.1:80` | 200 (a port nem számít, a kis- és nagybetű sem) |
     | `localhost.`, `localhost.:18080` | 403 |
     | `[::1]` | 403 (nincs a compose-alapértelmezésben) |
     | `evil.example`, `localhost.evil.example`, `127.0.0.2`, `0x7f000001`, `2130706433`, `127.1` | 403 |
     | `localhost@evil` | 400 |
     | duplikált Host, üres Host, HTTP/1.1 Host nélkül | 400 |
     | HTTP/1.0 Host nélkül | 403 |
     | `CONNECT`, abszolút `http://api:3001/…` | 403 |
     | abszolút `http://evil.example/…` + `Host: localhost` | 403 |
     | abszolút `http://localhost/…` + `Host: evil` | 200, lásd I1 |
     | `X-Forwarded-Host: evil` | nincs hatása |

   - **Api Host-próbák** (a konténeren belül, közvetlenül a 3001-re): idegen Host, trailing dot, `api:3001`, konténer IP és duplikált Host esetén 403. `localhost:99999` és HTTP/1.0 Host nélkül esetén 500, lásd L1.
   - DNS rebinding és login:
     - 8 db `Host: evil.example` login 403-at kapott (a Caddy elutasítja);
     - 8 db cross-site POST (`Host: 127.0.0.1`, `Origin: evil`) is 403;
     - utána a valódi login 200, tehát a limiter nem fogyott.
   - Az api nem bízik az `X-Forwarded-*` fejlécekben (grep: nincs használat).
   - Útvonalak: `/API/health`, `/%61pi/health`, `/api/../api/health` → api (ártalmatlan); `/api` → web; `/.env` → SPA fallback (nincs ilyen fájl).
7. **Bemenetek:** az `ALLOWED_HOSTS` Zod-dal validált (csak szóközzel tagolt; port, vessző és wildcard elutasítva). Ha az api env-hibás, nem lesz healthy, így a caddy sem indul (`depends_on: service_healthy`): hibás érték nem jut el a Caddyfile-ba.
8. **Függőségek:**
   - új npm-csomag nincs;
   - `bun audit`: 13 örökölt advisory (nuxt 3.21.11, esbuild, minimatch). Az api runtime image 21 csomagjában (hono, zod, postgres, drizzle-orm, pino…) egyik sem szerepel; a végső web image statikus Caddy;
   - a Nuxt dev szerver loopbackre köt (`nuxt.config.ts`);
   - az új base image-ek ismertek és karbantartottak (`oven/bun`, hivatalos `caddy`, Caddy v2.11.9), de csak taggel vannak rögzítve (L2).

### Fejlécek
- **Web:** `default-src 'self'; script-src 'self' 'sha256-…'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`.
  - A hash egyezik a `/`, a `/login`, a `/200.html` és a fallback oldal egyetlen inline scriptjével.
  - Inline `<style>` vagy `style=` nincs.
- **Api JSON:** a `?` miatt `default-src 'none'; frame-ancestors 'none'; base-uri 'none'`.
- **Minden válaszon** (a 403 is): XFO DENY, nosniff, `Referrer-Policy: no-referrer`, `Server` nélkül. Kivétel: a Caddy saját 400/502 válaszai (I2).

### Konténerek (élőben)
| szolgáltatás | user | read_only | CapEff/CapBnd | NoNewPrivs | figyelő portok |
|---|---|---|---|---|---|
| api | `bun` (1000) | igen | 0/0 | 1 | :3001 (nem publikált) |
| web | 65534 | igen | 0/0 | 1 | :8080, admin off (2019 nem figyel) |
| caddy | 65534 | igen | 0/0 | 1 | :8080 → 127.0.0.1 |

### `/health` DoS
- Egészséges DB mellett 4000 kérés (300–400 párhuzamos): mind 200, a `pg_stat_activity`-ben végig csak 2 api-kapcsolat (health pool).
- `docker pause` alatt (befagyott szerver, amire a `statement_timeout` nem hat) 3000 kérés:
  - mind 503, 3 s-os single-flight csomagokban;
  - egyetlen `warn` log;
  - 40 MiB RSS;
  - `unpause` után azonnal helyreállt.
- A fő pool nem éheztethető.

### Migrációs lock
A DB-s teszt zöld. Ugyanazon a `max: 1` kapcsolaton lock, migráció és unlock fut, a zárás elengedi a lockot. Lásd még I6.

### `hash-password`
- Raw mode, echo nincs. A Ctrl-C a kilépés előtt visszaállítja a terminált.
- A hiba csak fix üzenetet ír ki.
- `--no-env-file`.
- A dokumentált pipe-minta (`read -rs PW && printf '%s' "$PW" | …; unset PW`) beépített parancsokkal dolgozik: a jelszó nem kerül sem argv-be, sem historyba.

### A T9-es kötelezettségek állapota
| forrás | pont | állapot |
|---|---|---|
| T5-sec 1. / T8-sec L4 | Host allowlist api + Caddy, teszt | kész (api: unit + nyers socket; Caddy: kézzel, fent) |
| T8-sec L3, T4-sec 10. | CSP, `frame-ancestors`, nosniff, Referrer-Policy | kész |
| T5-sec 3. | hash-ellenőrzés indításkor | kész |
| T5-sec 5., 7., 8. | session-visszavonás dok., `SESSION_SECRET` parancs, prompt ajánlása, TTY | kész |
| T5-sec / T9 | Compose `$` | kész (fent ellenőrizve) |
| T4-sec 1., 6. | `API_HOST=0.0.0.0` publikálás nélkül; `/health` pool, `statement_timeout`, single-flight, log | kész |
| T5a | `maxRequestBodySize` | kész (2 MiB) |
| T6-sec 3., 4. | exec timeout; SIGTERM a runnernek | kész |
| T3-sec | advisory lock; `POSTGRES_PASSWORD` szinkron (a compose rakja össze az URL-t); teszt-DB dokumentáció | kész |
| T3-sec | postgres digest | nyitott (L2) |
| T3-sec L4 | nem-superuser app szerep | nyitott; a PROGRESS szerint „T9 vagy M1”, M1-be viendő |

## Nyitott kérdések / kockázatok

### Találatok

**L1 – alacsony – érvénytelen portú Host-ra 500 és stackes error log (log-elárasztás)**
- Hely: `apps/api/src/middleware/host.ts:55`, a `new URL(c.req.url)`.
- Mi történik: `Host: localhost:99999` esetén a Caddy továbbengedi a kérést (a host matcher levágja a portot), a Bun ebből `http://localhost:99999/…` URL-t épít, és a `new URL` `TypeError: Invalid URL`-t dob. Ugyanez történik HTTP/1.0 kérésnél Host nélkül, ha az api-t közvetlenül érik el. Az eredmény 500 és egy error szintű logsor stackkel. Fail-closed, titok nem szivárog.
- Kihasználás: egy helyi folyamat (vagy VPN-es kliens) 5 s alatt 26 740 kérést küldött, ami 20,5 MB api-logot írt.
  - Docker Desktopon a `local` log driver rotál, de így másodpercek alatt kiszorítja a valódi logokat (pl. a hibás loginok nyomát).
  - Natív Linuxon az alapértelmezett, rotáció nélküli `json-file` driverrel a lemez megtelhet.
  - Böngészőből (DNS rebindinggel sem) nem küldhető ilyen Host.
- Javítás:
  - ellenőrizd csak a `Host` fejlécet (a Bun az URL-t is abból építi, lásd I1), vagy tedd a `new URL`-t `try`/`catch`-be, és hibánál 403 (log nélkül);
  - hiányzó Host esetén 400 vagy 403;
  - nyers socketes teszt a `localhost:99999`-re és a Host nélküli HTTP/1.0-ra;
  - opcionálisan `logging` (`max-size`/`max-file`) a compose-ban.
- Kis javítás, javaslom még a merge előtt; nem blokkoló.

**L2 – alacsony – base image-ek tag szerint, digest nélkül**
- Hely: `docker/api.Dockerfile:1,4`, `docker/web.Dockerfile:1,4,24`, `docker-compose.yml:7,82`.
- Kihasználás: egy újrapublikált vagy kompromittált tag (vagy a `docker/dockerfile:1` frontend) egy rebuildnél észrevétlenül más kódot hoz be. A build nem reprodukálható.
- Javítás: `@sha256:` rögzítés és frissítési folyamat (Renovate/Dependabot vagy CI). A helyileg használt digestek:
  - `oven/bun:1.4.5-slim@sha256:b780593f3e10918cbdaec3d5a08d52224b9198069a65eb47812085c2ec007643`
  - `caddy:2.11-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0`
  - `postgres:16-alpine@sha256:57c72fd2a128e416c7fcc499958864df5301e940bca0a56f58fddf30ffc07777` (a helyi példány 2026-07-es, érdemes frissíteni)
- A developer 5. nyitott pontja; CI-feladatba halasztható.

**L3 – alacsony – lapos compose-hálózat: a web és a caddy eléri a db-t**
- Hely: `docker-compose.yml` (nincs `networks`).
- Kihasználás: a `web`/`caddy` konténerből `nc -z db 5432` sikeres. Ha a Caddy kompromittálódik, közvetlenül eléri a Postgrest, ahol az app superuserként fut (T3-sec L4). Jelszó kell hozzá, tehát ez csak defense in depth.
- Javítás: két hálózat. Az `edge` (caddy, web, api) és a `backend` (api, db). A db hostra publikált portja maradhat.

**L4 – alacsony – a `.dockerignore` allowlist túl tág (`!apps/web`, `!packages/*/src`)**
- Hely: `.dockerignore:9,11`.
- Kihasználás: szintetikus fájlokkal próbáltam. Egy nem követett `apps/web/.npmrc` (registry token), `.envrc`, `*.p12`, `secrets.json`, `packages/db/src/id_rsa` és az `apps/web/dist` symlink (abszolút hostútvonal) bekerül a build contextbe.
  - A `packages/*/src` alatti fájl a végső api image-be is.
  - Az `apps/web` alatti fájl csak a build stage-be (helyi build cache); a végső web image-be nem.
- Javítás: további kizárások (`**/.npmrc`, `**/.envrc`, `**/id_*`, `**/*.p12`, `**/*.pfx`, `**/secrets*`, `apps/web/dist`), vagy az `apps/web` szűkítése a szükséges alkönyvtárakra.

### Info
- **I1 – abszolút formájú kérés.**
  - A Bun a request-target authority-ját figyelmen kívül hagyja: `GET http://evil.example/health` + `Host: localhost` közvetlenül az api-n 200. Így a `host.ts` második (URL-)ellenőrzése a gyakorlatban hatástalan, és a `host.test.ts` „absolute-form” tesztje szintetikus `Request`-tel zöld.
  - A Caddy az RFC szerint az authority-t használja Hostként: `GET http://localhost/…` + `Host: evil` → 200.
  - Egyik sem kihasználható: böngésző nem küld abszolút formát, rebinding sem.
  - Teendő: a komment és a teszt pontosítása az L1 javításával együtt.
- **I2 – a Caddy saját hibaválaszai.** A 400 és az 502 (az api leállítva) üres törzsű, biztonsági fejlécek nélkül, `Server: Caddy` fejléccel. Elhanyagolható.
- **I3 – titkok a `docker inspect`-ben.** A `SESSION_SECRET`, a `DATABASE_URL` jelszava és az admin hash látszik a `docker inspect`/`docker compose config` kimenetében. Ez env-alapú átadásnál elkerülhetetlen, és a Docker-hozzáférés amúgy is root-egyenértékű. Később lehet file-alapú compose `secrets`. A processz-argumentumokban nincs titok.
- **I4 – `ALLOWED_HOSTS` és a `127.0.0.1` (a developer 2. kérdése).** Biztonságos.
  - IP-literált DNS rebinding nem tud előállítani: a rebindelt oldal Host-ja mindig a támadó neve.
  - A `127.0.0.1`-re menő cross-site kérés közönséges CSRF-eset, ezt az Origin-ellenőrzés kezeli (próbával: 403, a limiter nem fogy).
  - A „loopback literál mindig engedett” alternatíva az api-ban szintén biztonságos.
  - Egyszerűbb, csatolás nélküli megoldás: a healthcheck küldjön `Host: localhost` fejlécet (`fetch('http://127.0.0.1:3001/health', { headers: { host: 'localhost' } })`; a Bun fetch engedi a Host felülírását, próbával igazolva). Döntés az emberé vagy az orchestratoré; nem blokkoló.
- **I5 – web image `USER` nélkül.** A web image-ben nincs `USER`, a 65534-et csak a compose állítja be; a compose-on kívül futtatva root lenne. Opcionális: `USER 65534` a `web.Dockerfile`-ban (a Caddy XDG-könyvtáraival).
- **I6 – migrációs lock.** A `pg_advisory_lock` határidő nélkül vár. Egy lógó host-oldali `db:migrate` miatt az api nem indul (unhealthy, a caddy sem). Opcionális: „waiting for migration lock” log vagy `lock_timeout`.
- **I7 – opcionális keményítések.**
  - Fejlécek: `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `Permissions-Policy`.
  - Caddy szerver-timeoutok (slowloris csak loopbackről).
  - A `db` szolgáltatáson nincs `cap_drop`/`no-new-privileges` (T3-örökség).

### Nem a T9-diffhez tartozó, nyitott kötelezettségek (nem blokkolnak)
- `no-floating-promises` lint („T9 előtt, kis lint feladat”, T5-sec): még nincs bent (`eslint.config.js`). A `restart: unless-stopped` mellett egy lebegő promise ma egy restart-ciklus.
- T3-sec L4: nem-superuser app szerep → M1, ADR-rel.
- T3-sec L5: a `.env.example` még `CHANGE_ME`-t tartalmaz. A `dev-setup.md` generálást ír elő, de nem mondja ki, hogy a `CHANGE_ME` nem maradhat.
- T3 reviewer: a `dev-setup.md` nem írja, hogy kitöltött `.env` mellett a sima `bun test` is futtatja a DB-teszteket.
- T5-sec 4.: a cookie port-szeparációja (M2 előtt) nincs dokumentálva.
- T4-sec 4.: a `/health` részleteit hitelesítés nélkül adja ki; döntésre vár.
- A böngészős (DOM) végigkattintás az emberre vár (developer 1.). A CSP-t a hash-egyezés és a developer headless renderelése alapján rendben találtam.

## Következő lépésnek
- **Developer (opcionális, a merge előtt javasolt):**
  - L1: a `new URL` kivétele vagy `try`/`catch`, plus nyers socketes teszt;
  - L4: a `.dockerignore` kiegészítése;
  - I1: a komment és a teszt pontosítása.
- **Integrator:**
  - merge-elhető, ha a reviewer is APPROVE (védett fájlok: `docker-compose.yml`, `Caddyfile`, `.env.example`; az ember előre jóváhagyta);
  - a `PROGRESS.md`-be: L2 (digest-pinning, CI), L3 (hálózatszétválasztás), I4 döntés, I5–I7, valamint a fenti „nyitott kötelezettségek” lista.
- **Ember:** az `ALLOWED_HOSTS`/`127.0.0.1` döntés (I4), és a kézi böngészős végigkattintás.

VERDICT: APPROVE

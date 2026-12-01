Átnézett commit: 5cfe11227662d7a95b96872dbd446a8bfc1ae022

# M0-T9 – Teljes compose stack – reviewer

Branch: `feat/compose-stack` (worktree: `/home/richrd/projects/agent-studio-wt/compose-stack`), a `main` (`6020663`) tetején, 3 commit: `e9b5c05`, `0ee4c83`, `5cfe112`.

## Összefoglaló
- A T9 elfogadási feltételei és a `PROGRESS.md` T9-es kötelező pontjai teljesülnek. Az M0 SPEC 12. feltételét a developer Dockerrel végigvitte, én a futó stacken szúrópróbával ellenőriztem.
- A T5/T6 kód módosítása indokolt: minden pontot a `PROGRESS.md` kifejezetten a T9-re halasztott. A `hash-password` javítása a T9-es kézi TTY-ellenőrzés közben talált hiba, kicsi és regressziós teszttel fedett.
- Blokkoló probléma nincs. A diff `bun.lock` és `docs/` nélkül 1106 sor (1059 +, 47 −), a limit alatt.

## Mit csináltam
- Átnéztem a teljes diffet (`git diff main...feat/compose-stack`), a T9 tervét és „Nem cél” részét (`docs/plan/M0.md`), a SPEC 12. M0-feltételét, a `PROGRESS.md` T9-es pontjait, valamint az ADR 0002, 0005, 0007, 0008, 0009 és 0010 vonatkozó részeit.
- Lefuttattam:
  - `bun install`: nincs változás;
  - `bun test` DB nélkül: 1403 pass, 25 skip, 1 todo, 0 fail;
  - `bun run lint`: zöld;
  - `bun run typecheck`: zöld, a gyökér `tsconfig.json` a `scripts/**`-t is lefedi.
- Docker-szúrópróba. Saját stacket nem indítottam, mert a security-reviewer `assec9` stackje már futott a `127.0.0.1:18080`-on. Azon csak olvasó GET-eket futtattam, a `dms-tenants-*` konténerekhez nem nyúltam.
  - A `/login` 200-at ad, a hash-es CSP-vel (`script-src 'self' 'sha256-…'`, `'unsafe-inline'` nélkül), `nosniff`, `Referrer-Policy: no-referrer` és `X-Frame-Options: DENY` fejléccel, `Server` fejléc nélkül.
  - Az `/api/health` 200-at ad, a szigorú `default-src 'none'` CSP-vel. A válasz `degraded`, mert azon a stacken nincs runner; ez a várt viselkedés.
  - Idegen `Host` fejlécre a `/api/health` és a `/` is 403.
  - Egy SPA-útvonal a `200.html` fallbackkel 200-at ad.
  - A `caddy:2.11-alpine` image `/usr/bin/caddy` binárisán a fájl-capability `cap_net_bind_service=p`, effektív bit nélkül. Ezért a `cap_drop: [ALL]` + `no-new-privileges` + nem root felhasználó mellett is elindul, és a futó stack ezt igazolja.
- Ellenőriztem a `.dockerignore`-t. Az allowlist plusz az újra kizárt `**/.env*` és `**/test` minta rendben van. A `packages/db/src` másolása a web image-ben szükséges, mert a `@agent-studio/shared` importálja a `@agent-studio/db/constants`-ot.

### Helyesség (részletek)
- **Host allowlist** (`apps/api/src/middleware/host.ts`):
  - minden más middleware előtt fut, ezért a rebindelt login nem fogyaszt a rate limitből (teszt);
  - a `Host` fejlécet és az URL hostját is ellenőrzi, így az absolute-form kérést is elutasítja;
  - a hibás konfigurációs bejegyzésre azonnal hibát dob;
  - a Caddy is ugyanazt az `ALLOWED_HOSTS` értéket kapja. Mellékhatásként egy Caddyfile-ba illesztett, hibás érték eleve nem jut el a Caddyhez: az api szigorúan validál, és hibás értékkel nem lesz healthy, a caddy pedig `service_healthy`-re vár.
- **PHC-ellenőrzés** (`apps/api/src/env.ts`):
  - a regex és a paraméterhatárok (t ≥ 1, 1 ≤ p ≤ 255, m ≥ 8p) helyesek;
  - a `Bun.password.hash` alapértelmezett kimenetét elfogadja (teszt);
  - a csonka és a `$`-kifejtett hash-t elutasítja (teszt);
  - a hibaüzenetben nincs érték (teszt, valódi folyamattal).
- **`/health`:**
  - a single-flight helyes: a `check()` nem dob, és a `finally` mindig nullázza az `inFlight`-ot;
  - a külön pool `statement_timeout`-ja (2 s) kisebb a 3 s-os keretnél;
  - a DB-s teszt a `57014`-et ténylegesen ellenőrzi.
- **Migrációs lock:** a `max: 1` pool miatt a lock, a migráció és az unlock ugyanazon a kapcsolaton fut, hiba esetén a `close` elengedi a lockot. A DB-s teszt a blokkolást igazolja.
- **`exec.ts`:** a `deadline` race a `proc.exited` és a stdout olvasása köré is kerül, a `stdout.catch` elnyeli a később érkező hibát. Az unokafolyamatos teszt valódi.
- **`runner` script:** a SIGTERM továbbítását valódi `bun run runner` folyamattal tesztelik. A PATH-ban csak a `bun` van, valódi `claude` nincs.
- **Compose:**
  - csak a caddy (`127.0.0.1:8080`) és a db (`127.0.0.1:5432`, ADR 0002) publikált;
  - az api env-je explicit lista: a `MASTER_KEY` és a `POSTGRES_*` nem jut be;
  - a `DATABASE_URL` a compose-ban áll össze, ez a T3-as „POSTGRES_PASSWORD szinkron” pontot az api-ra megoldja;
  - a healthcheck timeoutja 5 s, nagyobb a 3 s-nál;
  - a `CMD`-ben az `exec` miatt a SIGTERM a Bunhoz jut.
- **Image-ek:** `oven/bun` alap, frozen lockfile, `--production --filter 'api...'`, `USER bun`, a fájlok root tulajdonban. A web multi-stage, a CSP a build idején számolódik.

## Blokkoló problémák
Nincs.

## Nem blokkoló javaslatok
1. **A developer handoffja elavult** (`docs/handoff/M0-T9-developer.md:3-4`, `:146`). Ott még a régi commitok (`6f9ff3f`, `34f164a`) és a régi alap (`8f496bb`) szerepelnek, és az áll, hogy „a rebase az integratoré”. A branch valójában már a `main` (`6020663`) tetején van, a commitok `e9b5c05` és `0ee4c83`. Az integrator ezt vegye figyelembe; javítani nem kötelező.
2. **A T3-ból a T9-re halasztott pontok egy része nincs kezelve, és a handoff sem említi őket.** Ezek a `PROGRESS.md` „M0-T3 halasztott pontok / T9” listájáról valók, amely a T3 merge-ével, a T9 fejlesztése közben került a `main`-re.
   - `docs/dev-setup.md` 7.: jegyzet, hogy kitöltött `TEST_DATABASE_URL` mellett a sima `bun test` is futtatja a DB-s teszteket (és truncate-el a teszt-DB-n).
   - Nem superuser alkalmazás-szerep („T9 vagy M1”).
   - A `postgres:16-alpine` digest-rögzítése.

   Javaslat: a dokumentációs jegyzetet a tester vagy egy követő feladat pótolja; a másik kettőt az integrator vigye át a `PROGRESS.md`-be M1-es, illetve digest-pinning pontként.
3. **Üres `ALLOWED_HOSTS`:** a compose (`docker-compose.yml:49`, `:93`) a `:-` miatt üres értékre is az alapértelmezést adja. A hoston futó api (`bun run dev`) viszont az üres stringet hibás env-ként utasítja el (`apps/api/src/env.ts:62` csak az `undefined`-ot kezeli). Kis inkonzisztencia: vagy kezelje az api is alapértelmezésként az üres értéket, vagy a dokumentáció mondja ki, hogy az üres érték hiba.
4. **`hash-password` élesetek** (`scripts/hash-password.ts:45`, `:50-53`):
   - ha egy chunkban az Enter után még karakter van (pl. beillesztett `jelszo\rjelszo\r`), a maradék elvész, és a második prompt újra vár;
   - ha az első prompt után a stdin `end`-et kap, a második prompt `once('end')` listenerje már nem sül el, és a folyamat vár, ahelyett hogy kilépne.

   TTY-n mindkettő ritka, ezért nem blokkoló.
5. **A pty-teszt fix időzítésekkel dolgozik** (`scripts/hash-password.test.ts:98`, `:102`, 2×1 s + 1,5 s). Lassú gépen flaky lehet, és kb. 3,5 s-mal nyújtja a suite-ot. Ha flakyvé válik, a promptszöveg megjelenésére várás (a stdout figyelése) robusztusabb.
6. **Apróságok:**
   - a Caddy válaszaiban marad a `Via: 1.1 Caddy` fejléc;
   - a prefix nélküli `/api` (perjel nélkül) a web SPA-fallbackjére megy, 200-zal.

   Egyik sem hiba.

## Ami jó
- Az api-oldali keményítések mindegyikéhez valódi regressziós teszt tartozik, és ezek a régi kóddal elbuknának:
  - nyers socket a `Host` és a Bun body limit ellenőrzéséhez;
  - valódi unokafolyamat az `exec`-hez;
  - valódi `bun run runner` a SIGTERM-hez;
  - pty a prompthoz;
  - DB-s `57014` és advisory-lock teszt.
- A compose-szolgáltatások mind `read_only`, `cap_drop: [ALL]` és `no-new-privileges` beállítással futnak; a web és a caddy nem root felhasználóval. Az api explicit env-listát kap az `env_file` helyett.
- A CSP hash-alapú, `'unsafe-inline'` nélkül. Az üres build hibát ad, így nem kerül ki policy nélküli image.
- A dokumentáció (`docs/dev-setup.md`, `Caddyfile` fejléc, `.env.example`) pontos, és a jelszócsere és a session-visszavonás lépéseit is leírja.

## Nyitott kérdések / kockázatok (döntés a developer kérdéseiről)
1. **`ALLOWED_HOSTS` és `127.0.0.1` (dev 2.):** az M0-ra a jelenlegi, explicit lista marad. Ez fail-closed, egyetlen forrás az api-nak és a Caddynek, és a kényszer három helyen dokumentált (`docker-compose.yml:48`, `.env.example`, `docs/dev-setup.md:22`).
   - Az alternatíva biztonságilag helyes: a DNS rebinding csak a támadó által birtokolt névből tud `Host` fejlécet előállítani, a literál loopback címekből (`127.0.0.1`, `::1`) nem.
   - Követő feladatnak javaslom, hogy az api a literál loopback IP-ket mindig engedje, a Caddy listája pedig maradjon változatlan. Ezzel megszűnik a csapda, hogy egy csak VPN-es listánál (`ALLOWED_HOSTS="agentstudio.vpn"`) az api unhealthy lesz, és a caddy el sem indul.
2. **`hash-password` (T5 kód, dev 3.):** a változás indokolt és scope-on belüli. A T9 kötelező „kézi TTY-prompt ellenőrzése” hozta elő a hibát, a dokumentáció ezt a promptot ajánlja, a javítás kicsi és pty-teszttel fedett. A javítás nélkül az ajánlott út nem működne.
3. **Runner-leállás észlelése, legrosszabb esetben kb. 25 s (dev 4.):** az M0-ra elfogadható.
   - A „kb. 15 s” az ADR 0005 stale-küszöbére vonatkozik. Ezt a `/health` teljesíti: mérve 12 s, elméletben 10–15 s a leállás után.
   - A UI ehhez legfeljebb a T8 10 s-os pollját adja hozzá, és mindkét paraméter jóváhagyott (ADR 0005, T8).
   - Az integrator ezt ismert eltérésként rögzítse a `PROGRESS.md`-ben. Ha szűkebb kell, a „health kérés timeout” kis követő feladatban az 5 s-os UI-poll olcsó javítás.
4. **Tag- és nem digest-rögzítés (dev 5.):** az M0-ra elfogadható, mert localhost-only dev stackről van szó, és a CI „Nem cél”. A `postgres:16-alpine`-nal együtt (T3 security L5) egy pontként kerüljön a `PROGRESS.md`-be, a digest-pinninggel és a frissítési folyamattal.
5. **A böngészős, kattintásos E2E (dev 1.) továbbra is emberi kézi lépés.** A `/login` CSP alatti renderelése és az API-szintű folyamat ellenőrzött.

## Következő lépésnek
- **Security-reviewer:** a saját verdiktje szükséges (infra, expozíció).
- **Integrator:**
  - a merge-kapu és a védett fájlok (`docker-compose.yml`, `Caddyfile`, `.env.example`) kezelése a 15. emberi döntés szerint;
  - a `PROGRESS.md`-ben a T9-es pontok lezárása;
  - új nyitott pontok felvétele: a fenti 1. (loopback-engedés) és 3–4. pont, valamint a nem blokkoló javaslatok 2. pontja (`bun test` jegyzet, nem superuser szerep, digest).
- **Ember:** egy kézi, böngészős végigkattintás (`docs/dev-setup.md` 6. pont).

VERDICT: APPROVE

# pre-m1-hardening – developer

Branch: `feat/pre-m1-hardening` (worktree: `/home/richrd/projects/agent-studio-wt/pre-m1-hardening`, a `main` `a71f59e`-ből).

## Összefoglaló
Mind a 11 pont elkészült. Védett fájlhoz nem nyúltam (`.env*`, `docker-compose.yml`, `Caddyfile`, migrációk), a `PROGRESS.md`-t sem szerkesztettem. Új függőség nincs, a `bun.lock` nem változott.
- `bun test`: 1460 pass, 25 skip, 1 todo, 0 fail. A skipek a DB-s integrációs tesztek, mert a worktree-ben nincs `TEST_DATABASE_URL`.
- `bun run lint`: zöld.
- `bun run typecheck`: zöld (a `nuxi typecheck` is).
- `apps/web` `generate`: sikeres.
- A diff mérete a `bun.lock` és a `docs/` nélkül: 28 fájl, +925/−194, összesen 1119 sor (< 1500).

## Mit csináltam
Commitok (a `main` után, időrendben): `700ea7a`, `03c3f89`, `801c2bc`, `40c80a2`, `3f209be`, `1c05079`, `a2dce53`, `b5008b7`, `e94db6e`, plusz ez a handoff.

1. **Host middleware** (`apps/api/src/middleware/host.ts`). A `new URL` `try`/`catch`-be került. Ha az URL nem értelmezhető, a válasz 403 `FORBIDDEN`, log nélkül. Két eset produkál ilyet: a Bun a `Host: localhost:99999`-ből `http://localhost:99999/…` URL-t épít, a Host nélküli HTTP/1.0 kérésből pedig csak `/health`-et (próbával ellenőriztem).
   - Tesztek (`apps/api/test/host.test.ts`):
     - nyers socket egy valódi `Bun.serve` ellen: érvénytelen port, HTTP/1.0 Host nélkül, és abszolút formájú target rossz porttal. Mindháromra 403, és nincs logrekord;
     - egy pozitív eset;
     - egy szintetikus eset nem értelmezhető `req.url`-lel.
   - Ellenőriztem, hogy az új tesztek a régi kódon elbuknak.
   - A doc-komment most leírja, hogy a Bun a `Host`-ból építi az URL-t (T9 security I1).
2. **Loopback.** A `LOOPBACK_LITERALS` (`127.0.0.1`, `::1`) mindig bekerül az api allowlistjébe. A Caddy listája nem változott, a `DEFAULT_ALLOWED_HOSTS` sem.
   - Tesztek: VPN-only listánál a `127.0.0.1[:port]` és a `[::1][:port]` 200-at kap. A `127.0.0.2`, `127.1`, `0x7f000001`, `2130706433`, `[::ffff:127.0.0.1]` és `[0::1]` továbbra is 403.
   - Az `apps/api/test/index.test.ts` valódi szerveres tesztje eddig a `127.0.0.1`-et használta idegen hostként. Ez a szándékos viselkedésváltozás miatt már nem működik, ezért most a `localhost` a 403-as eset, és külön assert ellenőrzi, hogy a `127.0.0.1` átjut. Ez nem gyengítés: az új követelményt fedi.
   - A `docs/dev-setup.md`-ben a „127.0.0.1 maradjon benne” mondatot átírtam. Most az áll benne, hogy csak a Caddy miatt kell, ha a böngészőben `127.0.0.1:8080`-at használsz.
3. **`db:migrate` hibaüzenet.** Új függvény: `describeMigrationError` (`packages/db/src/migrate.ts`).
   - A cause-láncban (a Drizzle `Failed query` hibája alatt) megkeresi az első SQLSTATE- vagy socket-kód alakú `code`-ot (`/^(?:[0-9A-Z]{5}|[A-Z][A-Z0-9_]{1,39})$/`), és rögzített leírást ír mellé. Példa: `db:migrate failed: authentication failed: check the password in DATABASE_URL against POSTGRES_PASSWORD (28P01)`.
   - Ismert kódok: `28P01`, `28000`, `3D000`, `42501`, `53300`, `57P03`, `ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN`, `ETIMEDOUT`, `CONNECT_TIMEOUT`, `CONNECTION_CLOSED`, `CONNECTION_ENDED`. Más, de jól formált kódnál: `database error (XX000)`.
   - Soha nem kerül a kimenetbe az URL, a jelszó, a szerver üzenete vagy az SQL. Az érvénytelen URL-nél a saját, rögzített `INVALID_URL_MESSAGE` marad (exportáltam a `client.ts`-ből).
   - Tesztek:
     - egy hamis Postgres szerver (`Bun.listen`) a startup üzenetre `FATAL 28P01` ErrorResponse-t küld, és a script kimenetében benne van a `(28P01)`, de nincs benne a jelszó, a user és a port;
     - az `ECONNREFUSED` eset;
     - unit tesztek, amelyek szerint a titok-szerű kód nem jelenik meg.
4. **Teszt-DB guard** (`packages/db/src/testing.ts`).
   - A `FORBIDDEN_TEST_URL_PARAMS` (`database`, `db`, `user`, `options`) query paramétereket kis-nagybetűtől függetlenül elutasítja.
   - Elutasítja azt is, ha a `DATABASE_URL` adatbázisneve `_test` végű. Az üzenet: `DATABASE_URL must not name a database ending in "_test"`. Ez az azonos-DB ellenőrzés után fut, így a korábbi üzenetek nem változtak.
   - A `client.ts` kommentje javítva: a postgres.js a user/jelszó részt dekódolja, a path-t nem.
   - A meglévő „*_test DB más hoston engedett” tesztet át kellett írni, mert pont ezt tiltja az új szabály. Most nem-`_test` dev DB-vel ellenőrzi, hogy más host/port engedett, és egy új teszt rögzíti az elutasítást.
5. **UI health poll.**
   - Az időzítés: `HEALTH_REFRESH_MS = 5_000` és `HEALTH_TIMEOUT_MS = 4_000` (az utóbbi kisebb az intervallumnál, így egy lógó kérés a következő tick előtt „unavailable”-lel véget ér).
   - A `createPoller` minden futásnak saját `AbortController`-t ad. A signal a `timeoutMs` után és a `stop()`-ra abortál, és a `stop()` utáni újraindítás azonnal fut.
   - A `fetchHealth` megkapja a signalt.
   - A `createPoller` harmadik paramétere `{ timeoutMs, timers }` objektum lett. A `PollerTimers` interfészbe bekerült a `setTimeout`/`clearTimeout`.
   - Tesztek: timeout-abort, a timeout törlése, abort a `stop()`-ra, nincs timeout opció nélkül, a signal továbbadása, valamint a `useHealth` statikus bekötése.
   - A `dev-setup.md` 6. pontjában a 10 s helyett 5 s áll, a legrosszabb eset kb. 20 s.
6. **Login hiba akadálymentesen.**
   - Az `Input.vue` hibaüzenete `role="alert"`-et kap (a hint nem), és a komponens `defineExpose({ focus })`-t ad.
   - A login submit logikája tiszta helperbe került (`apps/web/utils/login-form.ts`, `createLoginSubmit`). Sikertelen próbálkozás után `nextTick`, majd fókusz a jelszómezőre. Üres jelszónál az üzenetet előbb törli, utána újra beszúrja, hogy ismétléskor is felolvasódjon.
   - Unit tesztek ellenőrzik a sorrendet: a render a mező engedélyezése után van, a fókusz utána. A Vue-bekötést statikus teszt fedi.
7. **„A szerver nem érhető el” a `/login`-on.**
   - Új tiszta függvény: `isServerUnreachable` (hálózati hiba, `SERVICE_UNAVAILABLE`, vagy 503).
   - Új állapot: `useServerUnreachable()` (`useState`). A `useAuth.refresh` állítja; a `login()` az elején törli, onnantól a mező hibaüzenete beszél.
   - A `/login` egy `role="alert"` sávban mutatja: `A szerver nem érhető el. Próbáld újra később.`
   - Az auth állapot továbbra is `anonymous` (deny by default). Tesztek: `test/auth.test.ts` és a statikus teszt.
8. **T8 `TODO(T5)` másolat.** A `utils/` guard tesztje (`test/pure-utils.test.ts`) minden importnak `./`-tal kell kezdődnie, a type-only importnál is, ezért a másolat maradt.
   - A `TODO(T5)` komment helyére magyarázat került.
   - Új teszt: `apps/web/test/auth-contract.test.ts`. Fordítási idejű assertekkel ellenőrzi, hogy:
     - a `LoginRequest` megegyezik a shared típussal;
     - a `MeResponse` az `AuthStatus`-hoz rendelhető;
     - az `AUTH_ERROR_CODES` értékei ⊂ `ApiErrorCode`.
   - Futásidőben is ellenőrzi, hogy a shared sémák és a kliens predikátumok összhangban vannak.
   - Próbával ellenőriztem, hogy eltérésnél a `tsc -p tsconfig.test.json` elbukik.
9. **`apiError(code: ApiErrorCode, …)`.** A `ClientError.code` is `ApiErrorCode` lett.
   - A shared tesztekben a listán kívüli kódokat (`CONFLICT`, `X`) listás kódokra cseréltem.
   - A „nem validál” teszt a `'bad code'`-ot `@ts-expect-error`-ral tartja meg, így a fordítási tiltást is dokumentálja.
10. **Lint** (`eslint.config.js`).
    - Típusos lintelés `parserOptions.project`-tel (csomagonként egy tsconfig, `tsconfigRootDir: import.meta.dirname`) a `scripts/`, `apps/{api,runner}`, `packages/{db,shared}` és `apps/web/{utils,test}` TS fájljaira, `@typescript-eslint/no-floating-promises: error`-ral. Az egyetlen sértést javítottam (`scripts/hash-password.test.ts`: `await child.stdin.write(...)`).
    - **Miért nem `projectService`:** a typescript-eslint dokumentáció ezt ajánlja, de az a legközelebbi `tsconfig.json`-t választaná. Az `apps/web/utils` és `apps/web/test` esetén ez az `apps/web/tsconfig.json`, amely a `nuxi prepare` előtt nem létező `.nuxt/tsconfig.json`-ból örököl. A `project` és a `projectService` a dokumentáció szerint nem kombinálható.
    - **Kihagyva:** a Nuxt-kontextusú web fájlok (`.vue`, `pages`, `components`, `composables`, `middleware`, `layouts`, `nuxt.config.ts`) típus nélkül lintelődnek, ugyanezért (`.nuxt` kell hozzájuk). Ezeket a `vue-tsc` ellenőrzi.
    - **Body-olvasás tiltása:** az `apps/api/src/routes/**` alatt egy `no-restricted-syntax` szabály tiltja a `c.req.json|text|arrayBuffer|blob|formData|parseBody` és a `c.req.raw` használatát.
    - **Teszt:** a `scripts/eslint-rules.test.ts` az ESLint API-val ellenőrzi, hogy mindkét szabály valóban jelez (kb. 7 s).
11. **`docs/dev-setup.md`.**
    - A sima `bun test` kitöltött `.env` mellett a teszt-DB-t migrálja és csonkolja. DB nélküli futtatás: `bun --no-env-file test`. A guard szabályai is le vannak írva.
    - A `POSTGRES_PASSWORD` csak a volume létrehozásakor érvényes. Javítás: `docker compose down -v`, vagy a konténerben `\password` (rejtett prompt, nem kerül a historyba).
    - A három érték szinkronban tartása.

## Nyitott kérdések / kockázatok
- **Védett fájlok, elavult kommentek (nem nyúltam hozzájuk):**
  - `docker-compose.yml:48`: „Must keep 127.0.0.1: the healthcheck below requests it.”
  - `.env.example:33-34`: „Keep `localhost 127.0.0.1` (the compose healthcheck uses 127.0.0.1)”.
  - Az api oldalon ez már nem kötelező: a healthcheck VPN-only listával is működik. A Caddy miatt viszont a `127.0.0.1` csak akkor kell, ha a böngészőből is azon érik el. A javítás embert igényel (védett fájl).
- A compose log rotáció (`logging: max-size/max-file`, T9 L1 opcionális része) a `docker-compose.yml`-t érintené, ezért kimaradt.
- A loopback literálok közül csak a pontos `127.0.0.1` és `::1` engedett, más loopback-írásmód (`127.1`, `[::ffff:127.0.0.1]`) nem. Ez szándékos (szűk, teszttel rögzítve).
- A `/login` „nem érhető el” sávjához nem tettem újrapróbálás gombot. Az oldal újratöltése vagy egy bejelentkezési kísérlet újra ellenőriz.
- A fókusz- és élőrégió-viselkedést DOM-ban senki nem látta (nincs happy-dom; ez M1-es pont). A logikát unit teszt, a bekötést statikus teszt fedi. Kézi képernyőolvasós próba javasolt a böngészős végigkattintás során.
- A DB-s integrációs tesztek (`test:db`) itt nem futottak, mert nincs DB. A guard-változás (`_test` végű `DATABASE_URL` tiltása) a szokásos `.env`-et (`agent_studio` / `agent_studio_test`) nem érinti.

## Következő lépésnek
- **Reviewer:** nézd meg külön:
  - `host.ts`: a `try`/`catch` és a loopback-szabály;
  - a `describeMigrationError` kód-regexét (mi jelenhet meg a kimenetben);
  - az `eslint.config.js` `project` listáját: lefed-e minden TS fájlt, ami típusos lintet kap;
  - a `createPoller` új szignatúráját.
- **Security-reviewer:** érintett. Host-ellenőrzés, a migrációs hibaszöveg (titok ne szivárogjon), a teszt-DB guard.
- **Integrator:**
  - a `PROGRESS.md` „Kis követő feladat, M1 előtt” listájának lezárása;
  - a fenti védett-fájl kommentek felvétele (ember);
  - az eltérés pontosítása: a runner-kiesés észlelése most legrosszabb esetben kb. 20 s.

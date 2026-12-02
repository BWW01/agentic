Átnézett commit: 8d95fa6a17a4d2f6fb8d2129c711252b4bbe9371

# pre-m1-hardening – reviewer

Branch: `feat/pre-m1-hardening` (worktree: `/home/richrd/projects/agent-studio-wt/pre-m1-hardening`).

## Összefoglaló
Mind a 11 „Kis követő feladat (M1 előtt)” pont el van végezve, és mindegyik a forrás-találatnak megfelelően. Blokkoló hibát nem találtam. A három átírt teszt (`index.test.ts`, `testing.test.ts`, shared `errors.test.ts`) nem gyengült, mindhárom a szándékos viselkedésváltozást követi, és szigorúbb lett. A T8 auth-másolat megtartása a fordítási idejű szerződésteszttel elfogadható. A `bun test`, a `bun run lint` és a `bun run typecheck` zöld. Néhány apró, nem blokkoló javaslatom van.

## Mit csináltam
- Elolvastam: `CLAUDE.md`, a `PROGRESS.md` „Kis követő feladat, M1 előtt” listáját, a developer handoffot, és a forrás-találatokat: `M0-T9-security.md` (L1, I1, I4), `M0-T9-reviewer.md` (2.), `M0-T3-security.md` (1. táblázat, L1/L3), `M0-T8-security.md` (L1), `M0-T8-reviewer.md` (1., 2., 4., 6.), `M0-T5-reviewer.md` (2., 5., 3. kérdés).
- Átnéztem a teljes `git diff main...feat/pre-m1-hardening` diffet (28 fájl). Védett fájl nincs benne. A `bun.lock` nem változott, új függőség nincs.
- Futtatások a worktree-ben:
  - `bun install`: nincs változás;
  - `bun test`: 1460 pass, 25 skip (DB-s integrációs tesztek, nincs `TEST_DATABASE_URL`), 1 todo, 0 fail;
  - `bun run lint`: zöld, kb. 13 s (a típusos lint elfogadható időt ad);
  - `bun run typecheck`: zöld (gyökér `tsc`, csomagonként, `nuxi typecheck` és a web `tsconfig.test.json`).
- Pontonként:
  1. **Host middleware** (`apps/api/src/middleware/host.ts:78`). Az `urlHostOf` `try`/`catch` → 403, nincs log. A nyers socketes tesztek valódi `Bun.serve` ellen futnak (érvénytelen port, HTTP/1.0 Host nélkül, abszolút forma rossz porttal), és a logrekordok hiányát is ellenőrzik. A doc-komment rögzíti, hogy a Bun a `Host`-ból építi az URL-t (T9-sec I1). Rendben.
  2. **Loopback literálok** (`host.ts:42`). A T9-sec I4 kifejezetten biztonságosnak minősítette ezt az alternatívát. Csak a pontos `127.0.0.1` és `::1` engedett, a többi írásmód teszttel 403. A `[0::1]` esete azért 403, mert a header-ág nyersen hasonlít, és a header ÉS az URL-ellenőrzés is kell. A Caddy listája nem bővült. SPEC-ütközést nem találtam (a SPEC nem rögzíti az `ALLOWED_HOSTS` szemantikáját), a `dev-setup.md` le van frissítve.
  3. **`describeMigrationError`** (`packages/db/src/migrate.ts`). Csak rögzített szöveg és regexszel (`SAFE_CODE`, `:68`) validált `code` kerül a kimenetbe. Szerverszöveg, SQL, URL nem. A hamis Postgres szerveres 28P01-teszt a jelszó, a user és a port hiányát is ellenőrzi. Rendben.
  4. **Teszt-DB guard** (`packages/db/src/testing.ts:27`, `:95`). Lezárja a T3-sec L1 (`?database=`) URL-rétegű rést. A postgres.js valóban startup paraméterként küldi az ismeretlen query kulcsokat, a `connection` felülírja a `user`/`database`-t, így a tiltólista helyes. A `_test` végű `DATABASE_URL` tiltása a host-string összehasonlítás (`localhost` vs `127.0.0.1`) gyengeségét kezeli. A szerveroldali `current_database()` ellenőrzés megmaradt.
  5. **Poller** (`apps/web/utils/poller.ts`). Futásonként saját `AbortController`, timeout és `stop()` abort. A `current === controller` őr miatt egy régi futás `finally`-ja nem nullázza az újraindítás utáni futást. Az `api-client` a signalt továbbadja a `fetch`-nek, az abort hálózati hibaként „unavailable” lesz. Ez lezárja a T8-sec L1-et és a T8-reviewer 4.-et.
  6. **Login akadálymentesség**. A `role="alert"` csak hibára kerül rá. A submit `error = null`-lal indul, így ugyanaz a hibaszöveg ismétléskor is újra beszúródik és felolvasódik. A fókusz a `nextTick` után kerül vissza, a sorrendet unit teszt rögzíti. A `createLoginSubmit` tiszta helper, csak `./auth`-ot importál (a `pure-utils` guard szerint). Ez a T8-reviewer 1.-et zárja.
  7. **„A szerver nem érhető el”** (`useAuth.ts:26-37`, `login.vue:32`). Az állapot továbbra is `anonymous` (deny by default), a `login()` elején törlődik. Ez a T8-reviewer 2.-t zárja, újrapróbálás gomb nélkül (lásd lent).
  8. **T8 másolat**: lásd a döntést lent.
  9. **`apiError(code: ApiErrorCode)`** és **`ClientError.code: ApiErrorCode`**. A T5-reviewer 2. első felét zárja.
  10. **ESLint**: lásd lent.
  11. **`dev-setup.md`**: a teszt-DB csonkolás, a `--no-env-file`, a volume-jelszó csapda és a loopback-szabály le van írva. A T9-reviewer 2. dokumentációs pontját és a T3 reviewer jegyzetét zárja.

### Gyengültek-e az átírt tesztek? Nem.
- `apps/api/test/index.test.ts`: a 403-as assert megmaradt, csak az idegen host lett `localhost` (VPN-only listán), mert a `127.0.0.1` az új követelmény szerint átmegy. Egy új assert ezt (503, vagyis átjutott a Host-kapun) rögzíti is. Szigorúbb lett.
- `packages/db/test/testing.test.ts`: a „`*_test` DB más hoston engedett” eset pont azt engedte, amit az új szabály tilt. Az átírt pozitív teszt nem-`_test` dev DB-vel ugyanazt a host/port-ágat fedi, és egy új `test.each` négy esettel (köztük `localhost` vs `127.0.0.1`) rögzíti az elutasítást. A „hibaüzenetben nincs titok” teszt két új esettel bővült.
- `packages/shared/test/errors.test.ts`: a listán kívüli kódok (`CONFLICT`, `X`) már nem fordulnak le, ezért cserélődtek listás kódokra. Az assertionök formája változatlan. A futásidejű „nem validál” ág `@ts-expect-error`-ral megmaradt, és a `packages/shared/tsconfig.json` a `test/`-et is ellenőrzi, így egy fölöslegessé váló direktíva is elbukna. Ez indokolt, kommentezett `@ts-expect-error`.
- `apps/web/test/health-fetch.test.ts`: csak a `createPoller` új szignatúrájára igazodott (`{ timers }`), minden régi assert megmaradt.

### Típusos ESLint
- A `project` lista (`eslint.config.js`) lefedi az összes TS fájlt, amely a `TYPED_FILES`-ba esik: `packages/db/tsconfig.json` include-olja a `drizzle.config.ts`-t, a web `tsconfig.test.json` a `utils`-t és a `test`-et, a gyökér `tsconfig.json` a `scripts`-et. Ellenőriztem: a `git ls-files '*.ts'` listából csak a Nuxt-kontextusú web fájlok maradnak ki (`composables/*`, `middleware/auth.global.ts`, `nuxt.config.ts`, `tailwind.config.ts`). Ezek a `.nuxt` generált tsconfig nélkül nem típusozhatók; a `vue-tsc` ellenőrzi őket.
- A `projectService` elutasításának indoka (a legközelebbi `tsconfig.json` a weben a `.nuxt`-ből örököl) helytálló, és a configban kommentezve van.
- A `scripts/eslint-rules.test.ts` valódi ESLint API-val bizonyítja, hogy mindkét szabály jelez, a negatív esettel együtt. Jó.

### Döntés: a T8 auth-másolat maradhat
Elfogadható. Indok:
- a `utils/` csak önmagát importálhatja (`test/pure-utils.test.ts`), és ez a szabály a `bun test`-hez Nuxt nélkül értelmes;
- a másolat 3 típus és egy konstansobjektum;
- az `auth-contract.test.ts` fordítási időben elbukik eltérésnél: `LoginRequest` pontos egyezés, `MeResponse` ⊂ `AuthStatus`, `AUTH_ERROR_CODES` ⊂ `ApiErrorCode`; és ez a `bun run typecheck` része (`apps/web` `typecheck` → `tsc -p tsconfig.test.json`).

A drift így nem marad észrevétlen, a T8-reviewer 6. pontjának célja (egy igazságforrás) a gyakorlatban teljesül. Alternatíva lehetne, hogy a guard engedje az `import type … from '@agent-studio/shared'`-et (törlődik futásidőben), de ez ízlés kérdése, nem kell hozzá változtatás.

## Blokkoló problémák
Nincs.

## Nem blokkoló javaslatok
1. **503 két jelentése** (`apps/web/utils/auth.ts:57`, `apps/web/utils/api-client.ts:79`). Ha az api SPEC-formájú JSON 503-at ad (saját kóddal), az `isServerUnreachable` igazat ad (a `/login` sáv megjelenik), a `loginErrorMessage` viszont „Váratlan hiba”-t ír, mert csak a `NETWORK_ERROR`/`SERVICE_UNAVAILABLE` kódot nézi. Javaslat: a `loginErrorMessage` is a `isServerUnreachable`-t használja, így a két üzenet egyezik.
2. **Body-olvasási szabály hatóköre** (`eslint.config.js:92`).
   - A selector a `c.req.raw` minden használatát tiltja a route-okban, a `c.req.raw.signal`-t is. Ez SSE-nél vagy hosszú kérésnél (M1/M2) szükséges lehet. Ha előjön, szűkítsd `raw.body|json|text|arrayBuffer|blob|formData`-ra.
   - A destrukturálás (`const { req } = c; req.json()`) megkerüli a szabályt. Konvencióként ez elfogadható, csak tudni kell róla.
3. **ADR 0009** (T5-reviewer 2.). Azt is kérte, hogy az ADR rögzítse a fordítási idejű kikényszerítést, és mit tesz a kliens ismeretlen kóddal. Az ADR nem frissült. Egy rövid „Módosítás” bekezdést az integrator vagy az architect beírhat a `docs/decisions/0009-error-codes.md`-be.
4. **Újrapróbálás a `/login` sávon**. A developer is jelzi, hogy nincs. Elfogadható, de a „Próbáld újra később” mellé egy „Újra” gomb (`refresh()`) olcsó lenne. M1-es UI-pont.
5. **Elavult kommentek védett fájlokban**: `docker-compose.yml:48` és `.env.example:33-34` még „127.0.0.1 kötelező (healthcheck)”-ot ír. Ember vagy következő, védett fájlt érintő feladat.

## Ami jó
- Minden pont a forrás-találat javasolt irányát követi, a scope tiszta.
- A tesztek a valódi hibautat fedik: nyers socket valódi `Bun.serve` ellen, hamis Postgres protokoll-válasz, valódi ESLint futás. A developer szerint a régi kódon elbukó tesztek.
- Titokkezelés: a migrációs kimenet csak rögzített szöveg és validált kód, a tesztek tagadó assertekkel rögzítik.
- A tiszta helperek (`login-form.ts`, `poller.ts`, `isServerUnreachable`) injektált függőségekkel tesztelhetők, a Vue-bekötést statikus teszt őrzi.

## Nyitott kérdések / kockázatok
- DOM-ban senki nem látta a fókusz- és élőrégió-viselkedést (nincs happy-dom). A kézi böngészős végigkattintásba kerüljön bele egy képernyőolvasós vagy legalább billentyűzetes próba (rossz jelszó → fókusz a mezőn, felolvasott hiba).
- A DB-s integrációs tesztek itt nem futottak (nincs `TEST_DATABASE_URL`). A guard-változás a szokásos `.env`-et (`agent_studio` / `agent_studio_test`) nem érinti, de merge után egy `bun run test:db` javasolt.
- A runner-kiesés észlelése: a `dev-setup.md` kb. 20 s-ot ír, a `PROGRESS.md` kb. 25 s-ot. A 15 s stale küszöb, az 5 s poll és a kérés ideje miatt a 20–25 s közötti érték reális. Az integrator egységesítse.

## Következő lépésnek
- **Security-reviewer (érintett, kötelező):** a host-ellenőrzés (`try`/`catch`, loopback literálok), a migrációs hibaszöveg (titok ne szivárogjon) és a teszt-DB guard.
- **Integrator:** a security APPROVE után merge. A `PROGRESS.md` „Kis követő feladat, M1 előtt” listája lezárható. A fenti 3. (ADR 0009) és 5. (védett fájl kommentek) pontot vegye fel nyitott tételként.

VERDICT: APPROVE

# M0-T8 – Login és rendszerállapot a UI-ban – security review

Átnézett commit: a41ebcb224db8d4ed929b6ffbe999eeeec317c70 (`feat/web-login-health`)

## Összefoglaló
Kritikus vagy magas súlyosságú találat nincs. A böngészőoldali auth flow rendben van:
- a jelszó csak egy `ref`-ben él, és minden próbálkozás után törlődik;
- a szerver szabad szöveges üzenetei nem jutnak a DOM-ba, `v-html` sehol nincs;
- az api-kliens rögzített same-origin `/api` prefixet és `credentials: 'same-origin'`-t használ, a hibaleképezés nem szivárogtat;
- a middleware alapértelmezetten tilt, és nincs return-to paraméter, így open redirect sincs;
- a `generate` kimenetében nincs titok, env-érték, pino vagy helyi útvonal.

Négy alacsony súlyosságú és két tájékoztató pont maradt. Egyik sem igényel javítást ezen a branchen.

## Mit csináltam
- Átolvastam a diffet (`git diff main...feat/web-login-health`), a developer és a tester handoffot, a `docs/plan/M0.md` T8 szakaszát és a `PROGRESS.md` T8 pontjait. A T5 api (`feat/api-auth`, `72f126b`) `auth/middleware.ts`-ét és `health/evaluate.ts`-ét csak olvastam.
- `bun install --frozen-lockfile`: nincs változás. `bun test`: 1246 teszt, 0 fail, 7 skip.
- `apps/web`: `bun run generate`, majd átvizsgáltam a `.output/public` tartalmát. Az `.output` gitignore-olt, a worktree tiszta maradt.
- `bun audit` a branchen és a `main`-en.

### Ellenőrzőlista
1. **Jelszó a kliensen: OK.**
   - `pages/login.vue:385`: csak a `password` ref tárolja, és a `finally` ág üríti, sikernél és hibánál egyaránt.
   - Nem kerül storage-ba, `useState`-be, URL-be, query-be vagy router state-be. A `navigateTo` fix `/` célra visz.
   - Nincs `console.*`. Ezt a `test/client-storage.test.ts` statikusan is ellenőrzi.
   - A `loginErrorMessage` csak rögzített magyar szövegeket ad. A `Retry-After` csak `\d{1,6}` alakban kerül a szövegbe.
   - A hálózati hiba az eredeti `TypeError`-t nem adja tovább (`utils/api-client.ts:581-588`), és erre van teszt.
   - A `<form>` `@submit.prevent`-tel fut. SPA módban a form csak a handlerrel együtt renderelődik, így GET-es fallback beküldés, és vele jelszó a URL-ben, nem fordulhat elő.
2. **`/health` megjelenítés és XSS: OK.**
   - `v-html`, `innerHTML`, `eval` és `new Function` nincs a web forrásban (components, composables, layouts, middleware, pages, utils).
   - A `HealthCard` csak `{{ }}` interpolációt használ.
   - A `splitCodeSpans` csak a rögzített `HEALTH_TEXTS`-re fut.
   - A `message` mezők sehol nem jelennek meg.
   - A választ a shared `healthResponseSchema` (`strictObject`, enumok) validálja, a 503-as törzset is. A badge- és hint-táblák csak validált enum-kulcsokkal indexelődnek.
   - Az `authMethod` csak a `^[A-Za-z0-9._-]{1,64}$` mintával jelenik meg, a `loginExpiresAt` csak offsetes ISO-ként, `Intl`-lel formázva. Az `ageSeconds` csak nemnegatív egészként látszik.
   - A szerver `error.message`-e csak az `ApiError`-ban marad, nem jelenik meg.
3. **Api-kliens: OK.**
   - A `baseUrl` alapértéke `/api`, és sehol nem kap konfigból vagy felhasználói bemenetből értéket.
   - A `path`-ok kódbeli konstansok.
   - `credentials: 'same-origin'`; a session HttpOnly `SameSite=Strict` cookie, ezt a tester élesben ellenőrizte.
   - Ismeretlen törzs nem kerül üzenetbe: a nem-SPEC hibák rögzített angol `message`-et kapnak.
   - A `/auth/login` 401 nem indít `onUnauthorized`-t.
4. **Auth middleware: OK (kozmetikai réteg, a szerver kényszerít).**
   - Alapértelmezett tiltás: csak `/login` és `/login/` szabad.
   - A `/auth/me` bármilyen hibája vagy váratlan törzse (`isMeResponse`) `anonymous` állapotot ad.
   - A `target !== to.path` megakadályozza a végtelen átirányítást.
   - Nincs `redirect`/`returnTo` paraméter: login után mindig `/`, logout után mindig `/login`. Open redirect nincs.
   - Kis- és nagybetű-variáns (`/LOGIN`): bejelentkezett felhasználónak a login oldal megjelenik. Ez kozmetikai, nem bypass.
5. **10 s-os poller: OK, egy alacsony megjegyzéssel (L1).**
   - Egyszerre egy kérés fut (`running` flag), így lassú válasznál a kérések nem halmozódnak.
   - `onBeforeUnmount` állítja le. Logout után a `/login` oldal `layout: false`, az oldal unmountol, a poller leáll.
   - Ha a `/health` 401-et adna, a `useApi` a `/login`-ra visz, ami szintén unmountot okoz.
6. **`./health` alútvonal-export és bundle: OK.**
   - A `@agent-studio/shared/health` csak `zod`-ot és a függőségmentes `@agent-studio/db/constants`-ot importálja.
   - A `.output/public`-ban nincs `pino`, `createLogger`, `redactString`, `drizzle`, `postgres://`, `process.env`, `DATABASE_URL`, `SESSION_SECRET`, `ADMIN_PASSWORD`, `MASTER_KEY`, `sk-ant` és `/home/` útvonal. A zod megvan (`BV8L93vK.js`), ez várt.
7. **`generate` kimenet és runtimeConfig: OK.**
   - `window.__NUXT__.config={public:{},app:{baseURL:"/",…}}`, privát runtimeConfig nincs.
   - A `nuxt.config.ts`-ben nincs `runtimeConfig`. A dev szerver `127.0.0.1`-re köt, a dev proxy célja fix.
8. **Függőségek: OK.**
   - Új külső függőség nincs. Csak a belső `@agent-studio/shared: workspace:*` került be, a `bun.lock` 1 sorral változott.
   - `bun audit`: 13 sebezhetőség (10 moderate, 3 low), ugyanannyi, mint a `main`-en, tehát nem ez a branch hozta be. A nuxt advisoryk túlnyomórészt SSR-t, island-eket, server route rule-okat vagy a dev szervert érintik. Az SSR ki van kapcsolva, a dev szerver csak loopbacken fut, és privát runtimeConfig nincs.
9. **Mezőkomponensek `$attrs`: OK.** A `v-bind="$attrs"` a kifejezett kötések előtt áll, így az `id`, a `v-model` és a `type` nem írható felül. Új injektálási felület nem keletkezett.

## Találatok

| # | Súlyosság | Hely | Forgatókönyv | Javaslat | Hol javítandó |
|---|---|---|---|---|---|
| L1 | alacsony | `apps/web/utils/api-client.ts:573` (nincs timeout), `apps/web/utils/poller.ts:981-988`, `composables/useHealth.ts:258` | Ha az api vagy a proxy válasz nélkül tartja a kapcsolatot, a `fetch` a böngésző saját időkorlátjáig (percekig) függ. Közben a poller minden ticket kihagy, és a kártya az utolsó jó állapotot mutatja (pl. "Bejelentkezve", "Fut"). A biztonsági szempontból is fontos állapotjelzés így félrevezető. A `stop()` a folyamatban lévő kérést sem szakítja meg. | `AbortSignal.timeout(~8000)` a health-kérésre (a `fetchHealth` már fogad `signal`-t), és egy `AbortController`, amelyet a `stop()` megszakít. | Halasztható: kis follow-up vagy a T9 (ott ellenőrzik élesben a "15 s-on belül" feltételt). |
| L2 | alacsony | `apps/web/middleware/auth.global.ts:338`, `composables/useAuthState.ts` | Az `authenticated` állapot oldalbetöltésenként egyszer kerül ellenőrzésre. Ha a session lejár, vagy egy másik fülön kijelentkeznek, a UI továbbra is mutatja a védett oldalakat, mert ma csak a publikus `/health` hívódik, ami nem ad 401-et. Adat nem szivárog, a szerver kényszerít. | Nem kell külön javítás: az első védett api-hívás 401-je a `useApi`-n át a `/login`-ra visz. Ha szükséges, `visibilitychange`-re lehet `/auth/me` újraellenőrzést tenni. | Halasztható: az első olyan M1-es feladat, amely védett végpontot hív a UI-ból. |
| L3 | alacsony | statikus kiszolgálás (T9 `Caddyfile`) | A generált oldalakhoz nincs CSP, `frame-ancestors` vagy `X-Content-Type-Options`. A login és a kijelentkezés oldal keretbe ágyazható (clickjacking). Egy esetleges jövőbeli XSS ellen sincs második védelmi vonal. | Caddyben: `Content-Security-Policy: default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'` (a Nuxt inline payloadja miatt a `script-src`-et ellenőrizni kell), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`. | Halasztható: T9 (`Caddyfile`, védett fájl). |
| L4 | alacsony (a T8 scope-ján kívül) | `feat/api-auth`: `apps/api/src/auth/middleware.ts` (`sameOriginOnly`) | DNS rebinding: egy `evil.example` oldal, amely a `127.0.0.1:3000`-ra (dev proxy, megtartott `Host`) vagy a `:8080`-ra (Caddy) rebindel, same-origin kéréseket küld. Az `Origin` host egyezik a `Host`-tal, ezért a CSRF-ellenőrzés átengedi. Cookie nem megy, tehát csak a publikus végpontok érhetők el: a `/health` állapotinformáció, és a `/auth/login`-on a rate limit által fékezett jelszópróbálgatás. Ha a jelszó kitalálható, a rebindelt origin saját sessiont kap. | `Host` allowlist: az api-ban (`localhost`, `127.0.0.1`, illetve egy konfigurált VPN-hostnév) vagy a Caddy site-címében, más hostra 421/403. | Halasztható: T9 (Caddy host matcher) vagy egy api follow-up. A T8-at nem blokkolja. |
| I1 | tájékoztató | `apps/web/pages/login.vue:415` | A `<form>`-nak nincs `method="post"` attribútuma. SPA módban nem kihasználható (lásd 1. pont), csak mélységi védelem. | `method="post"` (és `action` nélkül) a formra. | Opcionális, bármikor. |
| I2 | tájékoztató | `bun.lock` (nuxt 3.21.11, esbuild, minimatch) | 13 ismert advisory, mind a `main`-ről örökölt. A konfiguráció miatt (SPA, loopback dev szerver) a jelenlegi felületen egyik sem kihasználható. | A Nuxt 4-re váltás külön, ADR-rel. A T9-ben ellenőrizni kell, hogy a dev szerver nem kerül ki a hálózatra. | Halasztható: külön karbantartási feladat. |

## Nyitott kérdések / kockázatok
- Böngészős (DOM) ellenőrzés nem volt sem nálam, sem a testernél. A süti tényleges böngészőbeli viselkedése és a 10 s-os frissítés élőben a T9 kézi end-to-end lépéseire marad.
- A `utils/auth.ts` `TODO(T5)` blokkja a T5 szerződés kliensoldali másolata. A T5 merge után a shared sémákra kell cserélni (a T5 `isMeResponse` törzse `{ authenticated: true }`, ezt a tester élesben megerősítette).
- Az api oldali szigorú `loginExpiresAt` validáció (`PROGRESS.md`) továbbra is nyitott az api-ban (`shortText`). A UI-ban kész, ezért a T8 szempontjából nincs kockázat.

## Következő lépésnek
- Integrator: ezen a branchen javítás nem szükséges. Az L1 és az L2 follow-up/M1, az L3 és az L4 a T9 elé kerüljön (a `PROGRESS.md` T9 jegyzetébe: CSP és biztonsági fejlécek, `Host` allowlist / DNS rebinding).
- A T5 merge után futtasd újra a `bun test`-et és a `generate`-et (a `packages/shared/package.json` `exports` mezőjénél várható konfliktus).

VERDICT: APPROVE

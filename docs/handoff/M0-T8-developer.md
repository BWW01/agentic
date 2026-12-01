# M0-T8 – Login és rendszerállapot a UI-ban – developer handoff

Branch: `feat/web-login-health` · Commitok: `3ddc20a` (chore), `142de12` (feat)

## Összefoglaló
A T8 elfogadási feltételei teljesülnek:
- `/login` oldal "Hibás jelszó" és 429-es üzenettel;
- globális auth middleware a `/auth/me` alapján, "Kijelentkezés" gomb a layoutban;
- same-origin `/api` kliens tipizált hibákkal;
- `HealthCard` a `/` és a `/settings` oldalon, 10 s-onként frissül;
- tiszta `health-view.ts`, minden állapotra unit teszttel.

A T7 reviewer T8-ra tolt pontjai (PROGRESS.md blokkolók) is el vannak végezve.

A T5 még nincs a `main`-en, ezért a UI a `docs/plan/M0.md` T5 szerződése alapján készült, és csak fake fetch-csel van tesztelve. Valódi api-val és böngészőben nem próbáltam ki.

Ellenőrzés (worktree, Node nélkül):
- `bun test`: 1238 pass, 7 skip, 0 fail;
- `bun run lint`: exit 0;
- `bun run typecheck`: exit 0;
- `apps/web` `bun run generate`: sikeres. Generált útvonalak: `/`, `/login`, `/settings`. A kimeneti bundle-ben nincs `pino`.

Diff (`bun.lock` és `docs/` nélkül): 1485 hozzáadott és 8 törölt sor, összesen 1493, a limit alatt. A `bun.lock` 1 sorral változott (a web workspace új függősége).

## Mit csináltam

### T7-ből örökölt pontok (`3ddc20a`)
- `Input`/`Select`/`Textarea`: `defineOptions({ inheritAttrs: false })` és `v-bind="$attrs"` a vezérlőn, így az `aria-label`, a `maxlength`, a `@blur` és a többi attribútum a vezérlőre kerül. **Figyelem:** a hívó által adott `class` is a vezérlőre kerül, nem a burkoló div-re. Ma nincs olyan hívó, akit ez érintene.
- `@agent-studio/shared`: új `./health` alútvonal-export (`exports` a `package.json`-ban). A web csak ezt importálja, a gyökeret nem, így a pino nem kerül a bundle-be. Ezt a `generate` kimenetén ellenőriztem.
- `.gitignore`: `.data` (Nitro dev storage).

### Tiszta logika (`apps/web/utils/`, `bun test`-tel tesztelve, Nuxt nélkül)
- `api-client.ts`:
  - `createApiClient(fetchFn, { baseUrl='/api', onUnauthorized })`, natív `fetch`, `credentials: 'same-origin'`, JSON törzs.
  - `ApiError` mezői: `status`, `code`, `message`, `details`, `body`, `retryAfterSeconds`.
  - Hibaleképezés:
    - SPEC 6 törzs → a saját kódja;
    - 502/503/504 nem SPEC törzzsel (pl. proxy HTML) → `SERVICE_UNAVAILABLE`;
    - egyéb nem-2xx → `HTTP_ERROR`;
    - elutasított fetch → `NETWORK_ERROR` (status 0, az eredeti hibát nem adja tovább);
    - 2xx, de nem JSON → `INVALID_RESPONSE`.
  - Az `onUnauthorized` minden 401-re lefut, kivéve a `/auth/login`-t.
- `auth.ts`:
  - a T5 szerződés kliensoldali másolata (`LoginRequest`, `MeResponse`, `AUTH_ERROR_CODES`), `TODO(T5)` kommenttel megjelölve;
  - `authRedirect(path, state)`: alapértelmezett tiltás, csak a `/login` szabad, bejelentkezve a `/login` a `/`-re visz;
  - `loginErrorMessage(err)`: magyar üzenetek a 401, 429 (`Retry-After`-rel vagy nélküle), 400, hálózati/503 és egyéb hibákra.
- `health-view.ts`:
  - `toHealthView(health)`: összesített badge és három sor (Adatbázis, Runner, Claude CLI bejelentkezés); a runnernél "utoljára: X mp-e";
  - a T8 pontos szövegei a `HEALTH_TEXTS`-ben vannak;
  - a válasz szabad szöveges `message` mezőit soha nem jeleníti meg, csak rögzített magyar szövegeket;
  - szigorú megjelenítés: az `authMethod` csak a `^[A-Za-z0-9._-]{1,64}$` mintára illeszkedve látszik (ugyanaz a minta, mint az api-ban), a `loginExpiresAt` csak offsetes ISO date-time-ként, `hu-HU` formátumban; minden más rejtve marad;
  - `splitCodeSpans`: a backtickes részekből `<code>` lesz;
  - `healthErrorView`: az "API nem érhető el" és az "érvénytelen válasz" állapot.
- `health-fetch.ts`: `fetchHealth(client, parse)`. A 503-as válasz érvényes health-törzzsel (DB leállt, ADR 0005) adatnak számít, nem hibának. Más esetben a törzset a shared Zod séma validálja (a composable injektálja).
- `poller.ts`: `createPoller(task, ms, timers)`. Indításkor azonnal lefut, a futó kérés alatt kihagyja a tickeket, és a hibák nem állítják le.
- Mivel a `utils/` nem importálhat csomagot (őrteszt), a `HealthSnapshot` a shared `HealthResponse` strukturális másolata. A `test/health-view.test.ts` fordítási időben ellenőrzi, hogy a shared típus hozzárendelhető, és minden fixture-t a shared sémával is validál.

### Nuxt réteg
- `composables/useAuthState.ts`: `useState('auth-state')`, `unknown`/`authenticated`/`anonymous`, csak memóriában.
- `composables/useApi.ts`: a kliens; 401-re (alapból) `anonymous` állapot és `navigateTo('/login')`. A `useAuth` ezt kikapcsolja, mert ott a hívó kezeli a 401-et. Így a middleware `/auth/me` 401-je nem okoz dupla átirányítást.
- `composables/useAuth.ts`:
  - `refresh()`: `/auth/me`; minden nem-200 válasz `anonymous`;
  - `login(password)`: siker után `navigateTo('/')`;
  - `logout()`: a 401 sikernek számít; más hibánál a hívó üzenetet mutat, és nem lép ki látszólag.
- `composables/useHealth.ts`: 10 s-os poller `onMounted`/`onBeforeUnmount` között; `healthResponseSchema` a `@agent-studio/shared/health`-ből.
- `middleware/auth.global.ts`: oldalbetöltésenként egyszer kérdezi a `/auth/me`-t, utána a cache-elt állapotot használja; `return navigateTo(target, { replace: true })`.
- `pages/login.vue`: `definePageMeta({ layout: false })`, `UiInput type=password`, `autocomplete="current-password"`, `maxlength=1024`. A jelszó csak egy `ref`-ben él, és minden próbálkozás után törlődik.
- `pages/index.vue` és `pages/settings.vue`: `<HealthCard />`.
- `layouts/default.vue`: "Kijelentkezés" gomb, hiba esetén magyar üzenet.
- `utils/navigation.ts`: új "Beállítások" menüpont. A `test/navigation.test.ts` elvárt listáját ehhez igazítottam; ez nem gyengítés, az oldal-létezés ellenőrzés továbbra is fut.
- `test/client-storage.test.ts`: statikus ellenőrzés, hogy a webes forrásban nincs `localStorage`, `sessionStorage`, `indexedDB`, `document.cookie` és `console.*`. Ellenőrzi azt is, hogy a HealthCard mindkét oldalon szerepel.

### Ellenőrzött Nuxt API-k (nuxt.com/docs/3.x)
- `defineNuxtRouteMiddleware((to, from) => …)`: a `.global` utótag globálissá teszi; a `navigateTo` eredményét vissza kell adni; a végtelen átirányítás ellen a `to.path`-et ellenőrizni kell (`target !== to.path`); a `useRoute` helyett a `to`-t kell használni.
- `definePageMeta({ layout: false })`.
- `useState(key, init)`: csak szerializálható érték (string union).
- `navigateTo(to, { replace })`: komponensben `await`.

### Függőség
Az `apps/web` új függősége a `@agent-studio/shared: workspace:*`, a health Zod séma miatt. Ez belső workspace-csomag, külső függőség nem került be. A `zod` tranzitívan jön (az `.output` bundle-ben benne van; a pino nincs).

## Feltételezések a T5 szerződéséről (merge után ellenőrizendő)
1. `POST /api/auth/login` törzse `{ "password": string }`, JSON; siker esetén 2xx, a törzs tetszőleges vagy üres (a kliens nem olvassa), és a cookie-t a böngésző kezeli.
2. A rossz jelszó 401-et ad SPEC-formátumban, `INVALID_CREDENTIALS` kóddal. A UI bármely 401-et "Hibás jelszó"-nak mutat a loginnál.
3. A rate limit 429, `RATE_LIMITED`. A `Retry-After` fejlécet másodpercben olvassuk, ha van (T5a halasztott pont); ha nincs, általános "várj egy percet" szöveg jelenik meg.
4. A validációs hiba 400 (kód mindegy). A kliens az üres jelszót el sem küldi, és a mező 1024 karakterben korlátozott.
5. `GET /api/auth/me`: 200 `{ "authenticated": true }`, egyébként 401 `UNAUTHENTICATED`. Minden más (pl. 503) a UI-ban kijelentkezett állapotnak számít.
6. `POST /api/auth/logout` törzs nélkül, Content-Type nélkül; 2xx vagy 401 egyaránt sikeres kijelentkezés. **Kockázat:** ha a T5 a törzs nélküli POST-ot 415-tel elutasítja (T5a halasztott pont: "nem-JSON content-type elutasítása"), a kijelentkezés hibát ad. Ilyenkor a kliens `body: {}`-t küldjön.
7. A CSRF Origin-ellenőrzés átengedi a same-origin `fetch`-et. A böngésző a POST-nál küldi az `Origin` fejlécet, a dev proxy pedig megtartja a `Host`-ot (T7).
8. A `/health` hitelesítés nélkül elérhető (ADR 0005/0007), ezért a HealthCard 401-et nem vár.
9. A T5 merge után a `utils/auth.ts` `TODO(T5)` blokkja a `@agent-studio/shared` auth sémáira cserélhető. A `utils/` őrteszt miatt ez a composable-ökben vagy egy strukturális típuson keresztül oldható meg, ugyanúgy, mint a health-nél.

## Nyitott kérdések / kockázatok
- **Valódi integráció nincs kipróbálva.** Se az api, se a böngésző nem futott; a DOM-viselkedést (fókusz, átirányítások sorrendje) senki nem látta. A T9 end-to-end lépései fedik le.
- **A `/auth/me` hibája (503, hálózat) `/login`-ra visz.** Ez alapértelmezett tiltás. A login oldalon ilyenkor "A szerver nem érhető el" üzenet jelenik meg, de csak a beküldés után. Elfogadható?
- **Lejárt session menet közben:** a `useApi` 401-re a `/login`-ra visz, de ma csak a `/health` hívódik (az publikus), így ez még nincs valódi forgalommal kipróbálva.
- **Időzóna:** a `loginExpiresAt` a böngésző időzónájában jelenik meg (`Intl` `hu-HU`, rövid dátum és idő).
- **A `Badge`-színek döntése:** `stale` piros ("Nem válaszol"), mert a T8 szövege szerint "A runner nem fut"; `unsupported_method` sárga; `unknown` szürke. Ha a reviewer másképp látja, a `utils/health-view.ts` táblázatai egy helyen módosíthatók.
- A diff 1493 sor, közel a limithez. A tesztek ezért táblázatosak és tömörek.
- **Scope-on kívüli észrevétel:** nincs.

## Következő lépésnek
- Reviewer, külön érdemes megnézni:
  - `utils/api-client.ts`: a hibaleképezés és az `onUnauthorized` kivétele;
  - `middleware/auth.global.ts` és `composables/useApi.ts`: a dupla átirányítás elkerülése;
  - `utils/health-view.ts`: a szövegek és a szigorú megjelenítés;
  - a `.vue` fájlok `$attrs`-módosítása.
- Security-reviewer (auth flow):
  - a jelszó csak `ref`-ben él (`pages/login.vue`), storage és log nincs (statikus teszt);
  - a hálózati hiba nem adja tovább az eredeti hibát;
  - a szerver szabad szöveges üzenetei nem jelennek meg.
- Integrator:
  - a T5 merge-e után futtassa a `bun test`-et és a `generate`-et;
  - a T5 és T8 közös pontja a `packages/shared/package.json` `exports` mezője; ha a T5 `./auth` exportot vesz fel, ott várható egysoros konfliktus;
  - a `PROGRESS.md`-ben a T7 halasztott T8-pontjai lezárhatók; az api oldali `loginExpiresAt` validáció (`T8 vagy api feladat`) a UI-ban kész, az api-ban nem változott (a `shortText`-et megtartja).
- T5 után külön kis feladat: a `TODO(T5)` blokk cseréje a shared sémákra, és egy valódi login/logout kézi próba.

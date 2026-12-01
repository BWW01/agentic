# M0 T7 – Web váz – developer handoff

Branch: `feat/web-shell` (a `main` `8846b5b`-jéből). Commitok:
- `1ba69b9 build(web): add the Nuxt 3 SPA workspace with Tailwind and Vue linting`
- `cf63e52 feat(web): add the Hungarian layout with header and sidebar`
- `37a2397 feat(web): add the typed Tailwind ui components`

## Összefoglaló
Elkészült az `apps/web` Nuxt 3 SPA (`ssr: false`) Tailwinddel, magyar layouttal (fejléc + oldalsáv, csak „Áttekintés”), a 8 saját UI komponenssel (ADR 0001) és a `/api` dev proxyval (ADR 0007). A `bun run dev` az api-t (3001) és a webet (3000) együtt indítja. A `typecheck` a `nuxi typecheck`-et (vue-tsc) is futtatja, az ESLint a `.vue` fájlokat is ellenőrzi, a `nuxi generate` statikus kimenetet ad.

A `PROGRESS.md`-t a kérésnek megfelelően nem módosítottam (párhuzamos T5a/T6 munka miatt az integrator frissíti). Állapot: **kész, reviewre vár**.

Eredmények (a worktree-ben, Node.js nélkül):
- `bun test`: 892 pass / 4 skip / 3 todo / 0 fail (27 fájl). Ebből a web: 35 teszt, 6 fájl. A 4 skip a meglévő DB-s integrációs teszt (`TEST_DATABASE_URL` nincs).
- `bun run lint`: zöld (ESLint + Prettier, `.vue` is).
- `bun run typecheck`: zöld (gyökér `tsc`, `db`, `shared`, `api`, `web`; a web = `nuxi typecheck` + `tsc -p tsconfig.test.json`).
- `bun run generate` (`apps/web`): zöld, `.output/public/{index.html,200.html,404.html,_nuxt/}`; a HTML-ben `lang="hu"`, `<title>AgentStudio`, a CSS-ben benne vannak a komponensek Tailwind osztályai.
- Diff `bun.lock` és `docs/` nélkül: 31 fájl, **1027 sor** (+1025 / −2). A `bun.lock`: +1838 / −160 (a −160 csak átrendezés: egy meglévő csomag verziója sem változott, ezt a lock-bejegyzések összevetésével ellenőriztem).

## Mit csináltam

### Fájlok
- Gyökér:
  - `package.json`: `dev` = `bun --filter '@agent-studio/api' --filter '@agent-studio/web' dev`; új devDependency az `eslint-plugin-vue`. A `typecheck` scriptet nem kellett módosítani: a `bun run --workspaces --if-present typecheck` a web `typecheck` scriptjét is futtatja.
  - `eslint.config.js`: a meglévő TS-blokk `files` mintája kiegészült a `.vue`-val, és egy új `.vue` blokk: `eslint-plugin-vue` `flat/essential` + `typescript-eslint` parser a `<script lang="ts">`-hez.
- `apps/web/package.json`: scriptek `dev` (`bunx --bun nuxi dev --port 3000`), `generate` (`bunx --bun nuxi generate`), `typecheck` (`bunx --bun nuxi typecheck && bunx --bun tsc -p tsconfig.test.json`).
- `apps/web/nuxt.config.ts`: `ssr: false`, `telemetry: false`, `modules: ['@nuxtjs/tailwindcss']`, `app.head` (`lang="hu"`, cím), `typescript.tsConfig` (`noUncheckedIndexedAccess: true` a gyökér `tsconfig.base.json`-nal egyezően, és a `test/` kizárása), `nitro.devProxy`.
- `apps/web/tailwind.config.ts`, `assets/css/tailwind.css`: minimális; a `content` globokat a modul adja (a `utils/` is benne van, ezért a variáns-térképek osztályai bekerülnek a CSS-be).
- `apps/web/tsconfig.json` (a generált `.nuxt/tsconfig.json`-t terjeszti ki), `tsconfig.test.json` (a `bun test` fájlok és a `utils/` Bun-típusokkal).
- `apps/web/app.vue`, `layouts/default.vue` (fejléc „AgentStudio”, oldalsáv `aria-label="Fő navigáció"`, aktív elem `aria-current="page"`), `pages/index.vue` („Áttekintés” + helyőrző kártya, ezt a T8 cseréli a HealthCardra).
- `apps/web/components/ui/`: `Button`, `Input`, `Textarea`, `Select`, `Badge`, `Card`, `Modal`, `Tabs` (a Nuxt `UiButton`, `UiCard` stb. néven regisztrálja őket).
- `apps/web/utils/` (tiszta TS, Nuxt/Vue import nélkül): `cn.ts` (osztály-összefűzés), `variants.ts` (Button/Badge/mező variáns-leképezés), `field.ts` (hiba/tipp szöveg + `aria-describedby` id, `SelectOption`), `tabs.ts` (billentyűzetes navigáció, aktív fül feloldása), `navigation.ts` (oldalsáv elemei, aktív állapot).
- `apps/web/test/`: `cn`, `variants`, `field`, `tabs`, `navigation`, `pure-utils` tesztek.

### Döntések és indoklás
- **Dev proxy: `nitro.devProxy` a `routeRules.proxy` helyett.** A Nuxt 3 Nitro v2-t használ; a v2 dokumentáció (https://v2.nitro.build/config, `devProxy`): „Routes match by prefix and the prefix is stripped before forwarding”. A `'/api': { target: 'http://localhost:3001' }` tehát pontosan a `/api/**` → `http://localhost:3001/**` leképezés. Miért nem `routeRules`:
  - a `devProxy` csak fejlesztésben él, élesben a Caddy irányít (ADR 0007), a `routeRules` viszont a production Nitro-buildbe is bekerülne;
  - a `devProxy` (httpxy) megtartja a `Host` fejlécet, az h3 `proxyRequest` (a `routeRules.proxy` alatt) nem. Így az api a böngésző originjét látja, ami a T5 Hono `csrf` same-origin ellenőrzésénél számít (élesben a Caddy is megtartja a Hostot);
  - a későbbi `/api/ws/*`-hoz a `devProxy` tud `ws: true`-t, a `routeRules` nem.
  - Kipróbálva (`bun run dev`, hamis, elérhetetlen `DATABASE_URL`-lel): `GET :3000/` → 200; `GET :3000/api/health` → ugyanaz a 503-as JSON, mint a `:3001/health`; `GET :3000/api/nope` → az api 404-es `NOT_FOUND` válasza.
- **ESLint `.vue`:** az `eslint-plugin-vue` hivatalos flat config leírása szerint (https://eslint.vuejs.org/user-guide/, `defineConfig` + `extends` + `parserOptions.parser`). Csak a `flat/essential` szint (hibákat fog, formázási szabályt nem), mert a `.vue` formázását a Prettier végzi, így nem kell `eslint-config-prettier`. Kiegészítve: `vue/block-lang` (TS kötelező), `vue/component-api-style` (`<script setup>`), `vue/require-explicit-emits`, `vue/no-unused-refs`. Kikapcsolva, indoklással a configban: `no-undef` (a Nuxt auto-importjait az ESLint nem látja, a vue-tsc ellenőrzi; a typescript-eslint is ezt javasolja TS-hez) és `vue/multi-word-component-names` (a Nuxt könyvtár szerint prefixel: `UiButton`; az oldalak/layoutok útvonalak). Ellenőrizve: egy próbafájlban az `any` és a kulcs nélküli `v-for` hibát adott.
- **Típusellenőrzés két részben:** a Nuxt generált tsconfigja a `../**/*`-ot fogja, Bun-típusok nélkül, ezért a `test/` ki van zárva belőle (`typescript.tsConfig.exclude`), és külön `tsc -p tsconfig.test.json` ellenőrzi Bun-típusokkal. Mindkettő bizonyítottan elkap hibát (próbafájllal ellenőrizve).
- **`bun test` és a Nuxt:** a webes tesztek csak a `utils/`-t importálják. A `test/pure-utils.test.ts` őrzi, hogy a `utils/*.ts` csak relatív (`./`) importot tartalmazhat. Egy `vue` importtal kipróbálva a teszt elbukik. A `.nuxt`/`.output` nem tartalmaz tesztfájlt (generálás után ellenőrizve), és a `bun test` a `node_modules`-t eleve kihagyja, ezért `bunfig.toml` nem kellett.
- **Komponensek:** a `vue`-ból és a `~/utils/...`-ból explicit importálnak (nem az auto-importra támaszkodnak). `v-model` a `defineModel`-lel, id a Vue 3.5 `useId`-vel.
  - `Modal`: `v-model:open` + `close` emit, `Teleport` a `body`-ba, `role="dialog"`, `aria-modal`, `aria-labelledby`. Esc-re (dokumentum-szintű `keydown`, csak nyitott állapotban) és háttérkattintásra zár. A háttér csak akkor zár, ha a lenyomás is a háttéren kezdődött, így a panelből kihúzott szövegkijelölés nem zárja be. Nyitáskor a panelre teszi a fókuszt, záráskor visszaadja. „Bezárás” gomb (`aria-label`).
  - `Tabs`: WAI-ARIA tabs minta (`tablist`/`tab`/`tabpanel`, roving `tabindex`), ArrowLeft/ArrowRight körbe, Home/End, a letiltott füleket átugorja, automatikus aktiválás. A panel tartalma scoped default slot (`{ tab }`).
  - `Button`: `variant` (primary/secondary/danger/ghost), `size` (sm/md), `type` (alapból `button`), `loading` (spinner, `aria-busy`), `block`; letiltva/betöltés közben nem emitál `click`-et.
  - `Input`/`Textarea`/`Select`: címke, `error` (piros keret, `aria-invalid`, `aria-describedby`), `hint`; `Textarea`: `rows`, `monospace`; `Select`: `options`, `placeholder`.
  - `Badge`: `tone` (neutral/success/warning/danger/info), a T8 health-állapotaihoz. `Card`: `title`, `description`, `header`/`footer` slot.
- **Komponens-viselkedés ellenőrzése:** a repóba nem került komponensteszt (a terv szerint M0-ban nem kötelező, és új függőség kellene). Egy repón kívüli, eldobott scratch környezetben (`/tmp`, vitest + happy-dom + @vue/test-utils, utána törölve) lefuttattam: a Modal Esc-re, háttérkattintásra és a Bezárás gombra zár, a panelre kattintás és a panelből induló húzás nem zár, a fókusz a dialógusra kerül, és zárás után az Esc-figyelő leválik; a Tabs nyilakkal/Home-mal vált, átugorja a letiltott fület, fókuszt mozgat, a letiltott fülre kattintás nem vált; a Button `loading` alatt nem emitál; az Input/Select `v-model` és az `aria-describedby` → hibaszöveg bekötés működik. 7/7 zöld. Valódi böngészőben nem próbáltam (nincs telepítve).

### Node.js nélküli futás
A gépen nincs `node`. Minden új script `bunx --bun`-nal fut: `nuxi dev`, `nuxi generate`, `nuxi typecheck` (ez a vue-tsc-t gyerekfolyamatként indítja, a `--bun` által adott `node` → bun shimen keresztül), `tsc`, `eslint`. Mindegyiket lefuttattam, mind zöld.

### Új függőségek (indoklás)
- `apps/web` dependencies:
  - `nuxt@^3.21.11`: a feladat előírja (`^3`, nem 4; a `3x` dist-tag legutóbbi verziója).
  - `vue@^3.5.46`, `vue-router@^4.6.4`: a hivatalos Nuxt 3 starter is közvetlen függőségként tartja őket. Az izolált Bun linker miatt a generált típusoknak az `apps/web`-ből feloldhatónak kell lenniük. A `vue-router`-t kifejezetten `^4`-re rögzítettem, mert a `bun add` alapból az 5-öst hozta volna, a Nuxt 3 viszont `^4.6.4`-et vár.
- `apps/web` devDependencies:
  - `@nuxtjs/tailwindcss@^6.14.0`: ADR 0001 és a feladat előírja (Tailwind 3.4-et hoz).
  - `vue-tsc@^3.3.14`: a `nuxi typecheck` csak helyben telepített vue-tsc-vel fut (különben telepíteni kínál).
- Gyökér devDependencies:
  - `eslint-plugin-vue@^10.13.0`: az ESLint `.vue` támogatása (feladat). A `vue-eslint-parser` a peer függősége, a Bun automatikusan telepíti, közvetlenül nem importáljuk.

## Nyitott kérdések / kockázatok
1. **A dev szerver WSL alatt minden interfészen figyel.** A Nuxt dev szervert indító listhen WSL-ben szándékosan `""` hostra köt (a log szerint „Network: use --host to expose”, a `ss` szerint mégis `*:3000`), hogy a Windows böngésző elérje. Mivel a dev proxy az api-t is továbbítja, a hálózati módtól függően (WSL mirrored mód) a 3000-es porton keresztül az api a gépen kívülről is elérhető lehet, holott az api maga `127.0.0.1`-en figyel. Javaslat, emberi döntésre: `devServer: { host: '127.0.0.1' }` a `nuxt.config.ts`-ben (vagy `--host 127.0.0.1` a `dev` scriptben). Tudomásom szerint a WSL localhost-továbbítás a `localhost`-ra kötött portokat is átviszi a Windows oldalra, de ezt sem a dokumentációból nem ellenőriztem, sem ki nem próbáltam. A SPEC/ADR erről nem rendelkezik, ezért nem döntöttem helyette.
2. **A `devProxy` prefix-egyezése nem szóhatáros** (h3 `startsWith`): egy `/apifoo` kérés is az api-hoz menne `/foo`-ként. Ilyen oldal nincs és nem is tervezett; a Caddy élesben `/api/*`-gal szóhatáros. Csak tájékoztatásul.
3. **Ha az api nem fut** (pl. nincs `.env`), a `bun run dev` alatt a web tovább fut, a `/api/*` kérések 503-at kapnak a proxytól (kipróbálva). A T8 api-kliense ezt a választ nem a SPEC hibaformátumában kapja meg, ezt érdemes ott kezelni.
4. **Modal:** nincs fókuszcsapda (Tab-bal ki lehet lépni a dialógusból) és nincs háttér-görgetés tiltás. A fókusz nyitáskor a panelre kerül, záráskor visszaáll. Ha később kell, külön feladat.
5. **Komponensteszt nincs a repóban** (a terv M1-re javasolja: happy-dom + @vue/test-utils). A viselkedést csak a fenti, eldobott scratch futás igazolja.
6. **T8-nak:** a `@agent-studio/shared`-nek ma csak `.` exportja van (pino-t is behúz). A T4 reviewer javaslata szerint a T8 vegyen fel egy `./health` alútvonalat, és onnan importáljon. Ehhez itt nem nyúltam. A `pages/index.vue` helyőrző kártyáját a T8 a HealthCardra cseréli.
7. A `compatibilityDate` `2026-11-30`. A Nuxt devtools alapértelmezésben aktív fejlesztésben (Shift+Alt+D), a telemetria ki van kapcsolva.

## Következő lépésnek
- Reviewer:
  - a `nitro.devProxy` választás (a terv `routeRules`-szerű megfogalmazása helyett, lásd a Döntéseket);
  - az ESLint `.vue` blokk (`flat/essential`, a két kikapcsolt szabály);
  - a `typescript.tsConfig` kiegészítés (`noUncheckedIndexedAccess`, `test/` kizárás);
  - a `Modal` és a `Tabs` a11y-viselkedése.
- Ember: az 1. pont (dev szerver host) eldöntése.
- Integrator: a `PROGRESS.md` T7 sorának frissítése merge-kor. Védett fájl nem változott.
- T8: `./health` alútvonal a `shared`-ben, HealthCard az `index.vue`-ba, a 3. pont kezelése az api-kliensben.

## Javítás a fejlesztés után (dev szerver host)
- Orchestrator-döntés (2026-11-30): a Nuxt dev szerver csak `127.0.0.1`-en figyel (`devServer.host`, `apps/web/nuxt.config.ts`), az api `API_HOST` alapértékével összhangban (SPEC 5.7). WSL2 alatt a Windows böngésző a localhost-továbbítás miatt eléri; ha mégsem, mirrored WSL-hálózat vagy helyi `--host` felülírás.
- A fejlesztő a módosítást elkészítette, de a commit előtt leállt; az orchestrator commitolta, miután a `bun test`, `bun run lint` és `bun run typecheck` zöld lett a worktree-ben.

## Konfliktusfeloldás (rebase a T6/T5a után)
`git rebase main` (main = `72408bd`, benne a T6 és a T5a). Csak az első commitnál (`build(web): add the Nuxt 3 SPA workspace ...`) volt konfliktus, a többi 7 commit tisztán ráment.
- `package.json` (gyökér): kézzel oldottam fel, mindkét oldal megmaradt. A T6 `runner` scriptje (`bun --filter @agent-studio/runner start`) változatlan, a `dev` a T7 szerinti (api + web), az `eslint-plugin-vue` devDependency is a T7-ből jön. A `lint` és a `typecheck` scriptnek nem volt konfliktusa (a T7 ezeket nem módosította), így maradt a main szerinti változat. A main-hez képest a diff: `dev` + `eslint-plugin-vue`.
- `bun.lock`: nem kézzel mergeltem. A T7 oldalát vettem (`--theirs`), majd `bun install`-lal újrageneráltam. A workspace-ek között ott van az `apps/runner` és az `apps/web` is. Szkripttel ellenőriztem a main lockfile-jához képest: egy csomag sem tűnt el, és nem jött be olyan új csomag, ami ne lett volna a T7 eredeti lockfile-jában. Egyetlen eltérés van: a hoistolt `source-map` 0.6.1-ről 0.8.0-ra vált (a Nuxt-függőségek miatt, ugyanígy volt a T7 eredeti lockfile-jában). A `source-map-support` továbbra is 0.6.1-et kap (`source-map-support/source-map`).
- Ellenőrzés a rebase után: `bun install --frozen-lockfile` (nincs változás), `bun test` (1156 pass / 7 skip / 1 todo / 0 fail), `bun run lint`, `bun run typecheck` (shared, web, runner, api) és `bun run generate` (`apps/web`) mind zöld.
- Új reviewer-kör szükséges az új HEAD-re.

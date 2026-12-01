Átnézett commit: bece329e3f2cf97e0a5cbf0b195a7dd998437177 (`feat/web-shell`)

# M0-T7 – Web váz – reviewer handoff

## Összefoglaló
A `feat/web-shell` minden T7 elfogadási feltételt teljesít, és megfelel a SPEC-nek, az ADR 0001-nek (Tailwind, saját komponensek, UI-kit nélkül) és az ADR 0007-nek (dev proxy, `/api` prefix levágva, a `Host` megmarad). A 8 komponens tipizált (`defineProps`/`defineEmits`/`defineModel`/`defineSlots`), `any` nincs benne, az a11y alapok rendben vannak. Generált fájl nincs commitolva, és a scriptek Node nélkül futnak. Blokkoló problémát nem találtam. A nyitott kérdések egyike sem blokkol, lent mindegyiknél megírtam, melyik feladatra tolható.

## Mit csináltam
- Átnéztem a `git diff main...feat/web-shell` teljes kódrészét (`bun.lock` és `docs/` nélkül 1094 sor, a limit alatt), a 6 commitot, a T7 szakaszt és a "Nem cél" listát a `docs/plan/M0.md`-ben, az ADR 0001-et és 0007-et, valamint a developer és a tester handoffját.
- Futtatásaim a worktree-ben, Node nélkül:
  - `bun install`: nem változott semmi.
  - `bun test`: 898 pass, 4 skip (a DB-s tesztek, nincs `TEST_DATABASE_URL`), 3 todo, 0 fail, 28 fájl.
  - `bun run lint`: exit 0 (ESLint és Prettier).
  - `bun run typecheck`: exit 0 (gyökér, `db`, `shared`, `api`, `web`; a `web` a `nuxi typecheck` és a `tsc -p tsconfig.test.json`).
  - `bun run generate` (`apps/web`): sikeres. Az `.output/public/index.html`-ben `lang="hu"` és `<title>AgentStudio` szerepel.
- Ellenőriztem, hogy az ESLint valóban nézi a `.vue` fájlokat. Stdin-próba, fájl nélkül: az `any`, a kulcs nélküli `v-for` és a nem használt változó is hibát ad (`@typescript-eslint/no-explicit-any`, `vue/require-v-for-key`, `no-unused-vars`). A `lang` nélküli `<script>` `vue/block-lang` hibát ad.
- Generált fájlok: a `git ls-files apps/web` csak forrást mutat. A `.nuxt`, a `.output`, a `node_modules` és a `dist` symlink ignorálva van (gyökér `.gitignore`, `.prettierignore`, ESLint `globalIgnores`).
- Függőségek a lockban: `nuxt@3.21.11` (3-as ág), `@nuxtjs/tailwindcss@6.14.0` (`tailwindcss@3.4.19`), `vue-router` `^4.6.4` (a Nuxt 3 ezt igényli), `vue-tsc`, `eslint-plugin-vue@10.13.0` (ESLint 10-zel kompatibilis peer). Mindegyik indokolt és a handoffban dokumentált. UI-kit és ikoncsomag nincs.

### Blokkoló problémák
Nincs.

### Nem blokkoló javaslatok
1. **Attribútum-továbbítás a mezőkomponenseknél** (`apps/web/components/ui/Input.vue:32`, `Select.vue:31`, `Textarea.vue:33`). A gyökérelem a burkoló `<div>`, ezért a nem deklarált attribútumok és listenerek (`aria-label`, `maxlength`, `inputmode`, `@blur`, `@keydown.enter`) a div-re kerülnek, nem a vezérlőre. Címke nélküli mezőnél így nem adható akadálymentes név. Javaslat: `defineOptions({ inheritAttrs: false })` és `v-bind="$attrs"` a `<input>`/`<select>`/`<textarea>`-n. Legkésőbb a T8-ban érdemes megcsinálni, mert ott jelennek meg az első valódi űrlapok.
2. **`.data` hiányzik a `.gitignore`-ból.** A Nitro dev szerver létrehozta az `apps/web/.data/kv` mappát. Ma üres, ezért nem látszik a `git status`-ban, de ha a KV storage-ba valami kerül, követetlen fájlként megjelenik. A hivatalos Nuxt starter `.gitignore`-ja tartalmazza a `.data`-t. Egysoros javítás, a T8-ban vagy bármelyik következő webes feladatban.
3. **A Modal unmountja nyitott állapotban** (`apps/web/components/ui/Modal.vue:58`). Az Esc-figyelőt leveszi, de a fókuszt nem adja vissza (`returnFocusTo`). Útvonalváltáskor ez előfordulhat. Ugyanide tartozik, hogy egymásba ágyazott modaloknál egy Esc mindegyiket bezárja. Az első valódi Modal-használat előtt érdemes rendezni (lásd a 3. nyitott kérdést).
4. **A statikus tesztek gyengék.** A `test/shell-config.test.ts` forrásszövegre illeszt regexet és `toContain`-t (pl. `"event.key === 'Escape'"`). Ez a viselkedést nem bizonyítja, és egy ártalmatlan átírástól is eltörik. A `test/pure-utils.test.ts:7` regexe a mellékhatásos `import 'x'` formát nem fogja meg. M0-ban elfogadható, mert a komponensteszt a tervben az M1-re van téve. Ha bekerül a happy-dom és a `@vue/test-utils`, ezeket a statikus Modal- és Tabs-ellenőrzéseket valódi DOM-tesztekre érdemes cserélni.
5. **Tabs:** ha a `v-model` ismeretlen vagy letiltott fülre mutat, a megjelenített fül az első engedélyezett lesz, a modell viszont a régi értéken marad. A `tab.id` közvetlenül DOM id-be kerül, a szóközös id érvénytelen `aria-controls`-t adna. Ma nincs hívója, csak dokumentálni vagy később normalizálni érdemes.

### Ami jó
- A `nitro.devProxy` választás (a `routeRules.proxy` helyett) jól indokolt: csak fejlesztésben él, megtartja a `Host`-ot a T5 CSRF/same-origin ellenőrzése miatt, és később tud `ws`-t.
- A dev szerver `127.0.0.1`-re kötése összhangban van a SPEC 5.7-tel és az api alapértékével.
- A tiszta `utils/` réteg jól elválik, és alaposan tesztelt: `cn`, a variánsok, a `tabs` billentyűzetes logikája (körbefordulás, letiltott fül, üres lista) és a navigáció. Egy őrteszt biztosítja, hogy a `bun test` ne húzzon be Nuxt/Vue importot.
- A11y: a Tabs a WAI-ARIA mintát követi (roving `tabindex`, Arrow/Home/End). A Modal `role="dialog"` + `aria-modal` + `aria-labelledby`, nyitáskor a dialógusra viszi a fókuszt, záráskor visszaadja, és a kijelölés-húzás nem zárja be. A mezőkön `label`/`for`, `aria-invalid` és `aria-describedby` van. A layoutban `aria-current="page"` és `lang="hu"`.
- A két részre bontott típusellenőrzés (Nuxt tsconfig a `test/` nélkül, plusz Bun-típusos `tsconfig.test.json`) és a `noUncheckedIndexedAccess` átvétele következetes.
- Az ESLint `.vue` blokk minimális (`flat/essential`), a kikapcsolt szabályok a configban indokolva vannak.
- A scope tiszta: csak `apps/web`, gyökér `package.json`, `eslint.config.js`, `bun.lock` és handoffok változtak. Védett fájl nem változott.

## Nyitott kérdések / kockázatok
A developer handoff nyitott kérdéseiről:
1. **`/apifoo` prefix-egyezés** (`apps/web/nuxt.config.ts:32`, a h3 `startsWith`-et használ). **Nem blokkol, nem kell rá külön feladat.** Csak fejlesztésben él, `/api`-val kezdődő oldal nincs és nem is tervezett. Élesben a Caddy `handle_path /api/*`-ja szóhatáros. A T9-ben a Caddyfile reviewja során érdemes ellenőrizni, hogy ott valóban `/api/*` szerepel-e, és nem `/api*`.
2. **A proxy 503-at ad, ha az api nem fut.** **Nem blokkol, a T8-ra tolható.** A T8 api-kliensének a nem SPEC-formátumú, akár nem JSON hibaválaszt is tipizált hibává kell alakítania (pl. `UNAVAILABLE`/hálózati hiba), és ehhez unit teszt kell. Javaslom, hogy az orchestrator ezt vegye fel a T8 elfogadási feltételei közé.
3. **A Modalnak nincs fókuszcsapdája** (és háttér-görgetés tiltása sincs). **Nem blokkol**, a T7 feltétele csak az Esc és a háttérkattintás volt. Az `aria-modal="true"` (`Modal.vue:72`) viszont modalitást ígér a képernyőolvasóknak, miközben Tab-bal ki lehet lépni a dialógusból. Ezért a pótlást (fókuszcsapda, scroll lock, a 3. javaslat) **az első olyan feladat elé** javaslom, amely a Modalt ténylegesen használja. A T8 nem használja, így ez valószínűleg az M1 első űrlapos feladata. Ugyanoda illik a komponensteszt is.
4. **Nincs `shared/health` export.** **Nem blokkol, a T8-ra tolható.** A T7 nem fogyasztja a health sémát. A T8 vegyen fel egy `./health` alútvonalat a `@agent-studio/shared` `exports`-ába, hogy a webes bundle ne húzza be a pinót.

Egyéb kockázat: a komponensek DOM-viselkedését csak a developer repón kívüli, eldobott futása igazolta. Valódi böngészőben senki nem próbálta. M0-ban ez elfogadható.

## Következő lépésnek
- Integrator: merge-elhető. Védett fájl nem változott, a diff `bun.lock` és `docs/` nélkül 1094 sor. Merge-kor frissítendő a `PROGRESS.md` T7 sora.
- Orchestrator: a 2. nyitott kérdést (503 / nem SPEC-hiba kezelése) és a 4.-et (`shared/health`) vegye fel a T8 feltételei közé. Az 1. javaslat (`inheritAttrs`) és a 2. (`.data` a `.gitignore`-ban) is a T8-ban végezhető el. A 3. nyitott kérdést (Modal fókuszcsapda) ütemezze az első Modalt használó feladat elé.

VERDICT: APPROVE

## Újraellenőrzés (8a429f2)
Átnézett commit: 8a429f29a874dd730fdadc9c17212de173aa9202 (`feat/web-shell`, rebase-elve a `main` 72408bd commitjára: T6 + T5a)

- **Nettó patch:** a `git diff main feat/web-shell` (`docs/` és `bun.lock` nélkül) soronként megegyezik a jóváhagyott `bece329` T7-patchével. Egyetlen eltérés van, és az csak kontextus: a gyökér `package.json`-ban a T6 `runner` scriptje kontextussorként megjelenik. Kódváltozás a jóváhagyás óta nincs.
- **Gyökér `package.json`:** a feloldás helyes. A `runner` script (T6) megmaradt, a `dev` az api-t és a webet indítja (T7), és bekerült az `eslint-plugin-vue`.
- **`bun.lock`:** a T7 workspace-bejegyzései változatlanok. A felső szintű `source-map` 0.6.1-ről 0.8.0-ra vált (a `nitropack` `^0.8.0`-t kér). A `source-map-support` a beágyazott `source-map-support/source-map@0.6.1` bejegyzést kapta, pontosan úgy, ahogy az eredeti T7-lockban volt. A `bun install --frozen-lockfile` változás nélkül fut le.
- **Futtatás:** `bun install --frozen-lockfile` OK. `bun test`: 1156 pass, 7 skip, 1 todo, 0 fail (40 fájl). `bun run lint` és `bun run typecheck`: exit 0.
- Új blokkoló probléma nincs. Az első review nem blokkoló javaslatai és a nyitott kérdésekre adott besorolásaim változatlanul érvényesek.

VERDICT: APPROVE

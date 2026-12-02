# 0016 – Vue DOM-komponenstesztek a `bun test` alatt

**Státusz:** elfogadva (2026-12-02, architect, M1 tervezés; az ember a döntést az orchestratorra delegálta). Átdolgozva 2026-12-02-én a `docs/handoff/M1-plan-reviewer.md` (5. blokkoló, 9–10. javaslat) és a `docs/handoff/M1-plan-security.md` (K2, L8) alapján.

## Kontextus
- **`PROGRESS.md` (M0-T7 reviewer):** „M1 (az első Modalt használó feladat elé): Modal fókuszcsapda és háttér-görgetés tiltása; DOM komponenstesztek (happy-dom + `@vue/test-utils`), a statikus Modal/Tabs ellenőrzések cseréje.”
- **A webes tesztek ma:**
  - tiszta TS-függvények (`apps/web/utils`) unit tesztjei. Az `apps/web/test/pure-utils.test.ts` szerint a `utils/*.ts` csak `./` előtagú importot használhat;
  - a `.vue` fájlok forrásszövegére írt statikus ellenőrzések (regex).
  - A fókusz- és élőrégió-viselkedést DOM-ban senki nem látta (`pre-m1-hardening` reviewer).
- **A komponensek importjai:** a meglévő komponensek `~/utils/...` alakban importálnak (pl. `components/ui/Button.vue`), a composable-ok `#imports`-ot is használnak.
- **A Bun DOM-tesztelés:**
  - a dokumentáció a `@happy-dom/global-registrator` csomagot ajánlja, preloaddal vagy `[test] environment = "happy-dom"` beállítással [B1];
  - `.vue` fájlt a Bun nem tölt be natívan.
- **A „Kész” definíció a `bun test`-re épül.** Második tesztfuttató (vitest) külön konfigurációt, külön parancsot és külön CI-lépést jelentene.
- **Az M1 UI nem megbízható tartalmat jelenít meg** (importált system prompt, leírás, fájlnév; security K2).

## Opciók
1. **Vitest + `@nuxt/test-utils`.**
   - Teljes Nuxt-környezet, auto-importokkal.
   - Második tesztfuttató, új konfigurációs felület; a `bun test` mellé külön parancs kell. Elvetve.
2. **Csak a logika tesztje, DOM nélkül** (a mai állapot). A fókuszcsapda és a billentyűzetes viselkedés így nem igazolható. Elvetve.
3. **`bun test` + happy-dom + `@vue/test-utils` + egy Bun runtime plugin**, amely a `.vue` fájlokat a `vue/compiler-sfc`-vel fordítja. **Választva.**

## Döntés

### 1. Eszközök
- **Új dev-függőségek** az `apps/web`-ben, pontos verzióval:
  - `@happy-dom/global-registrator` és a hozzá tartozó `happy-dom` **≥ 20** (a régebbi verziók kódfuttatási sérülékenységei miatt; a 20-as főverzió alapból kikapcsolja a JS-kiértékelést);
  - `@vue/test-utils`.
  - A `vue/compiler-sfc` a `vue` csomag része, nem új függőség.
- **Advisory-ellenőrzés:** minden M1-ben felvett függőségnél (`yaml`, `fflate`, `diff`, happy-dom, `@vue/test-utils`) a felvevő feladat developer-handoffja rögzíti a sérülékenység-ellenőrzés eredményét (pl. `bun audit`, ha elérhető).

### 2. A `.vue` betöltő
- **Preload:** a gyökér `bunfig.toml` `[test] preload` egy fájlt tölt be (`apps/web/test/setup/vue-loader.ts`), amely `Bun.plugin`-nel egy `.vue` betöltőt regisztrál.
- **Fordítás:** a `vue/compiler-sfc` `parse` + `compileScript` (`inlineTemplate: true`) párosa; a TypeScriptet a Bun maga fordítja (`loader: 'ts'`). A stílusblokkok figyelmen kívül maradnak.
- **Alias:** a betöltő (és a webes `tsconfig.test.json` `paths`) a `~/` előtagot az `apps/web/` könyvtárra oldja fel, így a `~/utils/...` importok a tesztben is működnek.
- **`#imports` nem támogatott.** DOM-tesztelt komponens nem importálhat `#imports`-ból és nem használhat Nuxt auto-importot; a függőségeit kifejezetten importálja.

### 3. A DOM csak a DOM-tesztfájlokban él
- A happy-dom globálisait egy segédfüggvény (`withDom()`) regisztrálja `beforeAll`-ban, és `afterAll`-ban eltávolítja (`GlobalRegistrator.unregister()`).
- **Szivárgás-ellenőrzés a `withDom()`-ban:** az `afterAll` az `unregister` után maga ellenőrzi, hogy a `globalThis.document` és a `globalThis.window` `undefined`, és a `fetch`/`Request`/`Response` ugyanaz az objektum, mint a regisztrálás előtt. Ez fájlsorrendtől független.
- Nem a gyökér preloadban, hogy az api és a runner tesztjei ne kapjanak böngésző-globálisokat.

### 4. Hatókör és minta
- DOM-teszt olyan komponensre írható, amely a függőségeit kifejezetten importálja (a `components/ui/*` és az új M1 komponensek). A Nuxt auto-importált gyerekkomponenseket a teszt a `global.components`-ben regisztrálja.
- **API-hozzáférés:** a komponensek nem hívják közvetlenül az API-t. Az oldal (`pages/`) hívja a composable-t, amely injektált `ApiClient`-tel dolgozik. A komponens propokon kapja az adatot, és emitekkel jelez. A DOM-teszt így API nélkül, propokkal és emit-ellenőrzéssel fut. A mintát a T8 teremti meg.
- Oldal- és Nuxt-kontextusú teszt (`pages/`, `useState`, `navigateTo`) nincs, ez E2E (Playwright, MVP+).
- **Elnevezés:** `apps/web/test/dom/*.dom.test.ts`.
- **A statikus Modal- és Tabs-ellenőrzések** helyére valódi DOM-tesztek kerülnek: fókusz, Esc, Tab-ciklus, háttérkattintás, nyílbillentyűk.

### 5. Az `apps/web/utils` tisztasági szabálya (reviewer 5. blokkoló)
- A `utils/*.ts` továbbra sem importálhat Nuxtot, Vue-t vagy szerveroldali kódot. Az `./` előtagú importon kívül **csak egy rögzített allowlist** engedett:
  - a böngészőbiztos shared modulok: `@agent-studio/shared/model-id`, `/agents`, `/agent-md`, `/credentials`, `/providers`, `/text`, `/errors`;
  - a T10a-tól a `diff` csomag.
- A kliensoldali validáció **a shared sémákat használja**, nem másolatot.
- **Gazda:** a `pure-utils.test.ts` allowlistjét a T3 vezeti be (a shared modulokkal, előre felsorolva a később érkezőket is); a `diff`-et a T10a veszi fel. Más feladat nem módosítja.

### 6. Nem megbízható tartalom (security K2)
- Az `eslint.config.js`-ben `vue/no-v-html: 'error'`. Az `apps/web/**` alatt az `innerHTML`, `outerHTML` és `insertAdjacentHTML` tiltva (`no-restricted-properties` / `no-restricted-syntax`). Gazda: a T7.
- Az importált tartalmat (system prompt, leírás, egyéb frontmatter-mezők, fájlnév, diff) a UI csak szöveges interpolációval jeleníti meg (`<pre>{{ … }}</pre>`), markdown-renderer nélkül. Új renderer-függőség csak új security-review-val vehető fel.

## Következmények
- A web komponensei valódi viselkedéssel tesztelhetők a meglévő `bun test` alatt, egyetlen paranccsal.
- **Kockázat (Bun-plugin):** a `.vue` betöltő saját kód. Egy SFC-fordító-frissítés elronthatja. A betöltőnek saját tesztje van: egy minimális SFC-t fordít és mountol, `~/` importtal.
- **Kockázat (happy-dom):** nem teljes böngésző (layout, `getBoundingClientRect`). Layout-függő viselkedést ne teszteljünk benne.
- **A pontos API-t** (`GlobalRegistrator.register`/`unregister`, `compileScript` opciók, `Bun.plugin` `onLoad`) a fejlesztő a hivatalos dokumentációból ellenőrzi.
- **SPEC-kiegészítés** (a `SPEC.md` 3. fejezetében `[ADR 0016]` jelöléssel): DOM-komponenstesztek happy-dommal a `bun test` alatt.

## Források
- [B1] Bun – DOM testing (happy-dom): https://bun.com/docs/test/dom

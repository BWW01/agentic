# 0016 – Vue DOM-komponenstesztek a `bun test` alatt

**Státusz:** elfogadva (2026-12-02, architect, M1 tervezés; az ember a döntést az orchestratorra delegálta)

## Kontextus
- **`PROGRESS.md` (M0-T7 reviewer):** „M1 (az első Modalt használó feladat elé): Modal fókuszcsapda és háttér-görgetés tiltása; DOM komponenstesztek (happy-dom + `@vue/test-utils`), a statikus Modal/Tabs ellenőrzések cseréje.”
- **A webes tesztek ma:**
  - tiszta TS-függvények (`apps/web/utils`) unit tesztjei;
  - a `.vue` fájlok forrásszövegére írt statikus ellenőrzések (regex).
  - A fókusz- és élőrégió-viselkedést DOM-ban senki nem látta (`pre-m1-hardening` reviewer).
- **A Bun DOM-tesztelés:**
  - a dokumentáció a `@happy-dom/global-registrator` csomagot ajánlja, preloaddal vagy `[test] environment = "happy-dom"` beállítással [B1];
  - `.vue` fájlt a Bun nem tölt be natívan.
- **A „Kész” definíció a `bun test`-re épül.** Második tesztfuttató (vitest) külön konfigurációt, külön parancsot és külön CI-lépést jelentene.

## Opciók
1. **Vitest + `@nuxt/test-utils`.**
   - Teljes Nuxt-környezet, auto-importokkal.
   - Második tesztfuttató, új konfigurációs felület; a `bun test` mellé külön parancs kell. Elvetve.
2. **Csak a logika tesztje, DOM nélkül** (a mai állapot). A fókuszcsapda és a billentyűzetes viselkedés így nem igazolható. Elvetve.
3. **`bun test` + happy-dom + `@vue/test-utils` + egy Bun runtime plugin**, amely a `.vue` fájlokat a `vue/compiler-sfc`-vel fordítja. **Választva.**

## Döntés
- **Új dev-függőségek** az `apps/web`-ben: `@happy-dom/global-registrator`, `@vue/test-utils`. A `vue/compiler-sfc` a `vue` csomag része, nem új függőség.
- **`.vue` betöltő:**
  - preload: a gyökér `bunfig.toml` `[test] preload` egy fájlt tölt be (pl. `apps/web/test/setup/vue-loader.ts`), amely `Bun.plugin`-nel egy `.vue` betöltőt regisztrál;
  - a betöltő a `vue/compiler-sfc` `parse` + `compileScript` (`inlineTemplate: true`) párosát használja, a TypeScriptet a Bun maga fordítja (`loader: 'ts'`);
  - a stílusblokkokat figyelmen kívül hagyja.
- **A DOM csak a DOM-tesztfájlokban él:**
  - a happy-dom globálisait egy segédfüggvény (`withDom()`) regisztrálja `beforeAll`-ban, és `afterAll`-ban eltávolítja (`GlobalRegistrator.unregister()`);
  - nem a gyökér preloadban, hogy az api és a runner tesztjei (`fetch`, `Request`, `Response`) ne kapjanak böngésző-globálisokat;
  - a fejlesztő a teljes `bun test` futással igazolja, hogy nincs szivárgás.
- **Hatókör:**
  - DOM-teszt olyan komponensre írható, amely a függőségeit kifejezetten importálja (a `components/ui/*` és az új M1 komponensek);
  - a Nuxt auto-importált gyerekkomponenseket a teszt a `global.components`-ben regisztrálja;
  - oldal- és Nuxt-kontextusú teszt (`pages/`, `useState`, `navigateTo`) nincs, ez E2E (Playwright, MVP+).
- **Elnevezés:** `apps/web/test/dom/*.dom.test.ts`.
- **A statikus Modal- és Tabs-ellenőrzések** helyére valódi DOM-tesztek kerülnek: fókusz, Esc, Tab-ciklus, háttérkattintás, nyílbillentyűk.

## Következmények
- A web komponensei valódi viselkedéssel tesztelhetők a meglévő `bun test` alatt, egyetlen paranccsal.
- **Kockázat (Bun-plugin):** a `.vue` betöltő saját kód. Egy SFC-fordító-frissítés elronthatja. A betöltőnek saját tesztje van: egy minimális SFC-t fordít és mountol.
- **Kockázat (happy-dom):** nem teljes böngésző (layout, `getBoundingClientRect`). Layout-függő viselkedést ne teszteljünk benne.
- **A pontos API-t** (`GlobalRegistrator.register`/`unregister`, `compileScript` opciók, `Bun.plugin` `onLoad`) a fejlesztő a hivatalos dokumentációból ellenőrzi.

## Források
- [B1] Bun – DOM testing (happy-dom): https://bun.com/docs/test/dom

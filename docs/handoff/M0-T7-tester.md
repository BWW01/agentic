# M0-T7 – Web váz – tester handoff

## Összefoglaló
Minden T7 elfogadási feltétel teljesül. Hibát nem találtam; két alacsony súlyú megfigyelés lent. Új teszt: `apps/web/test/shell-config.test.ts` (~55 sor, statikus ellenőrzések, Nuxt-importok nélkül).

Ellenőrzőlista:
- ✅ Nuxt `^3.21.11`, `ssr: false`, `@nuxtjs/tailwindcss` (config + teszt).
- ✅ Dev proxy `/api` -> `http://localhost:3001`, prefix levágva: élő futás, `:3000/api/nope` az api 404 JSON-ját adja, ugyanaz mint `:3001/nope`.
- ✅ Dev szerver 127.0.0.1: `ss -ltnp` szerint `127.0.0.1:3000` és `127.0.0.1:3001`.
- ✅ Magyar layout, fejléc "AgentStudio", oldalsáv csak "Áttekintés" (`pages/` csak `index.vue`), `lang="hu"` a generált HTML-ben.
- ✅ 8 tipizált komponens; Modal: Esc + háttérkattintás (kód + a developer scratch-probája), Tabs: nyilak/Home/End, letiltott fül átugrása (util tesztek).
- ✅ `nuxi typecheck` a gyökér `typecheck` része (`bun run --workspaces`), ESLint a `.vue`-t is nézi.
- ✅ `bun run generate`: `.output/public/{index.html,200.html,404.html,_nuxt}`.
- ✅ Util unit tesztek megvannak; `bun test` nem tölt Nuxt fájlt (899 teszt, 0 fail).
- ✅ `bun run dev`: api 3001 és web 3000 együtt indul, leállítva.
- ✅ `bun test` (892 pass + 4 skip + 3 todo, majd +6 új), `bun run lint`, `bun run typecheck` zöld.

## Mit csináltam
- Végigfuttattam a fenti parancsokat a worktree-ben, Node nélkül (`bunx --bun`).
- `bun run dev`-et rövid ideig futtattam (hamis `DATABASE_URL`), `ss -ltnp` és curl a proxyra, majd leállt.
- Hozzáadtam: `apps/web/test/shell-config.test.ts`.
- A Modal/Tabs DOM-viselkedését nem futtattam újra böngészőben vagy happy-dom-mal; a developer repón kívüli probájára és a kód olvasására támaszkodom.
- Diff `bun.lock` és `docs/` nélkül: 1028 sor a fejlesztői ágon (1030 a megadott számmal egyezően ±2), plusz ~55 a tesztem.

## Nyitott kérdések / kockázatok
- Alacsony: a Modalnak nincs fókuszcsapdája és háttér-görgetés tiltása (a developer is jelezte; nem cél).
- Alacsony: a komponenseknek nincs repón belüli DOM-tesztje (a terv szerint M0-ban nem kötelező).
- Információ: a dev szerver a `node` nevű processzként jelenik meg `ss`-ben (a `bunx --bun` shim), ez nem hiba.

## Következő lépésnek
Reviewer / integrator. M1-ben komponensteszt (happy-dom + @vue/test-utils).

VERDICT: APPROVE

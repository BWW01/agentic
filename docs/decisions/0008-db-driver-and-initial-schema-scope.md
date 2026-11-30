# 0008 – DB driver, az első migráció tartalma és a migrációk futtatása

**Státusz:** elfogadva (2026-11-30, architect, M0 tervezés)

## Kontextus
Az M0 tartalma: "Drizzle séma + első migráció". Nyitott három kérdés:
1. Melyik Postgres drivert használjuk Bunon.
2. Az első migráció csak az M0-hoz kellő táblákat tartalmazza, vagy a teljes 4. fejezeti domain modellt.
3. Ki futtatja a migrációt `docker compose up` esetén.

A migrációs fájlok védettek (`**/migrations/**`), ezért minden migráció emberi jóváhagyást igényel. Node.js nincs telepítve, ezért a Node-shebangű CLI-ket (`drizzle-kit`, `eslint`, `nuxi`) `bunx --bun`-nal kell futtatni.

## Opciók
- Driver: `drizzle-orm/postgres-js` (a `postgres` csomag, érett, `LISTEN/NOTIFY` támogatással) vagy `drizzle-orm/bun-sql` (a hivatalos leírás RC buildeket telepít; https://orm.drizzle.team/docs/connect-bun-sql).
- Séma: (a) csak `runner_heartbeat` + `sessions`, (b) a teljes domain modell + ezek.
- Migráció: kézzel (`bun run db:migrate`) vagy automatikusan az api indulásakor.

## Döntés
- **Driver:** `postgres` (postgres.js) + `drizzle-orm/postgres-js`. Indok: stabil, Bunon működik, és az M3-ban kellő `LISTEN/NOTIFY` támogatott. A fejlesztő a pontos API-t a hivatalos dokumentációból ellenőrzi (https://orm.drizzle.team/docs/get-started-postgresql).
- **Séma:** a **teljes SPEC 4.1-es domain modell** (enumokkal) + `runner_heartbeat` (ADR 0005) + `sessions` (ADR 0007) bekerül az első migrációba. Indok: a SPEC az M0-ba teszi a "Drizzle séma" elkészítését, és így a későbbi mérföldkövekben kevesebb a védett fájlt érintő migráció. A jövőbeli eltérések additív migrációkkal kezelhetők.
- **Migráció futtatása:** programozott migrátorral (`drizzle-orm/postgres-js/migrator`), Bun scriptből (`bun run db:migrate`). Az `api` konténer induláskor lefuttatja (a futtatás idempotens), így a `docker compose up` önmagában elég. A hostról a `bun run db:migrate` ugyanazt csinálja.

## Következmények
- Az első migráció nagyobb (becslés szerint 250–400 sor SQL), de egyetlen, jól elkülönített, emberi jóváhagyású feladatban van.
- Ha a domain modell a későbbi mérföldkövekben pontosításra szorul (lásd a nyitott kérdéseket: `projects.slug`, globális beállítások tárolása), az új migráció lesz, ami szintén emberi jóváhagyást kér.
- A `drizzle-kit`-et `bunx --bun drizzle-kit ...` formában kell hívni.

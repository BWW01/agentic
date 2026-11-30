# 0006 – Tesztstratégia: a `bun test` élő Postgres nélkül is zöld

**Státusz:** elfogadva (2026-11-30, architect, M0 tervezés)

## Kontextus
A "Kész" definíció szerint minden feladat után zöldnek kell lennie a `bun test` parancsnak. A fejlesztői gépen jelenleg nincs elérhető Docker, így Postgres sincs. A SPEC 8.5 ugyanakkor integrációs teszteket kér "tesztadatbázissal". A Bun automatikusan betölti a gyökérben lévő `.env` fájlt, így a `DATABASE_URL` (a fejlesztői DB) a tesztekben is látszana.

## Opciók
1. Minden DB-s teszt kötelező, Docker nélkül a `bun test` piros. Ez most blokkolná a munkát.
2. In-memory Postgres-emuláció (pl. PGlite). Új, nem triviális függőség, és a viselkedése eltérhet a valódi PG16-tól (`SKIP LOCKED`, `LISTEN/NOTIFY`).
3. **Rétegzett tesztek:** a logikát interfészek (repository-k, parancsfuttató, óra) mögé tesszük, és unit tesztekkel fedjük le. A valódi DB-s integrációs tesztek csak akkor futnak, ha `TEST_DATABASE_URL` meg van adva, egyébként `describe.skipIf`-fel kimaradnak.

## Döntés
A 3. opció.
- A DB-s integrációs tesztek kizárólag a `TEST_DATABASE_URL` változót használják, **soha a `DATABASE_URL`-t**.
- A teszt-helper (`packages/db` testing modul) megtagadja a futást, és hibát dob, ha:
  - az adatbázis neve nem `_test` végződésű, vagy
  - a `TEST_DATABASE_URL` megegyezik a `DATABASE_URL`-lel.
  Ez védi a fejlesztői adatokat a truncate-tól.
- Kihagyás: `describe.skipIf(!process.env.TEST_DATABASE_URL)` (a Bun támogatja, https://bun.com/docs/test/writing-tests). Kihagyáskor egyetlen, jól látható konzolüzenet jelenik meg.
- Külön script: `bun run test:db`. Ez **hibával kilép**, ha nincs `TEST_DATABASE_URL`, így az integrációs futtatás nem lehet "csendben zöld".
- A compose `db` szolgáltatás init scriptje létrehozza az `agent_studio_test` adatbázist is.
- A unit tesztek nem függhetnek a `.env` tartalmától. Az env-sémákat explicit objektumokkal teszteljük.

## Következmények
- A Docker nélküli fejlesztés nem blokkolódik, a logika így is tesztelve van.
- Kockázat: a DB-s tesztek csendben kimaradhatnak. Ezért a reviewer és az integrator a handoffban jelzi, hogy futott-e a `test:db`. A mérföldkő lezárása előtt (és amint a Docker elérhető) a `bun run test:db` futtatása kötelező.
- CI-ban (ha később lesz) a `TEST_DATABASE_URL` mindig be lesz állítva.

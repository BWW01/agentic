# M0 T4 – API váz és `/health` – tester handoff

## Összefoglaló
A T4 elfogadási feltételei teljesülnek, blokkoló hiba nincs. Három kisebb észrevétel van (Low/Info), ezek nem akadályozzák a merge-et. Új teszt: `apps/api/test/health-edge.test.ts` (66 sor, 4 teszt). A diff `bun.lock` és `docs/` nélkül 1403 → 1469 sor (limit 1500). A DB-s integrációs teszt továbbra is kimarad (nincs `TEST_DATABASE_URL`, nincs Docker).

## Mit csináltam
Ellenőrzőlista:
- ✅ `createApp(deps)` factory, az `index.ts` csak drótoz. A valódi belépési pontot kézzel is futtattam.
- ✅ Env: hiányzó `DATABASE_URL`, `API_PORT=99999` és hibás URL (`notaurl-Sup3rS3cret`) → exit 1, a logban csak név, `code` és fix üzenet. Az érték (`Sup3rS3cret`) nem jelent meg.
- ✅ Hibaformátum: a 404 `NOT_FOUND` minden ismeretlen útvonalra és metódusra (`/nope`, `/health/`, `/HEALTH`, `POST` és `DELETE /health`, `OPTIONS /`). Zod-hiba → 400 `VALIDATION_ERROR` + `details` input nélkül. `throw 'sk-ant-…'`, `null`, `undefined`, `Error` → 500 `INTERNAL`, a válaszban se stack, se szöveg.
- ✅ A nem-`Error` dobott érték nem kerül a logba (a `sk-ant-` string sem), csak a `non-Error value thrown (string)` szöveg.
- ✅ `evaluateHealth` határok: pontosan 15 000 ms `ok`, 15 001 ms `stale`. Az életkor a DB órájából számolódik, az api-óra 6 órás eltolása nem változtat rajta (új teszt). Jövőbeli heartbeat (+1 nap, +1 óra) → `ageSeconds: 0`, `ok` (új teszt).
- ✅ Hibás tárolt `claude_auth` (string, szám, tömb, null, `{}`, ismeretlen státusz, e-mail az `authMethod`-ban, hiányzó `authMethod`, szám `loginExpiresAt`, nem ISO `checkedAt`) → `unknown`, semmi sem szivárog.
- ✅ 503 / 200: DB-hiba vagy időtúllépés → 503 `down`. Ha csak a heartbeat-lekérdezés hibás (pl. nem migrált tábla) → 503 `down`, nem 500 (új teszt). Minden más eset → 200 (`ok` vagy `degraded`). A `HEAD /health` is működik.
- ✅ A válaszban nincs e-mail, útvonal vagy env-érték (meglévő tesztek, plusz a kézi próba).
- ✅ Logolás: az URL az `url` mezőben van, fejléc nincs, a `?token=` redaktált (meglévő teszt). URL-be ágyazott jelszó az `err.message`-ben `[REDACTED]`.
- ✅ `msgPrefix` regresszió: a meglévő tesztek zöldek. A developer jelzése szerint a javítás visszaállításakor 3 teszt elbukik (nem ellenőriztem újra, mert az alkalmazáskódot nem módosíthatom).
- ✅ `bun test`: 856 pass / 4 skip / 3 todo / 0 fail. `bun run lint` és `bun run typecheck`: zöld.

Észrevételek (egyik sem blokkoló):
1. **Low – hibás JSON törzs → 500 `INTERNAL`.** Reprodukció: egy törzset olvasó útvonal (`await c.req.json()`) `{bad` bemenetre 500-at ad. Elvárt: 400 `VALIDATION_ERROR`. A T4-ben nincs ilyen útvonal, így nem elérhető. A T5 (`POST /auth/login`) előtt kezelni kell: a `SyntaxError` és a `HTTPException` 4xx leképezése. Az új teszt csak azt rögzíti, hogy a parser szövege nem szivárog, a 500-at nem rögzíti.
2. **Low – kozmetikai redakciós mellékhatás az env-üzenetben.** A `DATABASE_URL` fix üzenete (`expected postgres://[user[:password]@]host…`) a logban `postgres://[user[:[REDACTED]@]host…` alakban jelenik meg, mert a tartalomalapú URL-redakció ráillik. Titok nem szivárog, de az üzenet félrevezető. Javítás: a minta átfogalmazása (pl. `expected a postgres:// connection URL`).
3. **Info – az `err` logmezőben szerepel a stack (fájlútvonalakkal) és a nyers `err.message`.** Ez a szokásos hibalogolás, a válaszban nincs. A `message`-ben lévő e-mail-cím nem redaktálódik (az e-mail nem része a T1b redakciós szabályainak). Ha a „log nem tartalmazhat e-mailt” szigorú követelmény, külön döntés kell. Az `/health` DB-hibánál a pg hibaszövege kerül a logba.
4. **Info – a jövőbeli heartbeat `ok`.** Ha a runner olyan időt írna, amely előrébb jár a DB órájánál, az mindig `ok` marad. A T6-nak a `lastSeenAt`-et DB-oldali `now()`-val kell írnia (ADR 0005).

## Nyitott kérdések / kockázatok
- A fejlesztő handoffjában szereplő nyitott kérdések (backtick a `not_logged_in` szövegben, stale runner melletti `claudeAuth`, 4xx leképezés) emberi döntésre várnak, a tesztek nem blokkolnak miattuk.
- A Drizzle `timestamptz` → `Date` leképezést és a valódi SQL-t csak az integrációs teszt igazolná, ez Docker nélkül nem futott. A T3 után kötelező lefuttatni (`bun run test:db`).
- A diff 1469 sor, az integrator limitje 1500: a `PROGRESS.md` és a handoffok `docs/`-ban vannak, de a `bun.lock` (+16) beleszámít, ezért a tartalék kevesebb mint 15 sor. A reviewer javításai ezt átléphetik.

## Következő lépésnek
Reviewer és security-reviewer. A T5 előtt az 1. észrevételt (hibás JSON → 400) be kell építeni a tervbe. A 2. észrevétel opcionális egysoros javítás.

VERDICT: APPROVE

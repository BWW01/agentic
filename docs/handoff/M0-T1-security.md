# M0 T1 – Monorepo váz – security handoff

Branch: `feat/monorepo-scaffold` (diff: `git diff main...HEAD`)

## Összefoglaló
Nincs kritikus vagy magas súlyosságú találat. A `packages/shared` logger redakciója a terv listáját (`password`, `authorization`, `cookie`, `set-cookie`, `*_KEY`, `*_SECRET`, `*_HASH`, kis- és nagybetűtől függetlenül) teljesen lefedi. Egyetlen ponton fut, a kész JSON soron (`hooks.streamWrite`), ezért a child bindingokat, a serializerek kimenetét, az Error saját mezőit és a `toJSON` eredményét is redaktálja. Hibás vagy túl mélyen egymásba ágyazott sornál zártan hibázik (fail-closed). A legfontosabb hiányosság: a kulcslista szűk. Például a `POSTGRES_PASSWORD`, a `x-api-key`, a `token` és a `DATABASE_URL` (benne a jelszóval) kiszivárog. Ez T1-ben nem kihasználható, mert a loggert még semmi nem használja. A T4/T5 (api, fejlécek, env, DB-hibák) előtt viszont javítani kell. Az ismert korlátok (`msg`, camelCase, `sk-ant-` tartalomalapú redakció) az M0 T1-ben elfogadhatók, nem blokkolók.

## Mit csináltam
Átnéztem a diffet, a `logger.ts`-t, a teszteket, a `.gitignore`-t, a `bun.lock`-ot és a két korábbi handoffot. Egy scratchpad próbaszkripttel (a repón kívül) valós pino kimeneten ellenőriztem a kijátszási kísérleteket. Lefuttattam a `bun test`-et (102 pass) és a `bun audit`-ot (0 sérülékenység, 113 csomag).

### Logger redakció – ellenőrzött esetek
- **A terv listája:** teljes. Beágyazott objektum, tömb, child és child-of-child binding, call-site felülírás, `err` serializer saját mezői és `cause`, egyedi `serializers` kimenete, osztálypéldány `toJSON`-nal: mind `[REDACTED]`. A redakció a végső soron fut (a pino 10.4.0 `proto.js:243`: `stream.write(streamWriteHook ? streamWriteHook(s) : s)`), így a child logger `serializers`/`formatters` opciója sem kerüli meg. A `hooks` child szinten nem írható felül.
- **Fail-closed:** csonka vagy nem JSON sor esetén egy fix hibasor kerül a kimenetre. Ellenőriztem 100 000 és 1 000 000 mélységű beágyazással is: a `RangeError`-t a `try` elkapja, a sor eldobódik, nem szivárog (≈50 ms, illetve ≈210 ms).
- **Körkörös hivatkozás:** a pino (`safe-stable-stringify`) már `[Circular]`-ként szerializálja. A `redactSecrets` saját `WeakSet` védelme a közvetlen hívásokat védi. Végtelen ciklus vagy rekurzió nincs.
- **Nagy objektum:** 200 000 elemű tömb ≈155 ms (dupla stringify + parse). Ez DoS-vektor csak akkor, ha támadó által vezérelt nagy objektumot logolunk. M0-ban elfogadható.
- **Duplikált kulcsok:** azonos nevű kulcs mindkét előfordulása érzékeny, így a `JSON.parse` „utolsó nyer” viselkedése nem okoz szivárgást.
- **Error/Map/Set nem `err` kulcs alatt:** a pino `{}`-ként szerializálja, nem szivárog.

### Találatok

1. **Közepes – szűk kulcslista (előretekintő)** – `packages/shared/src/logger.ts:7-15`
   - A próbaszkriptben kiszivárgott: `POSTGRES_PASSWORD`, `db_password`, `token`, `access_token`, `secret`, `cookies`, `proxy-authorization`, `x-api-key` / `X-Api-Key` (az Anthropic API fejléce! `-key`, nem `_key`), `apiKey`, `api key`, `'API_KEY '` (záró szóköz), `DATABASE_URL` (`postgres://u:<jelszó>@h/db`).
   - Forgatókönyv: a T2/T4-ben egy `logger.error({ env })`, egy kérésfejléc-dump vagy egy DB-kapcsolati hiba (`connectionString`) logolása jelszót vagy API kulcsot ír a stdoutra vagy a konténerlogba.
   - Javítás (legkésőbb a T4 előtt, külön kis feladatban): a kulcsot normalizálni kell (kisbetű, a `-`, `_` és szóköz eltávolítása, trim), majd utótag alapján illeszteni: `key`, `secret`, `hash`, `password`, `passwd`, `token`, `authorization`, `cookie`, `session`. Emellett kell egy tartalomalapú szabály az URL-be ágyazott hitelesítő adatokra (`://user:pass@` → `://user:[REDACTED]@`). Mindkettőhöz teszt kell. Ehhez a terv listáját is bővíteni kell (vagy ADR-t írni). Ezért itt csak javaslat, nem blokkoló.

2. **Alacsony – szöveges mezők nincsenek redaktálva (ismert, dokumentált)** – `logger.ts:108-113` (JSDoc)
   - A `msg`, a `msgPrefix`, a `%j`/`%o` interpoláció (`log.info('cfg %j', { api_key })` → szivárog), valamint az `err.message` és az `err.stack` nincs redaktálva.
   - Forgatókönyv: egy `new Error(\`auth failed for ${key}\`)` vagy egy SDK-hibaüzenet, amely tartalmazza a kulcsot.
   - Értékelés: az M0-ban elfogadható, mert nincs még titkot kezelő kód. A tartalomalapú redakciónak (`sk-ant-[A-Za-z0-9_-]+`, URL-be ágyazott hitelesítő adatok) viszont **legkésőbb az API kulcs kezelése / runner + SDK integráció előtt** el kell készülnie. Ugyanaz a redaktor fusson a loggerben és a RunEventekben (SPEC 8.1), és a `streamWrite` a string értékeket is szűrje vele.

3. **Alacsony – a `__proto__` kulcs tartalma csendben eltűnik** – `logger.ts:55` (`out[key] = ...`)
   - Az `out['__proto__'] = obj` a prototípust állítja be, nem saját mezőt. Így a mező tartalma kimarad a kimenetből. Szivárgás és globális szennyezés nincs (a tester is ellenőrizte), de így egy mező elrejthető a logból.
   - Javítás: `Object.defineProperty(out, key, { value, enumerable: true, writable: true, configurable: true })` vagy `Object.create(null)` kimeneti objektum.

4. **Alacsony – a fail-closed sor túl szegényes** – `logger.ts:87-90`
   - Az eldobott sor helyén nincs `time`, `name` és `pid`, így nem lehet visszakeresni, honnan jött. Szerencsés lenne a `name`-et (a logger nevét, nem az eredeti sort) beletenni.

5. **Alacsony – egy dobó getter a hívóig propagál**
   - Egy `log.info({ get x() { throw … } })` hívás kivételt dob (ez a pino viselkedése). Biztonsági szempontból nem szivárgás, de egy logolás egy kérést 500-ra futtathat. Csak tájékoztatásul.

6. **Info – agent-konfiguráció változott** – `.claude/agents/integrator.md:18`
   - A diff-limit szabály módosult: a `bun.lock` nem számít bele. A developer handoff szerint ez emberi döntés. Az integrator vegye úgy, hogy az ember jóváhagyta (az M0 terv nyitott kérdései 1. pontja). Nem védett fájl, és a pathspec csak a gyökér `bun.lock`-ot zárja ki, ami rendben van.

### Egyéb ellenőrzött pontok
- **`.gitignore`:** a `node_modules`, a `.env` és a `.env.*` ignorálva, a `!.env.example` kivétel működik (`git check-ignore -v` ellenőrizve). Javaslat (alacsony): a `*.pem`, `*.key` és `credentials*.json` felvétele.
- **Titkok a repóban:** a `git grep` (`sk-ant`, privát kulcs fejléc, jelszó literál) csak dokumentációs említést talált. A tesztfixture-ök nyilvánvalóan hamisak (`fake-secret-for-tests-000`). Nincs `.env` a követett fájlok között.
- **Függőségek:** `pino` 10.4.0, `zod` 4.x, `eslint` 10, `@eslint/js`, `typescript-eslint` 8.74, `typescript` 6.0, `prettier` 3, `@types/bun`. Mind ismert, aktívan karbantartott csomag. A `bun audit` tiszta. A pino tranzitív függőségei (`thread-stream`, `real-require`) csak transport használatánál töltenek be kódot. Transportot nem használunk, maradjon is így, vagy legyen review-zva. Install scriptet futtató új csomag nincs.
- **Checklista 1–7 (titkos tárolás, auth mód elkülönítése, fájlrendszer, parancsfuttatás, SDK jogosultságok, API/WS session, CSRF, SQL):** a T1 nem tartalmaz ilyen kódot (nincs `apps/*`, DB, SDK, shell-hívás). Ellenőriztem, nem releváns. A Zod a hibaséma (`errorResponseSchema` strict, nem enged `stack` mezőt) révén jelen van, ez megfelelő.

## Nyitott kérdések / kockázatok
- Bővüljön-e a terv redakciós listája (1. találat)? Javaslom, igen, a T4 előtt. Ehhez az architect/ember döntése kell, mert eltér a terv szó szerinti listájától.
- A tartalomalapú redakció (`sk-ant-`, URL-be ágyazott hitelesítő adatok) mikor és hol készül el? Javaslom, hogy egy közös `packages/shared` redaktor legyen, amelyet a logger és a RunEvent-író is használ. Legkésőbb az API kulcs titkosított tárolásával egy feladatban.
- A logger M0-ban nem kap támadó által vezérelt nagy objektumot. Ha ez megváltozik (pl. kérés body logolása), méretkorlát kell.

## Következő lépésnek
- Integrator: a T1 biztonsági szempontból merge-elhető.
- Architect: a T4 előtt egy kis feladat (pl. `feat/logger-redaction-hardening`) az 1. és 3. találatra, tesztekkel. A tester `documented limitations` karakterizációs tesztjét frissíteni kell.
- A T2/T4 fejlesztők: env-et, kérésfejlécet, connection stringet egészben ne logoljatok, amíg az 1. találat nincs javítva.

VERDICT: APPROVE

# M0 T4 – API váz és `/health` – security handoff

Branch: `feat/api-health` (diff: `git diff main...feat/api-health`, HEAD `ce4e837`)

## Összefoglaló
Nincs kritikus vagy magas súlyosságú találat. A `/health` válasza és a hibaválaszok nem tartalmaznak stack trace-t, hibaszöveget, env-értéket, e-mailt vagy útvonalat. Az env-hiba csak a változó nevét, a Zod `code`-ot és fix üzenetet ír ki. A T1c security 2. találatát (`msgPrefix`) a javítás lezárja: valódi pino kimeneten ellenőriztem.

A legfontosabb találat (közepes): a `Bun.serve` `hostname` nélkül minden interfészen figyel (`*:3001`), nem csak a loopbacken. Próbával igazoltam, hogy a szerver a WSL `eth0` címén is elérhető. Ez a T4-ben csak a `/health` adatait teszi elérhetővé a LAN-ról. A T5-től viszont a teljes API-t (login, később a futtatás) elérhetővé tenné a Caddy localhost-korlátozása (SPEC 5.7) mellett. Javaslom ezen a branchen javítani (pár sor). Legkésőbb a T5-ben kötelező.

A második közepes találat a T5-öt érinti, a T4-ben nem elérhető. A hibás JSON törzs `SyntaxError`-ja 500-at ad, és az `error` szintű logba a törzs egy darabja kerül. Próbával: `{"password": hunter2fake}` → a logban `Unexpected identifier "hunter2fake"`. A T5 elfogadási feltételei közé kötelezően fel kell venni.

## Mit csináltam
- Elolvastam:
  - `CLAUDE.md`, `SPEC.md` 5.6, 5.7, 6., 7.5, 8., 10.;
  - `docs/plan/M0.md`: „Közös technikai keretek”, T4, T5, T9;
  - ADR 0005 és 0007;
  - a `PROGRESS.md` blokkolói;
  - `docs/handoff/M0-T1c-security.md`, `M0-T4-developer.md`, `M0-T4-tester.md`;
  - a teljes diffet;
  - a pino 10.4.0 `msgPrefix` kezelését (`lib/proto.js:68`, `167-168`; `lib/tools.js:66-77`).
- `bun test`: 856 pass / 4 skip / 3 todo / 0 fail.
- `bun audit`: csak a már ismert `esbuild` (moderate, a `drizzle-kit` dev-függősége, T1c 8.). A `hono@4.13.23`-ra nincs advisory, és nincs saját függősége.
- Próbaszkriptek (repón kívül, `/home/richrd/.claude/jobs/c407262a/tmp/t4`):
  1. `msgPrefix`: 9 hívás valódi pino-val. Esetek: `[%j] ` + `%s`, `repo-100%o `, a prefix végi `100%` és az `s %j` üzenet összeolvadása, egymásba ágyazott child prefixek (`[%s]` + `[%j]`), merge-objektum, nem string üzenet (`42`), `%s%j` prefix. Mind a 9 redaktált.
  2. `Bun.serve` alapértelmezett bindje: `ss -ltn` szerint `*:<port>`. A szerver a `172.28.x.x` (eth0) címen is válaszolt.
  3. Bun `JSON.parse` / `Request.json()` hibaszövege: idézi a törzs nem idézőjeles azonosítóját (`Unexpected identifier "hunter2"`, `"sk"`).
  4. Elérhetetlen DB (TCP-t elfogad, de nem válaszol) a valódi Drizzle repositoryval, 2000 párhuzamos `/health` kérés:
     - mind 503, 3,07 s alatt;
     - 10 TCP kapcsolat;
     - 2000 `warn` sor (átlag 334 B);
     - kb. +59 MB RSS;
     - a 4000 lekérdezés a postgres.js 30 s-os `connect_timeout`-jáig sorban áll.
  5. Az `onError` viselkedése:
     - hibás JSON → 500, és a logban a törzs tokenje;
     - `HTTPException(403)` → 500 + `error` log;
     - belső (nem kérésből származó) `ZodError` → 400 `VALIDATION_ERROR`, a belső üzenettel;
     - `unrecognized_keys` → a bemeneti kulcsnév visszaküldve.
- A teszteket titokszerű literálokra átnéztem: csak `synthetic-*` értékek vannak.

### Találatok

1. **Közepes – az api minden interfészen figyel** – `apps/api/src/index.ts:14-15`
   - A `Bun.serve({ port })` `hostname` nélkül `0.0.0.0`/`::`-ra köt (próbával igazolva). A SPEC 5.7 szerint az alkalmazás alapértelmezésként csak localhostról/VPN-ről érhető el. Ezt a Caddy biztosítja a `127.0.0.1:8080`-on, de a `bun run dev` és minden nem-Docker futtatás a 3001-es portot közvetlenül a hálózatra nyitja.
   - Forgatókönyv: ugyanazon a LAN-on (pl. nyilvános Wi-Fi, natív Linux/macOS host vagy WSL mirrored módban) egy támadó közvetlenül eléri az api-t. Ma a `/health`-et látja (bejelentkezési mód, lejárat, a runner jelenléte). A T5-től a login endpointot és a jövőbeli végpontokat is.
   - Javítás: `API_HOST` env (Zod, alapértelmezés `127.0.0.1`), `Bun.serve({ hostname: env.API_HOST, port })`, egy env-teszt, plusz a `.env.example` dokumentációja (T3). A T9 compose-ban az `api` konténer `API_HOST=0.0.0.0`-t kap (port nincs publikálva, védett fájl, emberi jóváhagyás).
   - Hol: javaslom ezen a branchen (kb. 10 sor). Ha a diffkeret nem engedi, a T5 elfogadási feltétele legyen, és a T5 nem merge-elhető nélküle.

2. **Közepes (T5-öt blokkoló, a T4-ben nem elérhető) – hibás JSON törzs: 500, és a törzs egy része a logba kerül** – `apps/api/src/middleware/error.ts:58`
   - A `c.req.json()` `SyntaxError`-ja az általános ágba esik. A logba `err.message` kerül, ami a Bun/JSC-nél idézi a törzs első nem idézőjeles azonosítóját. A tartalomalapú redakció ezt nem ismeri fel.
   - Forgatókönyv (T5): a felhasználó vagy egy kliens hibás JSON-t küld a `POST /auth/login`-ra (`{"password": hunter2fake}`), és a jelszó (vagy egy `sk-ant-` kulcs eleje) `error` szinten a logba kerül. A tester 1. észrevétele csak a 400/500 kódot nézte, a logot nem.
   - Javítás (T5): a törzs-parse hibája 400 `VALIDATION_ERROR` legyen, `err.message` logolása nélkül. Például a Hono `validator('json', …)` vagy egy saját `readJson` segédfüggvény, amely `SyntaxError`-nál fix hibát dob. Kell egy teszt, amely ellenőrzi, hogy a token sem a válaszban, sem a logban nincs. Ugyanitt kell:
     - `HTTPException` → a `err.status` alapján a SPEC-kód (403 a `csrf` middleware-ből, 413 a `bodyLimit`-ből), `err.message` nélkül a válaszban, és 4xx-nél ne `error` log legyen. Ma a CSRF-elutasítás 500 + `error` log: fail-closed, de bárki teleírhatja vele az error logot.
     - Törzsméret-korlát a loginra (Hono `bodyLimit` vagy `Bun.serve` `maxRequestBodySize`; a Bun alapértelmezése 128 MiB).

3. **Alacsony – minden `ZodError` 400-at ad, a belső validációk is** – `apps/api/src/middleware/error.ts:54`
   - Egy belső `.parse()` (DB-sor, konfiguráció) hibája 400 `VALIDATION_ERROR`-ként, a belső mezőnevekkel és üzenetekkel jut ki (próbával: egy belső séma `MASTER_KEY must be 32 bytes base64` üzenete a `details`-ben). Ez félrevezető, és a belső szerkezetet mutatja. Az `unrecognized_keys` a bemeneti kulcsnevet visszaküldi (csak a hívónak, nincs logolva).
   - Javítás (T5): csak a kérésvalidáció hibája legyen 400 (saját `RequestValidationError` wrapper vagy validator hook). Minden más `ZodError` legyen 500 `INTERNAL`.

4. **Alacsony – a `/health` hitelesítés nélkül adja ki a részletes állapotot** – `apps/api/src/health/evaluate.ts`, `routes/health.ts`
   - Az `authMethod`, a `loginExpiresAt`, a `checkedAt`, a `lastSeenAt` és az `ageSeconds` mutatja, milyen fiókkal és meddig van bejelentkezve a `claude` CLI, és mikor fut a runner (a felhasználó aktivitása).
   - Ez megfelel az ADR 0005-nek (whitelistelt mezők, hitelesítés nélküli `/health`), a Caddy mögött csak localhostról érhető el. Önmagában elfogadható. Az 1. találattal együtt viszont LAN-ról is látszik. DNS rebinding sem kizárt, mert nincs Host-ellenőrzés (lásd 9.).
   - Javaslat (döntés, nem javítás): a T5/T8-ban az architect döntsön, hogy hitelesítés nélkül csak az összesített és a checkenkénti `status` menjen ki, a részletek pedig sessionnel. A Docker healthchecknek csak a HTTP kód kell. Ezen a branchen nincs teendő.

5. **Alacsony – a tárolt `loginExpiresAt` szabad szöveg (≤ 64 karakter), és változtatás nélkül kimegy** – `apps/api/src/health/evaluate.ts:57`, `64`
   - A többi mező szigorú (`authMethod` regex, `checkedAt` ISO). A `loginExpiresAt` viszont bármilyen 64 karakteres stringet átenged a hitelesítés nélküli válaszba (pl. ha a runner hibásan e-mailt vagy útvonalat írna oda).
   - Javítás (T6-tal együtt): a T6 rögzítse a formátumot (ISO datetime vagy epoch), és itt `z.iso.datetime({ offset: true })` vagy szám legyen. Az eltérő alak → `null` vagy `unknown`.

6. **Alacsony – DoS: a hitelesítés nélküli `/health` kérésenként 2 DB-lekérdezést indít, és a timeout nem szakítja meg őket** – `apps/api/src/routes/health.ts:16-26`, `33-39`
   - A 3 s-os időkorlát a választ védi (próbával: 2000 kérés 3,07 s alatt 503). A `Promise.race` azonban nem állítja le a lekérdezéseket: azok a postgres.js poolban (max 10, közös az egész api-val) sorban állnak. Elérhetetlen hostnál a 30 s-os `connect_timeout`-ig, felépült kapcsolaton lógó lekérdezésnél (pl. lock egy migráció alatt) korlát nélkül, mert nincs `statement_timeout`.
   - Kérésenként egy `warn` sor (stackkel) is keletkezik, ez DB-kiesés alatt logárasztás.
   - Forgatókönyv: egy helyi (vagy az 1. találat miatt LAN-on lévő) kliens `/health`-et pörget, kiéheztetve a poolt a hitelesített végpontok elől, és megnövelve a memóriát és a logot.
   - Javítás (T9 vagy egy hardening feladat, nem blokkol):
     - single-flight + 1–2 s-os cache az eredményre;
     - `statement_timeout` a health-lekérdezésekre (vagy poolszinten);
     - állapotváltás-alapú vagy ritkított `warn` log (a developer 9. pontja).

7. **Alacsony – a teszt hibaüzenete valódi env-értéket írhat ki** – `apps/api/test/health-route.test.ts:109-112`
   - A `bun test` automatikusan betölti a gyökér `.env`-et. Ha ez a teszt elbukik, a `expect(text).not.toContain(value)` a valódi értéket (pl. `DATABASE_URL` jelszóval, később `SESSION_SECRET`, `MASTER_KEY`) kiírja a terminálba vagy a CI logba (CLAUDE.md: titok nem kerülhet logba).
   - Javítás (2 sor, ezen a branchen javasolt, nem blokkol): gyűjtsd a szivárgó változók *nevét*, és arra assertálj: `const leaked = Object.entries(process.env).filter(...).map(([n]) => n); expect(leaked).toEqual([]);`.

8. **Alacsony – nincs folyamatszintű `unhandledRejection`/`uncaughtException` kezelő** – `apps/api/src/index.ts`
   - A Bun a kezeletlen hibát nyersen (stack, forrásrészlet) a stderr-re írja, a pino redakcióját megkerülve. A T4 kódjában ilyen utat nem találtam (a `withTimeout` és a `Promise.all` minden elutasítást kezel).
   - Javítás (T5 vagy hardening): `process.on('unhandledRejection'|'uncaughtException')` → `log.fatal({ err })`, majd kilépés 1-es kóddal.

9. **Info – nincs Host-fejléc-ellenőrzés (DNS rebinding)**
   - Egy rebinding weboldal a felhasználó böngészőjéből olvashatja a `/health`-et (`127.0.0.1:3001` vagy `:8080`). A `SameSite=Strict` cookie (ADR 0007) miatt a hitelesített végpontok nem érintettek. A login brute force-ot a T5 rate limitje korlátozza. Javaslat a T5/T9-hez: Host-allowlist az api-ban vagy a Caddyben.

10. **Info – biztonsági fejlécek** (`X-Content-Type-Options: nosniff` stb.) nincsenek. JSON válaszoknál kis kockázat. A T9 Caddy konfigjában érdemes beállítani.

11. **Info – az env-üzenet kozmetikai redakciója** (tester 2.): egyetértek, titok nem szivárog. Opcionális átfogalmazás.

### Ellenőrzőlista 1–8 (és a megbízás pontjai)
- **1. Titkok:**
  - A válaszokban nincs stack, `err.message`, env-érték vagy DB URL. Ezt a tesztek és a próbák is igazolják.
  - A logban az `err` stackkel és üzenettel szerepel. Ez szokásos, a tartalomalapú redakció az URL-jelszót kezeli. A postgres.js kapcsolódási hibái nem tartalmaznak jelszót.
  - Az env-hiba csak a nevet, a `code`-ot és fix üzenetet írja ki, `reportInput` nincs, és nem `strictObject` (más env-nevek sem listázódnak).
  - `msgPrefix`: a T1c 2. találata **zárva** (9 próba, regressziós tesztek).
  - Kivételek: a 2. (T5) és a 7. találat.
- **2. Hitelesítési mód elkülönítése:** a diff nem indít folyamatot és nem kezel API kulcsot. Ellenőriztem.
- **3. Fájlrendszer:** a diff nem végez fájlműveletet. Ellenőriztem.
- **4. Parancsfuttatás:** nincs. A `dev` script fix argumentumokkal fut. Ellenőriztem.
- **5. Agent jogosultságok:** a diff nem érinti. Ellenőriztem.
- **6. API és WebSocket:**
  - Egyetlen végpont van, a `/health`, amely az ADR 0005/0007 szerint hitelesítés nélküli. Session és CSRF a T5-ben jön.
  - A T5 teendői: a 2. és a 3. találat, az 1. (ha itt nem javul), az ADR 0007 szerinti alapértelmezett tiltás, valamint hogy a nyers session/CSRF token ne kerüljön logba (T1c 3.).
  - `development: false` rendben: nincs Bun-hibaoldal.
  - Bind: 1. találat.
- **7. Bemenetek:** a `/health`-nek nincs bemenete. A tárolt `claude_auth` whitelist-sémán megy át (kivétel: 5.). Az SQL a `sql` template-tel és a Drizzle query builderrel készül, string-összefűzés nincs. Az env Zod-dal validált.
- **8. Függőségek:** a `hono@4.13.23` a SPEC 3. szerinti keretrendszer, aktívan karbantartott, nincs rá advisory, és nincs saját függősége. A `zod` és a `drizzle-orm` már a lockban volt. A `shared` → `@agent-studio/db/constants` subpath függőségmentes modul, így nem húzza be a DB-drivert a webbe. A `bun audit` csak a független `esbuild` találatot adja (T1c 8.).
- **`.env` betöltés:** a `bun --env-file=../../.env` a cwd-hez (`apps/api`) relatív, és kikapcsolja a cwd-beli automatikus betöltést. Az `index.test.ts` `--no-env-file`-lal és explicit env-vel futtatja a gyermekfolyamatot, így valódi titok nem jut el hozzá. Rendben.
- **Port:** az `API_PORT` validált (1–65535, alapértelmezés 3001). Rendben.

## Nyitott kérdések / kockázatok
- Az 1. találat ezen a branchen vagy a T5-ben javuljon? A diffkeret szűkös (a tester szerint kb. 30 sor tartalék). Javaslom itt, mert ~10 sor, és a T5 már LAN-ra nyitná a login endpointot.
- 4. találat: a `/health` részletei hitelesítés nélkül maradjanak-e (ADR 0005), vagy a T8-ban csak az összesített állapot legyen publikus? Architect döntés.
- A developer 3. pontja (stale runner mellett az utolsó `claudeAuth`): biztonsági szempontból rendben. A `checkedAt` jelzi az elavultságot.
- A developer 1. pontja (backtick a `not_logged_in` üzenetben): biztonsági szempontból semleges.

## Következő lépésnek
- Developer (opcionális, ezen a branchen): az 1. találat (`API_HOST`, alapértelmezés `127.0.0.1`) és a 7. találat (2 sor).
- Integrator: biztonsági szempontból merge-elhető. Védett fájl nem változott. Új külső függőség a `hono` (indokolt, SPEC 3.).
- Architect / T5 terv, **kötelező elfogadási feltételek**:
  - törzs-parse hiba → 400, `err.message` logolása nélkül; teszt arra, hogy a jelszó-token nincs a logban (2.);
  - `HTTPException` → SPEC-kód a `status` alapján, 4xx-nél nincs `error` log; törzsméret-korlát a loginon (2.);
  - csak a kérésvalidáció `ZodError`-ja adjon 400-at (3.);
  - `API_HOST` loopback alapértelmezéssel, ha itt nem készül el (1.);
  - folyamatszintű hibakezelő (8.);
  - Host-allowlist megfontolása (9.).
- T6: a `loginExpiresAt` formátumának rögzítése és szigorítása (5.).
- T9: `API_HOST=0.0.0.0` az `api` konténerben, port publikálása nélkül (1.); `/health` single-flight/cache és `statement_timeout` (6.); biztonsági fejlécek a Caddyben (10.).

Az eredeti értékelés verdiktje APPROVE volt.

## Újraellenőrzés (4a20f7a)
Ellenőriztem: `git show 4a20f7a`, `bun test` a `34ec0a7` HEAD-en (0 fail, 4 skip, 3 todo), és bind-próbát futtattam a valódi belépési ponttal (`--no-env-file`, explicit env).

- **1. találat (bind): zárva.**
  - Az `API_HOST` alapértelmezése `127.0.0.1`, és `hostname`-ként jut el a `Bun.serve`-hez (`apps/api/src/index.ts:15`).
  - Próba alapértelmezéssel: a `ss` szerint `127.0.0.1:<port>`, a loopbacken 503, az eth0 címen nem érhető el. `API_HOST=0.0.0.0` esetén mindkettőn elérhető, ahogy várható.
  - A validáció (`^[A-Za-z0-9.:-]{1,253}$`) elég szigorú. Kizárja a sémát, a userinfót (`@`), a `/`-t, a szóközt, a vezérlőkaraktereket és az üres értéket. IPv4-et, IPv6-ot (`::1`, `::`) és hostnevet enged.
  - Hibás értéknél (`http://evil@x/`, `evil host\n`, üres) a kilépési kód 1, és csak a név, `code: invalid_format` és fix üzenet jelenik meg; az érték nem. Ezt teszt is fedi (`env.test.ts`).
- **Info (új, nem blokkol):** egy formailag átengedett, de nem bindolható érték (pl. `999.1.1.1`) esetén a `Bun.serve` kivétele kezeletlenül, nyersen a stderr-re kerül (forrásrészlettel), nem a pinón át. Kilépési kód 1, fail-closed. A hostnév nem titok, a kimenetben nincs env-érték (ellenőriztem). Ez a 8. találat esete, azzal együtt javítandó (folyamatszintű hibakezelő vagy `try` a `Bun.serve` körül, fix üzenettel).
- **7. találat (teszt): zárva.** A `health-route.test.ts` most csak a szivárgó változók nevét assertálja (`toEqual([])`), így hiba esetén sem ír ki értéket.
- **Env-üzenet (tester 2.):** a `DATABASE_URL` üzenete most `expected a postgres:// connection URL`, a redaktor már nem csonkítja. Rendben.
- **Új kitettség:** nincs. A diff 4 fájl, +19/−10 sor. Új végpont, függőség, logmező vagy válaszmező nincs. A T9-ben az `api` konténernek `API_HOST=0.0.0.0` kell (port publikálása nélkül), és a `.env.example`-be (T3) is fel kell venni.
- A 2. (T5-öt blokkoló), 3., 4., 5., 6. és 8. találat továbbra is nyitott, a fenti ütemezéssel.

VERDICT: APPROVE

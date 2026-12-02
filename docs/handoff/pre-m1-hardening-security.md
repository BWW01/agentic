Átnézett commit: 8d95fa6a17a4d2f6fb8d2129c711252b4bbe9371

# pre-m1-hardening – security

Branch: `feat/pre-m1-hardening`. A kód HEAD-je `8d95fa6`. Az egyetlen későbbi commit, a `ca4b311`, csak a tester handoffját adja hozzá (docs).

## Összefoglaló
Nincs kritikus vagy magas súlyosságú találat. A lezárandó korábbi találatok állapota:

| Korábbi találat | Állapot |
|---|---|
| T9 L1 (500 + stackes log érvénytelen Host-ra) | **lezárva**. 403, logrekord nélkül, valódi `Bun.serve` ellen nyers sockettel ellenőrizve. A compose log-rotáció (védett fájl) továbbra is opcionális. |
| T9 I4 (loopback-döntés) | **megvalósítva, biztonságos**. Csak a pontos `127.0.0.1` és `::1` engedett; minden más írásmód 403. |
| T3 L1 (query paraméter felülírja a DB-t) | **részben**. A szó szerinti `database`/`db`/`user`/`options` le van zárva, de NUL-injektálással megkerülhető (új **L1**, alacsony). A szerveroldali `current_database()` ellenőrzés élő Postgresen is megfogja. |
| T3 L2 (host-string alapú azonos-DB felismerés) | **lezárva** (`_test` végű `DATABASE_URL` elutasítva) |
| T3 L3 (dekódolási eltérés, téves komment) | **lezárva** (komment javítva; a guard a szigorúbb, dekódolt olvasatot használja; szerveroldali háló) |
| T8 L1 (health poll timeout/abort nélkül) | **lezárva** (4 s timeout < 5 s intervallum, abort a `stop()`-ra, a signal eljut a `fetch`-ig) |

Új találatok: L1 és L2 (mindkettő alacsony), valamint I1–I4 (tájékoztató).

## Mit csináltam
A próbaszkriptek a repón kívül vannak: `/home/richrd/.claude/jobs/c407262a/tmp`.

### 1. Host middleware
Nyers socketes próba (`host-probe.ts`) a valódi `createApp` ellen VPN-only listával (`agentstudio.vpn`) `Bun.serve`-en, mellette egy echo szerverrel, amely megmutatja, mit ad át a Bun.

**200-at kap (szándékos):**
- `127.0.0.1`, `[::1]:3001`;
- `127.0.0.1:0`: ártalmatlan.

**403-at kap:**
- más loopback-írásmódok: `127.0.0.1.` (záró pont), `127.0.0.2`, `127.1`, `2130706433`, `0x7f.0.0.1`, `0177.0.0.1`, `127.000.000.001`, `[::ffff:127.0.0.1]`, `[::ffff:7f00:1]`, `[0:0:0:0:0:0:0:1]`, `::1` zárójel nélkül, `[::1%25lo]`;
- formailag hibás Host: üres Host; dupla Host mindkét sorrendben (a Bun `"a, b"`-ként adja át); `evil@127.0.0.1`, `127.0.0.1/x`, `127.0.0.1#evil`, `evil.example\@127.0.0.1`, `127.0.0.1:80@evil`;
- érvénytelen port: `localhost:99999`, `127.0.0.1:99999`;
- HTTP/1.0 Host nélkül, abszolút formával is (`http://0x7f000001/…`: a Bun ilyenkor `/health`-et ad át, nem normalizált URL-t);
- `CONNECT`.

**Megjegyzések:**
- 37 kérés után **0 logrekord**.
- A Bun az URL-t normalizálja (`127.1` → `http://127.0.0.1/…`), a Host fejlécet viszont nem, ezért a két ellenőrzés metszete a szigorúbb. A nem kanonikus alakok elutasítása biztonságos irány.
- A DNS rebinding nem tud IP-literál Hostot előállítani. A böngésző `127.0.0.1.`/`2130706433`-at `127.0.0.1`-re normalizálja, de az a valódi loopback origin, nem a támadóé.
- Cross-site POST a `127.0.0.1`-re: a `sameOriginOnly` hosztot és portot hasonlít, és a `Sec-Fetch-Site` alapján egy másik loopback-port is 403-at kap.
- A Caddy listája nem változott, a Caddy a Hostot továbbadja, ezért a Caddy mögött nem nyílik új út.

### 2. `db:migrate` hibaszöveg
- **Unit próba** (`migrate-probe.ts`). Vizsgált esetek:
  - ciklikus és 9 mély `cause`;
  - nem string `code` (number, `String` objektum, `toString`);
  - sortöréses, kisbetűs vagy szóközös `code`;
  - `AggregateError`, prototípusból öröklött `code`, Proxy;
  - `null`, `undefined`, szám.

  Az URL, a jelszó és a szerverüzenet egyik esetben sem jelent meg. Kivételek: I1 és I2.
- **Élő próba a scripttel** (`migrate-live.ts`, `--no-env-file`, hamis szerverek). Esetek:
  - zárt port;
  - NXDOMAIN;
  - szemét válasz, azonnali lezárás;
  - ErrorResponse jelszót tartalmazó `M`/`D` mezőkkel és furcsa vagy kisbetűs `C`-vel;
  - cleartext auth, majd 28P01;
  - ismeretlen auth;
  - `sslmode=require` + `N`;
  - érvénytelen URL és rossz percent-encoding.

  A kimenetben sehol nem szerepelt a jelszó, a user, a host vagy a szerver szövege.
- **Valódi Postgres 16** (eldobható konténer `127.0.0.1:55433`-on, utána leállítva):
  - rossz jelszó és nem létező user: `authentication failed … (28P01)`;
  - nem létező DB: `the database does not exist (3D000)`.

  Ezzel a tester függőben lévő pontja is teljesült.

### 3. Teszt-DB guard
Próbált URL-ek (`guard-probe.ts`):
- percent-kódolt kulcs (`%64atabase`), érték nélküli `?database`, vegyes kis- és nagybetű: **elutasítva**;
- `#?database=` (fragment), `database+=`, `;database=`: átmegy, de ártalmatlan. A fragmentet a postgres.js sem olvassa; a többi ismeretlen GUC, amire a szerver hibát ad;
- multihost (`h1,h2`, `%2C`), `%2Ftmp` host, `_tes%74`, 63 bájtnál hosszabb név (a szerver csonkol), `replication=`, `search_path=`: a guard átengedi. Egyik sem nevez meg nem-`_test` adatbázist úgy, hogy a `current_database()` háló ne fogná meg, és a `_test` végű dev DB tiltása az azonos-szerver/más-host esetet is lezárja.
- `?application_name=x%00database%00dev`: **átmegy**. Lásd L1, élő Postgresen igazolva.

### 4. Lint szabály
ESLint API-próba (`lint-probe.ts`) a `routes/auth.ts` útvonalán:
- **jelez:** `c.req.json()`, `c?.req?.json()`, `c.req.raw.body`;
- **nem jelez:** lásd L2.

A `no-floating-promises` minden szerveroldali TS fájlt lefed (`git ls-files` alapján nincs kimaradó). Csak a Nuxt-kontextusú web fájlok kimaradása indokolt.

### 5. UI
- A `/login` sávja és a mezőhiba kizárólag rögzített magyar szövegeket jelenít meg (`SERVER_UNREACHABLE_MESSAGE`, `loginErrorMessage`).
- Az `ApiError` szerverüzenete sehol nem renderelődik. Az api-kliens a hálózati hibát rögzített `Network error`-ra cseréli.
- Az unreachable állapot nem változtat az auth döntésen (marad `anonymous`).
- A signal a `fetch`-ig eljut, így a body olvasását is megszakítja.

### 6. Egyéb ellenőrzések
- A változott tesztfájlok `bun --no-env-file test` alatt: 245 pass, 0 fail.
- Új függőség nincs. Védett fájl nem változott.
- A `dev-setup.md` `\password`-tanácsa helyes: a psql a hash-t kliensoldalon számolja, ezért a jelszó nem kerül a shell historyba és a szerverlogba sem.

### Találatok

**L1 – alacsony – a teszt-DB guard query-param tiltása NUL-injektálással megkerülhető**
- Hely: `packages/db/src/testing.ts:45` és `:72`. Csak a kulcsokat nézi, a dekódolt értékeket nem; az `assertDatabaseUrl` (`client.ts`) a nyers stringben keres vezérlőkaraktert, a `%00`-t nem.
- Kihasználás:
  - `TEST_DATABASE_URL=postgres://…/dev_probe_test?application_name=x%00database%00dev_probe` átmegy a guardon.
  - A postgres.js a dekódolt értéket NUL-lal együtt írja a startup csomagba, a szerver ezt `application_name=x`, `database=dev_probe` párokként olvassa, és a későbbi `database` nyer.
  - Élő Postgresen a kapcsolat a `dev_probe`-hoz jött létre. A `createTestDb` `current_database()` ellenőrzése a migrálás és a `TRUNCATE` előtt megállította, és a dev DB-ben nem jött létre tábla.
  - A T3 L1 kliensoldali javítása tehát kijátszható, a háló viszont tart. Nem blokkoló.
- Javítás:
  - utasítsd el, ha bármely dekódolt query-kulcs vagy -érték `\0`-t (vagy bármilyen vezérlőkaraktert) tartalmaz;
  - még jobb: query-név allowlist (pl. `sslmode`, `sslrootcert`, `application_name`, `connect_timeout`) tiltólista helyett;
  - érdemes ugyanezt az `assertDatabaseUrl`-be is betenni (dekódolt search params), plusz unit teszt a `%00`-ra.

**L2 – alacsony – a body-olvasási lint szabály szintaktikusan szűk**
- Hely: `eslint.config.js:87-92`.
- Kihasználás: nem jelez a következőkre:
  - `const { req } = c; req.json()`, `({ req }: Context) => req.json()`, `const r = c.req; r.text()`;
  - `c.req['json']()`, `c['req'].json()`;
  - `(c.req as …).json()`, `c.req!.json()`, `Reflect.get(c.req, 'json')`;
  - a `hono/validator` `validator('json', …)`, illetve a `@hono/zod-validator`, amely a Hono+Zod stack mellett kézenfekvő.

  Ilyenkor a 415-ös ellenőrzés és a rögzített JSON-hibaszöveg kimarad. A `loggableError` (SyntaxError-szöveg nem kerül logba), a globális `bodyLimit`, a `sameOriginOnly` és a `SameSite=Strict` megmarad, ezért ez guardrail-gyengeség, nem rés. Szándékos megkerülés ellen a code review véd.
- Javítás:
  - `no-restricted-imports` a `hono/validator`-ra és a `@hono/zod-validator`-ra;
  - további szelektorok: `VariableDeclarator[init.property.name='req']`, `ObjectPattern > Property[key.name='req']`, `MemberExpression[computed=true][property.value=/^(json|…)$/]`;
  - a `files` kiterjesztése `apps/api/src/**`-ra (a `middleware/error.ts` kivételével), hogy egy `auth/` vagy `health/` alá került handler is lefedett legyen.

**I1 – tájékoztató – a DB szerver által küldött SQLSTATE megjelenik**
- Hely: `packages/db/src/migrate.ts:68`.
- A `C` mező, ha illeszkedik a regexre, legfeljebb 40 karakter `[A-Z0-9_]` lehet. Egy rosszindulatú szerver így korlátozott nagybetűs szöveget írhat a kimenetbe (próba: `database error (ZZ_LEAK)`).
- Klienstitkot nem tartalmazhat: a postgres.js `code` mezői konstansok vagy a szerver SQLSTATE-jei. Elfogadható.
- Opcionális szigorítás: a 5 karakteres SQLSTATE-ágon kívül csak a táblában szereplő nem-SQLSTATE kódokat írd ki.

**I2 – tájékoztató – a `describeMigrationError` maga is dobhat**
- Hely: `migrate.ts:71-79`, a `catch` ágban hívva a `:104`-en.
- Ha egy hibaobjektum `code` vagy `cause` gettere dob, a kivétel a `catch`-ből kiszabadul, és a Bun kiírja az új hiba szövegét és stackjét.
- Könyvtári hibáknál ez nem fordul elő (mesterséges eset).
- Opcionális: `try { … } catch { return 'unexpected error (no error code)'; }` az `errorCodeOf` köré.

**I3 – tájékoztató – `db:migrate` lógás**
- Szemét választ adó, azonnal záró, `sslmode=require`-re `N`-t adó vagy ismeretlen auth-ot kérő szervernél a script 20 s alatt nem állt le (a probe ölte meg). Ismeretlen authnál a postgres.js `Postgres.js : Unknown Auth: 7`-et ír a konzolra (titok nélkül).
- Nem ennek a diffnek a hibája.
- Opcionális: `connectTimeoutSeconds` a `runMigrations`-ben.

**I4 – tájékoztató – abszolút formájú target**
- Abszolút formájú target + `Host: 127.0.0.1` közvetlenül az api-n 200 (T9 I1, változatlan). Böngészőből nem küldhető.

## Nyitott kérdések / kockázatok
- A védett fájlok elavult kommentjei (`docker-compose.yml:48`, `.env.example:33-34`) és a compose log-rotáció emberi döntést igényelnek. A developer jelezte; biztonsági hatásuk nincs.
- Az L1 javításáig a teszt-DB védelme a NUL-os esetben egyetlen rétegen (a szerveroldali `current_database()` ellenőrzésen) múlik. Ez a réteg minden `createTestDb`-hívásnál és minden `truncate` előtt lefut.

## Következő lépésnek
- **Developer (nem blokkoló, követő commit vagy M1 eleje):**
  - L1: NUL/vezérlőkarakter tiltása a dekódolt query-ben, lehetőleg allowlisttel, unit teszttel;
  - L2: `no-restricted-imports` és a bővebb szelektorok;
  - I2, I3: opcionális.
- **Integrator:** biztonsági szempontból merge-elhető, ha a reviewer is APPROVE. Az L1 és az L2 kerüljön a `PROGRESS.md` követő listájára.

VERDICT: APPROVE

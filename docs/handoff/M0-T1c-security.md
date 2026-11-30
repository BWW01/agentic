# M0 T1c – Redakciós utómunka – security handoff

Branch: `feat/redaction-followups` (diff: `git diff main...feat/redaction-followups`, HEAD `7e9d77a`)

## Összefoglaló
Nincs kritikus vagy magas súlyosságú találat. A T1b security review javítandó pontjai közül az 1. (`sk-ant-` lookbehind), az 5. (`%j`/`%o` formázó argumentumok) és a 8. (kulcs-cache) zárva. A 3. (származtatott kulcsnevek) a T1c terv listájára zárva, de a T1b 3. pontjában szereplő `authHeader` még mindig szivárog, és ugyanez a hibaosztály más alakban is megmaradt (`MASTER_KEY_V2`, `tokenValue`, lásd 1. találat). Regresszió nincs: 400 000 véletlen kulcsnéven összevetettem a `main` és a branch besorolását, és egyetlen olyan kulcs sincs, amelyet a `main` redaktált, a branch pedig nem. ReDoS-t és szuper-lineáris futásidőt nem találtam, a cache memóriája korlátos. A tesztekben nincs valódinak látszó titok.

A maradék rések egyike sem blokkolja a T4-et (HTTP kérésnaplózás, env-validációs hibák). Feltétel, hogy a T4 betartsa a „Következő lépésnek” részben leírt szabályokat. Az 1. találatot legkésőbb az M3 előtt javítani kell, a 2. olcsó, és mehet a T4-gyel.

## Mit csináltam
- Elolvastam: `CLAUDE.md`, `docs/plan/M0.md` T1c szakasz, `PROGRESS.md` blokkolók, `docs/handoff/M0-T1b-security.md`, `M0-T1c-developer.md`, `M0-T1c-tester.md`, a teljes `redact.ts` és `logger.ts`.
- A pino 10.4.0 forrásából ellenőriztem: `lib/tools.js` `genLog`/`LOG` (az üzenet indexe, `msgPrefix`), `lib/levels.js` `setLevel` (a hook a child és a custom level metódusokra is rákerül), `lib/proto.js` `child`/`write` (bindings, serializerek, `streamWrite`), `quick-format-unescaped@4.0.4` (placeholder-fogyasztás). A `textArgIndexes` számlálása megegyezik a qfu-éval (`%%`, ismeretlen `%x`, korai `break` a `null`/`undefined` argumentumnál, string végi `%`).
- Próbaszkriptek (repón kívül, `/home/richrd/.claude/jobs/c407262a/tmp`):
  - ~110 kulcsnév besorolása;
  - 24 logger-hívás a valós pino kimeneten (merge-objektum, `err` + `cause` + saját mezők, child bindings, child serializer, child `customLevels`, child `level`, `msgPrefix`, `%s`/`%d`/`%j`/`%%`, `null`/`undefined` első argumentum, `toJSON`, Zod 4 env-hiba, req-szerű objektum);
  - időmérés 1M karakteres adverzális kulcsokkal és formázó stringekkel;
  - differenciális összevetés a `main` és a branch között.
- `bun test`: 786 pass / 3 todo / 0 fail. `bun run lint` és `bun run typecheck`: zöld. Új függőség nincs.

### A T1b találatok állapota
- **1. (`sk-ant-` lookbehind): zárva.** `Bearer%20sk-ant-…`, `key%3Dsk-ant-…`, `Bearersk-ant-…` és a JSON-szövegben escape-elt `\nsk-ant-…` is redaktálódik (próba és teszt). A regex (`/sk-ant-[A-Za-z0-9_-]+/g`) lineáris. 1M karakteres `sk-ant-` ismétlésre 3–6 ms.
- **3. (származtatott kulcsnevek): részben zárva.** A terv mind a 9 nevét és a T1b listájának többségét redaktálja (`newPasswordRepeat`, `API_KEY:`, `apiKeyEncrypted`, `api_key_ciphertext`, `Cookie2`, `apiKeyValue`). A T1b listáján szereplő `authHeader` viszont továbbra is szivárog, lásd az 1. találatot. A `*tokens`/`commithash` kivételek a „tartalmazza” szabály után futnak, kivétel nélkül (rendben).
- **5. (formázó argumentumok): a terv szerinti része zárva.** `%j`/`%o`/`%O` redaktált, és ugyanígy viselkedik child loggeren, custom levelen, `null`/`undefined` merge-slottal és objektum-üzenettel is. A `%s` kivétel a pino viselkedéséhez igazodik: `String()` egy plain objektumra és objektumtömbre `[object Object]`-et ad, Errorra `Error: msg`-et. A szabad szöveg az M3 feladata. Új rés: `msgPrefix` (2. találat).
- **8. (kulcs-cache memória): zárva.** 256 karakter felett nincs cache-elés. Legrosszabb esetben 4096 × 256 UTF-16 karakter, kb. 2 MB. A cache-mérgezés továbbra sem lehetséges, a túlcsordulás ürítése csak a teljesítményt érinti.

### Kijátszási kísérletek a logger útvonalán (mind redaktált)
- Merge-objektum, `err` saját mezői (`apiKey`, `config.headers.Authorization`) és `cause` lánc.
- Child `bindings` (beágyazott `apiKey` is), child `serializers`, `toJSON` a merge-objektumban, duplikált kulcs (a sor újraszerializálódik).
- Req-szerű objektum (`method`+`headers`+`socket` → pino `mapHttpRequest`): az `authorization`, a `cookie` és az `url` query `password` paramétere is.
- A `redactLogArgs` nem dob: a szerializálás `try`-ban fut, a körkörös argumentum és a BigInt `[REDACTED]` lesz.

### Teljesítmény és DoS
1M karakteres kulcsok mind ≤ 60 ms-on belül: `passwor` ismétlés, `key` ismétlés, `Pass` ismétlés, számjegyek, írásjelek, `b64` ismétlés, `tokens` ismétlés, elválasztók, NFKC-táguló `U+FDFA`, kombináló jelek, `​`. Az időmérés lineáris. A `SENSITIVE_WORD_RE` rövid literálok alternációja, pozíciónként konstans költséggel. A `stripKeyDecorations` kézi ciklus.
A formázó string feldolgozása is lineáris: 1M karakteres `%s`/`%%` 1–73 ms. 500k `%j` argumentum 268 ms, ami arányos a munkával. A logolt adatot a fejlesztő adja, nem a támadó.

### Tesztadatok
A diff tesztjeiben csak nyilvánvalóan hamis értékek vannak (`fake-pw-000`, `fake-pw-qa-000`, `sk-ant-FAKEfake123`, `sk-ant-fake`, `synthetic-secret-value-123`). Valódi kulcsformátum vagy nagy entrópiájú string nincs bennük.

### Találatok

1. **Közepes – nem erős szóból származtatott nevek, köztük a T1b 3. pontjának le nem zárt `authHeader` eleme** – `packages/shared/src/redact.ts:51-61` (`SENSITIVE_WORDS`), `200-209` (`stripKeyDecorations`), `213-229` (`classifyKey`)
   - Próbával nem redaktált:
     - `authHeader`, `auth_header`, `basicAuthHeader`, `authValue`;
     - `MASTER_KEY_V2`, `MASTER_KEY_OLD`, `MASTER_KEY_NEW`, `MASTER_KEY_PREVIOUS`, `ENCRYPTION_KEY_PRIMARY`;
     - `SESSION_TOKEN_V2`, `api_token_v2`, `token_v2`, `tokenValue`, `bearerValue`, `JWT_V2`, `accessToken2fa`;
     - `keyMaterial`, `signing_key_hex_v2`, `master_key_b64_enc` (két minősítő), `dbPassHex`, `smtp_pass_old`.
   - A tester ezt alacsonynak értékelte. Én azért sorolom közepesbe, mert ugyanaz a hibaosztály, mint a T1b közepes 3. pontja, és egy eleme (`authHeader`) szó szerint azon a listán volt.
   - Forgatókönyv: az M3-ban a `MASTER_KEY` rotációja (`MASTER_KEY_OLD`/`_V2`) vagy egy auth middleware `log.debug({ authHeader })` hívása a teljes kulcsot vagy Bearer tokent írja a logba.
   - A T4-et nem blokkolja: a T4 env-hibái a változó nevét írják ki, az értékét nem (terv), a valós HTTP fejlécnevek (`authorization`, `cookie`, `x-api-key`, `x-*-token`) pedig redaktálódnak. A T5 cookie-alapú auth, `Authorization` fejlécet nem használ.
   - Javítás, legkésőbb az M3 előtt (javaslom a T5-tel vagy egy külön kis feladatban): a dekoráció-levágás iteratív legyen, és vágjon le semleges záró szavakat is (`value`, `header`, `v<szám>`, `old`, `new`, `prev`/`previous`, `current`, `primary`, `secondary`, `backup`, `confirm`/`confirmation`, `repeat`, `plain`, `text`, `str`/`string`, `data`, `material`, `input`), valamint több minősítőt egymás után. A `tokens`-számlálók maradnak (`tokenCount`, `tokenUsage` nem `token` utótagú). A három `test.todo` ezzel valódi tesztre váltható.

2. **Alacsony – a `msgPrefix` elcsúsztatja a placeholder-számlálást** – `packages/shared/src/logger.ts:98-108`, `127-129`
   - A pino a `child(…, { msgPrefix })` prefixét formázás előtt az üzenet elé fűzi (`tools.js:66-77`), a `textArgIndexes` viszont csak az üzenetet nézi. Próbával: `log.child({}, { msgPrefix: '[%j] ' }).info('call %s', { password })` kimenete `"msg":"[{\"password\":\"FAKE-SECRET-123\"}] call %s"`. Ugyanígy, ha a prefixbe adat kerül `%`-kal (pl. `repo-100%o`).
   - Forgatókönyv: az M3-ban a runner futásonként child loggert hoz létre, a prefixben a task vagy a repo nevével. Ha a név `%j`-t vagy `%o`-t tartalmaz, a `%s`-sel logolt objektum redakció nélkül kerül a `msg`-be.
   - Javítás (pár sor, mehet a T4-gyel): a hookban a `this.msgPrefix`-et is figyelembe kell venni: `redactLogArgs(args, this.msgPrefix)`, és a `textArgIndexes(prefix + msg)`. Egyszerűbb fail-closed alternatíva: ha a prefix `%`-ot tartalmaz, ne legyen `%s` kivétel. Teszt a fenti esetre.

3. **Alacsony – rövidítések és munkamenet-azonosítók** – `redact.ts:21-42`
   - Nem érzékeny: `pw`, `dbPw`, `adminPw`, `creds`, `dbCreds`, `csrf`, `_csrf`, `as_csrf`, `sid`, `connect.sid`, `otp`, `totp`, `pin`. A T1b 4. pontja (`SMTPPASS`, `DBPASS`, `PGPASS`) változatlan.
   - Forgatókönyv (T5): ha a session tokent `sid` néven, a CSRF tokent `csrf` néven logolják, a token a logba kerül. A CSRF token kis hatású. A session token logból munkamenet-átvételt tesz lehetővé.
   - Javítás: egy pontos egyezésű lista (`pw`, `creds`, `csrf`, `xsrf`, `sid`, `connectsid`, `otp`, `totp`, `smtppass`, `dbpass`, `pgpass`) és a `pw`/`creds` utótag. Addig a T5 reviewer ellenőrizze, hogy a nyers token sehol nem kerül logba ilyen néven.

4. **Alacsony – URL query-paraméterek URL-kulcson kívül és szabad szövegben** – `redact.ts:106`, `246-248`, `356-361`
   - Ha a kulcs nem `*url`/`*uri`/`*dsn` (pl. `path`, `href`, `redirect`, `location`, `DATABASE_URL_OLD`, `database_url_v2`), vagy az URL `%s`-sel/template stringgel kerül a `msg`-be, akkor csak a userinfo-jelszó redaktálódik. A `?access_token=…` és a `?sslpassword=…` megmarad (próbával: `"path":"/cb?access_token=t1"`, `"msg":"fetch https://u:[REDACTED]@h/x?access_token=…"`).
   - Forgatókönyv (T4): egy kérésnaplózó, amely a teljes URL-t a `msg`-be vagy `path` mezőbe írja, egy query-ben érkező tokent naplóz.
   - Javítás: az M3 szabad szöveges mintáival együtt (`PROGRESS.md` blokkolók). A T4-hez elég a szabály: a kérés URL-je `url` mezőbe kerüljön, ne a `msg`-be és ne `path`-ba.

5. **Info – az objektumkulcsok nem kapnak tartalomalapú redakciót**
   - A `{ ['sk-ant-…']: 1 }` kulcs változatlan. Dokumentált (`redact.ts:398`). Csak akkor gond, ha titok a map kulcsa. Javítás nem szükséges, az M3 RunEvent-redaktornál érdemes újra megnézni.

6. **Info – kódolt vagy nagybetűs `sk-ant-`, `base64url` minősítő**
   - A `SK-ANT-…`, az `sk%2Dant-…`, a Unicode kötőjeles alak és a `keyBase64url` nem redaktálódik. Egyetértek a testerrel: a valódi kulcs kisbetűs ASCII, és az `encodeURIComponent` nem kódolja a `-`-t. A `base64url`/`b64url` felvétele olcsó, az 1. javítással együtt mehet.

7. **Info – `needsMetadata` célstreamek**
   - A pino a `write`-ban a redakció előtti `obj`/`msg`-t a `stream.lastObj`/`lastMsg`-be teszi, ha a cél `needsMetadata` (pl. `pino.multistream`). A sorban maga a redaktált string megy át. Ha a `destination` opciót valaha egyedi metaadat-olvasó streammel használják, az a nyers adatot látja. Javítás most nem kell. Szabály: csak a kiírt sort feldolgozó célt adjunk át.

8. **Info – `bun audit`: 1 közepes sérülékenység (`esbuild` ≤ 0.24.2, a `drizzle-kit` dev-függősége)**
   - Nem ennek a diffnek a része, és csak a fejlesztői szervert érinti, amit nem használunk. A T3/T9 ellenőrizze.

### Ellenőrzőlista 1–8
- **1. Titkok:** a redakció a fentiek szerint működik, és a tesztek fedik. A titkosított tárolás nem része ennek a diffnek. Tesztben, fixture-ben és commitban nincs valódi titok (ellenőriztem).
- **2. Auth mód elkülönítése:** a diff nem érinti, ellenőriztem.
- **3. Fájlrendszer:** a diff nem érinti, ellenőriztem.
- **4. Parancsfuttatás:** a diff nem érinti, ellenőriztem.
- **5. Agent jogosultságok:** a diff nem érinti, ellenőriztem.
- **6. API/WS/CSRF:** a diff nem érinti, ellenőriztem.
- **7. Bemenetek:** a diffben nincs végpont és nincs SQL. A redaktor crafted bemenetre nem dob, és lineáris.
- **8. Függőségek:** nincs új függőség. Az `esbuild` audit-találat független (8.).

## Nyitott kérdések / kockázatok
- A `MASTER_KEY` rotációjának elnevezése (M3) közvetlenül az 1. találatba ütközik. Az M3 tervezésekor ezt a javítást előfeltételként kell felvenni.
- Az 1. és a 3. javítás növeli a túlredaktálást (pl. `sessionData`, `tokenData` → redaktált, ha a `data` semleges szó). A fail-closed elv szerint ez az elfogadható irány, de a reviewer döntse el a pontos szólistát.
- A terv „Közös technikai keretek” logolási sora nem írja le a „tartalmazza” szabályt és a dekoráció-levágást (a developer is jelezte). Az architect frissítse.

## Következő lépésnek
- Integrator: biztonsági szempontból merge-elhető. Védett fájl nem változott, új függőség nincs.
- T4 fejlesztő és reviewer:
  - a kérés URL-je `url` mezőbe kerüljön, ne `msg`-be és ne `path`-ba (4.);
  - a fejléceket a valódi nevükkel logoljátok (vagy sehogy), ne átnevezve (`authHeader`) (1.);
  - env-hibánál csak a változó nevét és a Zod `code`/`message`-et logoljátok, a `reportInput`-ot ne kapcsoljátok be, és env-objektumot ne logoljatok;
  - a 2. találat (`msgPrefix`) javítása mehet a T4-gyel.
- T5: a nyers session tokent és a CSRF tokent ne logoljátok, különösen ne `sid`/`csrf` néven (3.).
- Architect: az 1. és a 3. találat kerüljön egy kis feladatba a T5 előtt vagy azzal, legkésőbb az M3 előtt. A `PROGRESS.md` M3 blokkolói közé vegyétek fel a 4. és az 5. pontot.

VERDICT: APPROVE

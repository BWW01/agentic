# M0 T1b – Logger redakció megerősítése – security handoff

Branch: `feat/logger-redaction-hardening` (diff: `git diff main...HEAD`, HEAD `6d3e786`)

## Összefoglaló
Nincs kritikus vagy magas súlyosságú találat. A T1-es security handoff (`M0-T1-security.md`) 1., 3. és 4. találata zárva, a 2. (tartalomalapú redakció) a terv szerinti mértékben elkészült. A T1-es szivárgási lista minden eleme redaktálódik, valós pino kimeneten is. A kézi URL-szkenner és a regexek lineárisak. A `MAX_REDACT_DEPTH` a logger útvonalán fail-closed. Három közepes találat maradt, egyik sem kihasználható az M0 T1b-ben, mert a redaktort még semmi nem hívja. Ütemezésük:
- az `sk-ant-` lookbehind fail-open (1.): javasolt már a T4-ben, legkésőbb az M3 előtt;
- a `redactValue` közvetlen hívásakor a `toJSON` és a nem plain objektumok átengedése (2.): az M3 (RunEvent) előtt kötelező;
- a származtatott nevű kulcsok, pl. `Password2`, `passwordConfirm`, `user[password]` (3.): a T5-ben csak akkor elfogadható, ha kérés-body vagy bemenet nem kerül logba; legkésőbb az M3 (API-kulcs beállítások) előtt javítandó.

## Mit csináltam
- Átnéztem a diffet (`redact.ts`, `logger.ts`, `index.ts`, `.gitignore`, tesztek), a T1b tervet, valamint a developer (1–2. kör) és a tester (1–2. kör) handoffot.
- Scratchpad próbaszkriptekkel (a repón kívül) ellenőriztem a kijátszási kísérleteket közvetlenül a `redactValue`/`redactString`/`redactUrl` függvényekkel és a `createLogger` valós kimenetén.
- `bun test`: 481 pass / 0 fail. `bun audit`: 0 sérülékenység (113 csomag). Új függőség nincs.

### A T1-es találatok állapota
- **1. (szűk kulcslista): zárva.** `POSTGRES_PASSWORD`, `db_password`, `token`, `access_token`, `secret`, `cookies`, `proxy-authorization`, `x-api-key`/`X-Api-Key`, `apiKey`, `api key`, `'API_KEY '`, `set-cookie` mind `[REDACTED]`. A projekt saját nevei is: `as_session` (ADR 0007), `SESSION_SECRET`, `ADMIN_PASSWORD_HASH`, `MASTER_KEY`, `ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`. A `DATABASE_URL` értéke: `postgres://u:[REDACTED]@h/db?sslpassword=[REDACTED]&application_name=a`.
- **2. (szöveges mezők): részben, a terv szerint.** A `msg`, az `err.message` és az `err.stack` tartalomalapú redakciót kap (URL-jelszó, `sk-ant-`). A szabad szöveges `api_key=…` és a `%j` interpoláció kulcsalapú redakciója nincs meg (5. találat).
- **3. (`__proto__`): zárva.** Saját tulajdonságként megmarad (`defineProperty`), a tartalma redaktált, prototípus-szennyezés nincs.
- **4. (fail-closed sor): zárva.** Csak `level`, `time`, `name` (redaktálva) és `msg`, a bemenetből semmi.

### Az új szabályrendszer – ellenőrzött pontok
- **Kulcs-cache (4096):** a cache-mérgezés nem lehetséges. A besorolás a nyers kulcs tiszta függvénye, `Map` tárolja (a `__proto__` kulcs nem gond), túlcsorduláskor teljes `clear()`. Ez csak a teljesítményt érinti, a helyességet nem. A tester és én is ellenőriztem, hogy 4096 felett a besorolás helyes marad. Maradék kockázat: memória (8. találat).
- **NFKC + `\p{Cf}`:** a zero-width, BOM és fullwidth kijátszás zárva. Az ASCII gyors út helyes: a nyomtatható ASCII-ra az NFKC identitás, `\p{Cf}` pedig nincs benne. A homoglifekre lásd a 7. találatot.
- **`pass`/`auth` szóhatár:** helyes, a `bypass`, `compass`, `oauth` és `authMode` nem érzékeny. Rés: a csupa nagybetűs összetapadt alak (`SMTPPASS`, `DBPASS`, `PGPASS`), lásd a 4. találatot.
- **`*tokens` értékfüggő szabály:** nem string érték esetén (szám, bigint, bool, null) megmarad, minden más redaktált (tömb, objektum, string). Egy numerikus titok (pl. `otpTokens: 123456`) átmegy, ez elhanyagolható.
- **`commithash`/`mergecommithash`:** csak pontos egyezésre és csak 7–64 hexa értékre érvényes, minden más redaktált. Kijátszani csak úgy lehet, ha a fejlesztő maga logol hexa titkot `commitHash` néven. Rendben.
- **Kézi URL-szkenner:** a jelöltek diszjunktak, a futásszakasz és a `://` keresés előre haladva egyszer fut. Mértem (200k–1M karakter, 11 rosszindulatú minta): mind 3–70 ms, lineáris. Fail-closed: a jelszó az utolsó `@`-ig tart, így nyers `@ : / ? #` nem szivároghat. Rés: whitespace vagy nyers `://` a jelszóban (6. találat).
- **`URL_PARAM`, `ANTHROPIC_KEY`, `WORD_BOUNDARY_SENSITIVE`, utótag-regexek:** nincs katasztrofális backtracking. A kulcsokra mért időt 1M karakteres kulccsal is ms-os nagyságrendűnek mértem.
- **`MAX_REDACT_DEPTH = 64`:** az objektumokra és a tömbökre is érvényes, a levágott ág `[REDACTED]`. 100k mély tömb: 0,4 ms, nincs `RangeError`. A logger útvonalán a bemenet már `JSON.parse` eredménye (csak plain objektum és tömb, függvény és `toJSON` nincs), így ott nincs kerülőút. Közvetlen hívásnál van, lásd a 2. találatot.

### Találatok

1. **Közepes – az `sk-ant-` lookbehind fail-open** – `packages/shared/src/redact.ts:262`
   - A `(?<![A-Za-z0-9])` miatt nem redaktálódik:
     - `Bearer%20sk-ant-…`, `key%3Dsk-ant-…` (URL-kódolt kontextus);
     - egy beágyazott JSON-szövegben az escape-elt `\nsk-ant-…` (a `\` `n` után az `n` betű áll);
     - `Bearersk-ant-…`.
     Próbával ellenőrizve: mindhárom változatlanul jön vissza.
   - Forgatókönyv: egy `log.info('req %j', obj)` hívás, egy RunEvent-payloadban tárolt tool-kimenet (JSON-szöveg, többsoros fájltartalom) vagy egy URL-kódolt redirect paraméter teljes API kulcsot ír a logba vagy a DB-be.
   - Javítás: a lookbehind elhagyása. A `sk-ant-` prefix elég egyedi, a `task-ant-…` téves találat kockázata elhanyagolható (a fail-closed elv szerint a túlredaktálás az elfogadható irány). Tesztek a fenti három alakra. Egysoros javítás, javaslom a T4-gyel vagy előtte, legkésőbb az M3 előtt.

2. **Közepes – a `redactValue` közvetlen hívásakor `toJSON` és nem plain objektum átengedése** – `redact.ts:348` (`return value;`)
   - A `redactValue({ toJSON() { return { password: 'x' } } })` kimenete `JSON.stringify` után `{"password":"x"}`. A függvényt változatlanul átmásolja, és a szerializálás az eredeti, redaktálatlan adatot adja vissza. Ugyanígy szivárog az osztálypéldány (`{ c: new C() }`, ahol a `C` példánynak `password` mezője van), egy Error saját mezője (`e.apiKey`) és a Buffer tartalma. Ez dokumentált korlát (JSDoc, developer handoff), de fail-open.
   - Forgatókönyv (M3): a RunEvent-író a SDK-üzenet objektumot közvetlenül adja át a `redactValue`-nak, majd a DB-be `JSON.stringify`-olja, és az API kulcs vagy a tool-kimenet redaktálatlanul kerül a `run_events` táblába (SPEC 8.1).
   - Javítás az M3 előtt (kötelező): a `redactValue` legyen fail-closed. Vagy előbb JSON-szerializál és visszaolvas (`safe-stable-stringify`, vagy ugyanaz az út, amit a logger használ), vagy a nem plain objektumot és a függvényt `[REDACTED]`-re/eldobásra cseréli. Teszt a `toJSON`-ra, az osztálypéldányra és az Errorra. A logger útvonalát ez nem érinti.

3. **Közepes – származtatott nevű kulcsok** – `redact.ts:21-42`, `143-157` (utótag-illesztés)
   - Próbával szivárgott (a `redactValue` és a logger kimenetén is): `Password2`, `password1`, `passwordConfirm`, `password_confirmation`, `newPasswordRepeat`, `user[password]` (qs-stílusú form body), `password:`, `API_KEY:`, `apiKey1`, `secretValue`/`secret_value`, `privateKeyPem`, `master_key_b64`, `apiKeyEncrypted`/`api_key_ciphertext`, `Cookie2`, `authHeader`.
   - Forgatókönyv: egy jelszómódosító vagy regisztrációs form, egy Zod-hiba `details` mezője vagy egy kérés-body dump logolása plaintext jelszót ír a logba. Az M3-ban egy beállítási payload (`apiKeyValue`, `secretValue`) logolása az API kulcsot.
   - A `Password2`-re külön: az M0 T5 csak `{ password }` login bodyt fogad, ez redaktált. Így a T5 akkor mehet ezzel a réssel, ha a T5 nem logol kérés-bodyt, Zod-inputot vagy `issues[].input`-ot (a T5 reviewer ellenőrizze, a T5 terv „nincs jelszó a logban” tesztje fedje le a hibás login body esetét is). Jelszómódosító vagy egyéb jelszó-űrlap bevezetése és az M3 előtt kötelező javítani.
   - Javítás: (a) a normalizált kulcs végéről a számjegyek és a `[]`, `:` levágása az utótag-illesztés előtt; (b) egy „tartalmazza” szabály az erős szavakra: `password`, `passwd`, `passphrase`, `secret`, `apikey`, `privatekey`, `credential`, `authorization`, `cookie`. Az ebből adódó túlredaktálás (`passwordPolicy`, `secretaryName`, `cookieConsent`) elfogadható. A `*tokens`/`commithash` kivételeket a „tartalmazza” szabály után kell vizsgálni, kivétel nélkül.

4. **Alacsony – csupa nagybetűs összetapadt `PASS`** – `redact.ts:50-51`
   - A `SMTPPASS`, a `DBPASS` és a `PGPASS` nem érzékeny (a `PGPASSWORD` igen). Forgatókönyv: `logger.info({ env: process.env })`. Az M0-ban elfogadható. Javaslat: explicit lista (`smtppass`, `dbpass`, `pgpass`, `mysqlpwd`) és a szabály, hogy env-et egészben soha ne logoljunk (a T4/T6 reviewer ellenőrizze).

5. **Alacsony (M3-ban közepes) – szabad szöveg és interpoláció** – `logger.ts:61-76`
   - A `log.info('cfg %j', { password })` kimenete `"msg":"cfg {\"password\":\"fake-pw-000\"}"`, szivárog. Ugyanígy az `api_key=…` és az `Authorization: Bearer …` a `msg`-ben. Az M0-ban elfogadható (dokumentált, és a szabály tiltja).
   - Olcsó javítás a T4-hez: `hooks.logMethod`-ban a formázó argumentumokra (az első string utániakra) `redactValue`-t futtatni a pino formázása előtt. Az M3 előtt kötelező: az agent tool-kimenete szabad szöveg (pl. egy `cat .env`), a RunEventekhez a két jelenlegi minta kevés. Kell egy `KEY=value`/`key: value` szabály az érzékeny kulcsnevekre és egy `Bearer\s+\S+` szabály. A `.env`-felismerés a T1b „Nem cél” listáján van, ezt az M3 tervezésénél kell felvenni.

6. **Alacsony – whitespace vagy nyers `://` az URL-jelszóban** – `redact.ts:216-252`
   - `http://u:pa ss@h`, `http://u:p://x@h`, `https://u:p\t@h`: változatlan. Ilyen URL nem érvényes (a jelszót percent-kódolni kell), a DSN-ek és a driverek hibaüzenetei kódolt alakot adnak. Az M0-ban és később is elfogadható. A túlredaktálás (a host eltűnése) is elfogadható.

7. **Alacsony – homoglifek és nem angol kulcsnevek** – `redact.ts:89-99`
   - Az `аpi_кey` (cirill), a `passwörd` és a `jelszó` nem érzékeny. A kulcsokat a kód (angol azonosítók, CLAUDE.md) adja, támadó által választott kulcs csak nyers body-dumpnál jön, és ezt a 3. pont amúgy is tiltja. Elfogadható, javítás nem szükséges.

8. **Alacsony – a kulcs-cache tetszőleges hosszú kulcsokat tart meg** – `redact.ts:177-188`
   - Legfeljebb 4096 kulcsot tart meg, de a kulcsok hossza nincs korlátozva. Egy támadó által vezérelt, sok nagy kulcsot tartalmazó objektum logolásakor ez memóriát köt le (pl. 4096 × 1 MB). Javaslat: 128–256 karakter feletti kulcsot ne cache-eljünk.

9. **Info – sessionazonosítók**
   - A `session_id`, a `sid` és a `connect.sid` nem érzékeny, a projekt cookie-ja (`as_session`) és a `session` igen. A `sessions.id` (uuid) nem hitelesítő adat, logolható. A T5-ben a nyers session tokent semmilyen más néven ne logoljuk (pl. `token` vagy `tokenHash` néven redaktált, `sid` néven nem).

### Ellenőrzőlista 1–8
- **1. Titkok:** a redakció a fentiek szerint működik, és sok teszt fedi. A titkos tárolás (AES-256-GCM) nem része ennek a diffnek. A tesztfixture-ök nyilvánvalóan hamisak (`fake-…`), valódi kulcs vagy jelszó nincs a diffben (ellenőriztem). A `.gitignore` bővült: `*.pem`, `*.key`, `credentials*.json`.
- **2–6. Auth mód, fájlrendszer, parancsfuttatás, SDK jogosultságok, API/WS/CSRF:** a diff nem érinti, ellenőriztem, nem releváns.
- **7. Bemenetek:** a diff nem tartalmaz API-végpontot vagy SQL-t, nem releváns.
- **8. Függőségek:** nincs új függőség, a `bun audit` tiszta.

## Nyitott kérdések / kockázatok
- Az 1. és a 3. találat javítása kerüljön-e külön kis feladatba (pl. T1c) a T4 előtt, vagy menjen a T4-gyel? Javaslom a T4 előtt vagy azzal együtt, mert mindkettő kicsi. Ehhez az architect vagy az ember döntése kell.
- Az M3 tervébe bele kell venni: fail-closed `redactValue` (2.), szabad szöveges `KEY=value`/`Bearer` minták és `.env`-tartalom (5.), egy közös redaktor a logra és a RunEventre.

## Következő lépésnek
- Integrator: biztonsági szempontból merge-elhető.
- Architect: az 1. és a 3. találat a T4 előtt vagy azzal; a 2. és az 5. az M3 terv kötelező eleme.
- T4/T5 fejlesztők és reviewerek: ne logoljatok env-et, kérés-bodyt, Zod-inputot vagy nyers fejléc-dumpot, amíg a 3. találat nincs javítva. A titkot ne interpoláljátok `%j`/`%o`-val.

VERDICT: APPROVE

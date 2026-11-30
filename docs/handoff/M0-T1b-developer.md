# M0 T1b – Logger redakció megerősítése – developer handoff

Branch: `feat/logger-redaction-hardening` (a `main` `3b6703c`-ből)

## Összefoglaló
A redakció külön modulba került: `packages/shared/src/redact.ts`. Ez tiszta, exportált függvényeket ad: `redactValue`, `redactString`, `redactUrl`, `isSensitiveKey`, `isUrlKey`, `normalizeKey`, `REDACTED`. A logger a kész JSON soron ezt hívja, és az M3-ban a RunEventek is ezt használhatják (SPEC 8.1).

A security-handoff 1–4. találata és a reviewer 2–4. javaslata megoldva:
- kulcsnormalizálás és utótag-illesztés;
- URL/DSN-redakció;
- tartalomalapú redakció minden stringre (`msg`, `err.message`, `err.stack` is);
- a `__proto__` kulcs megmarad;
- a fail-closed sorban szerepel a `name` és a `time`;
- `.gitignore` bővítés.

Eredmények: `bun test` 246 pass / 0 fail, `bun run lint` zöld, `bun run typecheck` zöld.

## Mit csináltam

### Commitok
- `1772d3a docs(plan): add M0-T1b logger redaction hardening task`: a T1b szakasz bekerült a `docs/plan/M0.md`-be (T1 és T2 közé), és frissült a `PROGRESS.md`.
- `bbe249e feat(shared): harden secret redaction with key normalization and content rules`
- a handoffot és a `PROGRESS.md`-t egy külön `docs(handoff)` commit tartalmazza.

### Változott fájlok
- `packages/shared/src/redact.ts` (új): a teljes redaktor.
- `packages/shared/src/logger.ts`: a redakciós kód kikerült belőle. A `redactLogLine(line, name?)` a `redactValue`-t hívja. A fail-closed sor `{level:'error', time, name?, msg}` alakú. A pino hook így néz ki: `streamWrite: (line) => redactLogLine(line, name)`.
- `packages/shared/src/index.ts`: az új exportok. **A `redactSecrets` export megszűnt**, helyette a `redactValue` használandó (a repóban a teszteken kívül senki nem használta).
- `packages/shared/test/redact.test.ts` (új, kb. 140 teszt), `logger.test.ts` és `logger-edge.test.ts`: az importok átállítva, a régi „nem érzékeny” listák és a karakterizációs teszt az új viselkedésre frissítve. Új tesztek: fail-closed sor `name`/`time` mezővel, `__proto__` a sorban, `err.message`/`err.stack` redakciója.
- `.gitignore`: `*.pem`, `*.key`, `credentials*.json`. Ellenőrizve: egyik követett fájlt sem ignorálja (`git ls-files -ci --exclude-standard` üres).

### A 2. pontban hozott döntések (kulcsok)
A normalizálás lépései: `toLowerCase()`, majd a `-`, `_`, `.` és minden whitespace (`\s`, így a tab, a newline és a záró szóköz is) eltávolítása. Ezután a normalizált kulcsot utótagra illesztjük.

**Érzékeny utótagok (a teljes érték `[REDACTED]`):** `key`, `keys`, `secret`, `secrets`, `hash`, `password`, `passwords`, `passwd`, `token`, `authorization`, `cookie`, `cookies`, `session`, `credential`, `credentials`. A `setcookie` a `cookie` utótag miatt illeszkedik.
- A többes számokat (`keys`, `secrets`, `passwords`) azért vettem fel, mert különben például az `apiKeys: [...]` kiszivárogna.

**`tokens` – értékfüggő szabály:** a `tokens` végű kulcs (pl. `input_tokens`, `cache_read_input_tokens`, `usage.inputTokens`) értéke megmarad, ha szám, bigint, boolean vagy null. Minden más érték redaktálódik (pl. `accessTokens: ['…']`, `refresh_tokens: '…'`, `tokens: {github: '…'}`).
- Így a token-usage látszik, a tokenlisták viszont nem szivárognak.
- Következmény: egy `tokens: { input: 1 }` alakú objektum is redaktálódik (túlredaktálás, biztonságos irányban).
- A `tokens_used` normalizálva `tokensused`, nem `tokens` végű, ezért sima kulcs.

**Kivétel:** a `commithash` végű kulcsok (`commitHash`, `merge_commit_hash`) nem érzékenyek. A git commit hash publikus azonosító, és a SPEC szerint a merge-riportok logolják.

**Szándékosan nem érzékeny kulcsok** (tesztekkel rögzítve):
- `keyboard`, `keyId`, `key_id`, `keys_count`;
- `secretary`, `secretName`;
- `hashAlgorithm`, `hash_value`;
- `passwordLength`;
- `tokenType`, `token_count`;
- `authMode`, `auth_mode`, `authMethod`;
- `cookieName`;
- `sessionId`, `sdk_session_id`, `sessions`. A session ID átlátszatlan azonosító, nem maga a session token (SPEC 4.x `sdk_session_id`).

**`monkey` / `hockey`: érzékeny (szándékos túlredaktálás).** A szótárszavakból nem tartok kivétellistát, mert az önkényes és sosem teljes lenne. A túlredaktálás a biztonságos hibairány, és ilyen mezőnevek a logjainkban nem várhatók. Karakterizációs teszt rögzíti.

**URL/DSN kulcsok:** a normalizált kulcs `url`, `uri`, `dsn` vagy `connectionstring` végű, ide tartozik a `DATABASE_URL` is. A string értékük a `redactUrl`-en megy át:
- az URL-ben lévő userinfo jelszava redaktálódik;
- az érzékeny nevű paraméterek értéke is: `?password=`, `&access_token=`, `;api-key=`, a libpq `password=…`, az ODBC `Pwd=…`. A paraméternévre ugyanaz az `isSensitiveKey` fut, plusz a `pwd` és a `pass`.
- A nem string értéket (pl. `urls: {…}`) normál módon bejárjuk.
- Az `uri`-t és a `connectionstring`-et a feladat nem kérte, a security-handoff `connectionString` példája miatt vettem fel.

### Tartalomalapú redakció (3. pont)
Minden string értékre fut, kulcstól függetlenül.
- `://user:pass@` → `://user:[REDACTED]@`. A jelszórész az utolsó `@`-ig tart a `/ ? #` vagy whitespace előtt, így a nyers `@` vagy `:` karaktert tartalmazó jelszó is teljesen redaktálódik.
- `(?<![A-Za-z0-9])sk-ant-[A-Za-z0-9_-]+` → `[REDACTED]`. **Eltérés a feladat szövegétől:** egykarakteres lookbehind került bele, mert a teszt megmutatta, hogy a `task-ant-colony` szóból `ta[REDACTED]` lett. Az `_` vagy egyéb írásjel utáni kulcs (`x_sk-ant-…`, `KEY=sk-ant-…`) továbbra is redaktálódik.
- Gyors út: a regex csak akkor fut, ha a string tartalmazza a `://`, illetve a `sk-ant-` részletet.

### Teljesítmény (8. pont)
Mérés: `bun`, 5 futás mediánja, 3 váltakozó kör a `main` (`git archive`) és a branch között, ugyanazon a gépen (WSL2). A tesztadat 200 000 elemű tömb, elemenként `{id, name, input_tokens, url: 'https://…'}`.

| eset | main | branch |
|---|---|---|
| `redactValue`, 200k elemű tömb | 119–126 ms | 146–167 ms |
| `redactValue`, 200k kulcsos objektum | 56–60 ms | 69–72 ms |
| `logger.info`, 200k tömb (stringify + parse + redakció) | 241–272 ms | 292–317 ms |
| `logger.info`, 200k kulcsos objektum | 128–132 ms | 136–168 ms |

Ez kb. +15–35%. A többletet az új munka okozza: string-szkennelés, normalizálás, és elemenként egy `redactUrl` az `url` kulcson. Optimalizálás:
- az utótag-listák egy-egy végre horgonyzott literál-alternációba vannak fordítva (a `some(endsWith)` ennél kb. 3× lassabb volt);
- a kulcsok osztályozását egy 4096 elemű, korlátos cache tárolja.

**Backtracking:** minden regex literállal (`://`, `sk-ant-`) vagy elválasztóval indul, és a karakterosztályok kizárják a rákövetkező literált, ezért a futásidő lineáris. A `redact.ts` kommentje részletezi. Teszt: 5 rosszindulatú, 100–200k karakteres bemenet `redactString`-re és 3 `redactUrl`-re, mindegyik 1 s-os korláttal. A gyakorlatban mindegyik ms-os nagyságrendű.

## Nyitott kérdések / kockázatok
- **Szabad szöveg:** a `msg`-ben vagy a `%j` interpolációban lévő `api_key=…`/`token …` alakú titkot csak akkor ismerjük fel, ha URL-userinfo vagy `sk-ant-` minta. Ezt a „remaining limitations” karakterizációs teszt rögzíti. Továbbra is szabály, hogy titkot ne interpoláljunk üzenetbe.
- **Query-paraméterek a szabad szövegben:** a `?access_token=` csak URL/DSN kulcs alatt redaktálódik, a `msg`-ben vagy az `err.message`-ben nem. Ha kell, a `redactUrl` paraméter-szabálya kiterjeszthető a stringekben talált URL-ekre (M3, RunEvent).
- **Nem plain objektumok:** a `redactValue` az Error, Date, Map és osztálypéldányok értékét változatlanul adja vissza (JSON-szerű bemenetre készült). A loggerben ez nem gond, mert ott már a szerializált soron fut. Az M3 RunEvent-írónak a payloadot JSON-szerű adatként kell átadnia, vagy előtte szerializálnia kell. Ez JSDoc-ban dokumentálva van.
- **Objektumkulcsok:** maguk a kulcsnevek nem mennek át tartalomalapú redakción (pl. egy kulcsként használt URL).
- **Jelszó nyers `/` karakterrel** a userinfóban: csak a `/` előtti rész redaktálódik (a jelszavas URL-eket amúgy is URL-kódolni kell).
- A `.env`-tartalom felismerése szabad szövegben (SPEC 8.1) nem része ennek a feladatnak, ez M3.
- Az M0 terv „Közös technikai keretek” Logolás sora még a régi listát írja. A T1b szakasz bővíti, a sort nem írtam át (architect döntés, ha egységesíteni kell).
- A security-handoff 5. pontja (a dobó getter a hívóig propagál) nem volt scope, nem változott.

## Következő lépésnek
- Reviewer:
  - a `packages/shared/src/redact.ts` regexei és a `classifyKey` sorrendje (secret → tokens → url);
  - a `tokens` értékfüggő szabálya és a `commithash` kivétel;
  - a `sk-ant-` lookbehind eltérése a feladat szövegétől;
  - a `redactSecrets` → `redactValue` átnevezés (API-törés, de még nincs fogyasztó).
- Security-reviewer: érdemes ránézni, mert a változás a redakciós szabályokat érinti.
- T4/T5: a `createLogger` változatlan API-val használható. A RunEvent-íráshoz (M3) a `redactValue` az ajánlott belépési pont.

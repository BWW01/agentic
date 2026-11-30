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

**Kivétel:** ~~a `commithash` végű kulcsok nem érzékenyek~~ (1. körös hiba, a 2. körben javítva: már csak pontos kulcslista és hexa érték, lásd `## 2. kör`). A git commit hash publikus azonosító, és a SPEC szerint a merge-riportok logolják.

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
- `://user:pass@` → `://user:[REDACTED]@`. (Az 1. körös regex a nyers `/ ? #` karaktert tartalmazó jelszónál semmit nem redaktált. A 2. körben ezt kézi szkenner váltotta fel, lásd `## 2. kör`.)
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
- ~~**Jelszó nyers `/` karakterrel**: csak a `/` előtti rész redaktálódik.~~ **Téves állítás volt** (a tester 2. találata): az 1. körben ilyenkor a teljes URL változatlan maradt. A 2. körben javítva.
- A `.env`-tartalom felismerése szabad szövegben (SPEC 8.1) nem része ennek a feladatnak, ez M3.
- Az M0 terv „Közös technikai keretek” Logolás sora még a régi listát írja. A T1b szakasz bővíti, a sort nem írtam át (architect döntés, ha egységesíteni kell).
- A security-handoff 5. pontja (a dobó getter a hívóig propagál) nem volt scope, nem változott.

## 2. kör

A tester `CHANGES_REQUESTED` (`docs/handoff/M0-T1b-tester.md`, `bbf3a0b`) és a koordinátor kérései pontról pontra.

1. **`commithash` kivétel (tester 1. találat):**
   - Már nem utótag-illesztés. Pontos normalizált kulcslista: `commithash`, `mergecommithash` (`COMMIT_HASH_KEYS`).
   - Az érték csak akkor marad meg, ha string és `/^[0-9a-f]{7,64}$/i`. Minden más érték (rövid, nem hexa, szám, objektum) `[REDACTED]`.
   - A `secretcommithash`, `tokencommithash`, `passwordcommithash`, `apikey_commit_hash`, `headCommitHash`, `base_commit_hash` redaktálódik (teszt).
   - Az `isSensitiveKey('commitHash')` `false`, mert a szabály értékfüggő. Ugyanígy a `*tokens`; ezt a JSDoc rögzíti.
   - Új utótag: `hashes`, így a `commitHashes` és a `passwordHashes` is redaktálódik.
2. **URL-jelszó nyers `/`, `?`, `#` karakterrel (tester 2. találat):**
   - A regexet kézi, lineáris szkenner váltotta fel (`redactUserinfo`).
   - Minden `://user:` után a jelölt a whitespace-mentes szakasz, a következő `://`-nál elvágva. A jelszó a jelölt UTOLSÓ `@`-jéig redaktálódik (fail-closed). Ha nincs `@`, nincs redakció (`http://localhost:3001/health` érintetlen).
   - Eredmény: `postgres://u:p/ss@h/d`, `u:p?x@h/d`, `u:p#x@h/d`, `p@s/s`, `p/s@s` → `postgres://u:[REDACTED]@h/d`.
   - **Ismert túlredaktálás (teszttel rögzítve):** ha a path vagy query is tartalmaz `@`-t, a host is eltűnik (`https://u:p@h/x?mail=a@b` → `https://u:[REDACTED]@b`). Jelszó nélkül is, ha a `host:port` után ugyanabban a szakaszban `@` van (`ssh://host:22/repo@main` → `ssh://host:[REDACTED]@main`).
   - A vesszővel összefűzött URL-listák (`a://u:p@h,b://v:q@h2`) mindkét eleme külön redaktálódik.
   - Maradék rés: whitespace vagy nyers `://` a jelszóban.
   - A futásidő lineáris: a szakaszokat egyszer szkenneljük előre, a jelöltek diszjunktak. 4 új, 100–350k karakteres rosszindulatú bemenet fut 1 s-os korláttal.
3. **KNOWN GAP tesztek:** a `redact-adversarial.test.ts` két blokkja átfordítva, most `[REDACTED]`-et várnak. A tester `commitHash`-tesztjeiben az `abc123` értéket `abc1234`-re cseréltem (a 6 karakteres már nem hexa git hash a szabály szerint), és új tesztek kerültek a nem hexa és a túl rövid értékre.
4. **Unicode:**
   - A kulcs osztályozása előtt NFKC normalizálás fut, és a `\p{Cf}` (zero-width, joiner, BOM) eltávolítódik. A nyomtatható ASCII kulcsoknál ez kimarad (gyors út).
   - Az `apikey\u200b`, az `api\u200dkey`, a `\ufeffpassword`, a `Ｋey` és az `ＡＰＩ＿ＫＥＹ` érzékeny.
   - **Korlát:** cirill vagy görög homoglifára nincs tábla. Az `аpi_кey` nem érzékeny (teszt rögzíti).
5. **Új érzékeny utótagok: `passphrase`, `pwd`, `bearer`, `jwt`** (sima utótag-illesztés).
   - A `pass` és az `auth` szóhatáros szabályt kapott (`WORD_BOUNDARY_SENSITIVE`, az NFKC-tisztított, záró elválasztó nélküli eredeti kulcson). Érzékeny, ha utolsó szóként áll: a kulcs elején, elválasztó után, vagy camelCase szóként.
     - Érzékeny: `pass`, `PASS`, `db_pass`, `dbPass`, `SMTP_PASS`, `pass `, `auth`, `basicAuth`, `proxy-auth`, `HTTP_AUTH`.
     - Nem érzékeny: `bypass`, `BYPASS`, `compass`, `passive`, `passCount`, `oauth`, `OAuth`, `authMode`, `auth_mode`, `authMethod`, `author`.
   - Indoklás: a „sima utótag” a `bypass`/`compass`/`oauth` szavakat redaktálná, a „csak pontos egyezés” viszont kiengedné a gyakori `db_pass`/`SMTP_PASS`/`basicAuth` mezőket.
   - Ismert túlredaktálás: `requireAuth: true`, `skipAuth`. Ismert rés: a csupa nagybetűs, elválasztó nélküli `SMTPPASS`.
   - A `pwd` utótag a `PWD` env-változót (munkakönyvtár) is redaktálja. Ez elfogadható, mert env-et egészben amúgy sem logolunk.
   - A külön `pwd`/`pass` paraméterlista megszűnt: a `redactUrl` paraméternevekre is az `isSensitiveKey`-t használja, és az most már lefedi őket.
6. **Mélységi limit:** `MAX_REDACT_DEPTH = 64` (exportálva). Ennél mélyebben minden objektum és tömb `[REDACTED]`, kivétel nélkül.
   - Teszt: a határ (63 burkoló megmarad, 64 levágva), tömbök, 100k mélység (nincs `RangeError`, nincs szivárgás).
   - A tester mély JSON-sor tesztje frissítve: a Bun a 100k mély sort parse-olja, ezért most nem a fail-closed sor jön, hanem a 64 szinten levágott, redaktált sor. Mindkét esetben szivárgásmentes.
7. **Plan:** a `docs/plan/M0.md` „Közös technikai keretek” Logolás sora a T1b szabályaira frissítve.

**Teljesítmény (2. kör, ugyanaz a mérés):**

| eset | main | branch (2. kör) |
|---|---|---|
| `redactValue`, 200k elemű tömb | 116–137 ms | 155–183 ms |
| `redactValue`, 200k kulcsos objektum | 57–66 ms | 78–96 ms |
| `logger.info`, 200k tömb | 246–276 ms | 313–318 ms |
| `logger.info`, 200k kulcsos objektum | 125–143 ms | 138–173 ms |

Ez kb. +15–45%. A legnagyobb a 200k egyedi kulcsnál: ott a kulcs-cache nem segít, és minden kulcs osztályozódik. Az ASCII gyors út és a `pass`/`auth` előszűrés nélkül ez kb. +60% volt. Valós logsorokban kevés, ismétlődő kulcs van, ott a cache miatt a többlet a string-szkennelés.

**Eredmények:** `bun test` 420 pass / 0 fail, `bun run lint` zöld, `bun run typecheck` zöld.

## Következő lépésnek
- Reviewer:
  - a `packages/shared/src/redact.ts` regexei és a `classifyKey` sorrendje (secret → tokens → url);
  - a `tokens` értékfüggő szabálya és a `commithash` kivétel;
  - a `sk-ant-` lookbehind eltérése a feladat szövegétől;
  - a `redactSecrets` → `redactValue` átnevezés (API-törés, de még nincs fogyasztó).
- Security-reviewer: érdemes ránézni, mert a változás a redakciós szabályokat érinti.
- T4/T5: a `createLogger` változatlan API-val használható. A RunEvent-íráshoz (M3) a `redactValue` az ajánlott belépési pont.

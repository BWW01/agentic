# M0 T5a – API hibakezelés és redakció keményítése – reviewer handoff

Átnézett commit: 56317c3bef524d87b5b65af1f1015477e11f8f90 (`feat/api-hardening`)

## Összefoglaló
A T5a mind a 7 elfogadási feltételt teljesíti. Lezárja a T4 security 2., 3. és 8. pontját, valamint a T1c security 1. és 3. pontját. A "Nem cél" listát betartja: nincs benne auth, session, CSRF middleware és `/health`-módosítás. Blokkoló problémát nem találtam. A hat nyitott kérdés egyike sem blokkolja a merge-et, mindegyikhez megadtam, melyik feladat zárja le (lásd lent). Egy merge-teendő van: a `PROGRESS.md` ütközik a mai `main`-nel, ezt az integrator oldja fel.

## Mit csináltam
- Átnéztem a `git diff main...feat/api-hardening` kimenetét (21 fájl, +1161/−61, ebből 280 sor docs) és az 5 commitot.
- Összevetettem a következőkkel:
  - `CLAUDE.md`;
  - `docs/plan/M0.md`: a T5a (feltételek és "Nem cél") és a "Közös technikai keretek";
  - SPEC 6.;
  - `M0-T4-security.md` 2., 3. és 8.;
  - `M0-T1c-security.md` 1. és 3.
- Futtatás a worktree-ben:
  - `bun install`;
  - `bun test`: 1051 pass / 4 skip / 1 todo / 0 fail;
  - `bun run lint`: zöld;
  - `bun run typecheck`: zöld.
- Saját, repón kívüli próbát futtattam a `redact.ts`-re (`isSensitiveKey`, `isUrlKey`). 65 kulcson néztem, hogy a dekoráció-levágás okoz-e hamis negatívot, azaz ad-e vissza "látható"-t egy korábban redaktált kulcsra. Hamis negatívot nem találtam:
  - redaktált: `oauthToken`, `passwordHash`, `pin_hash`, `_csrf_v2`, `auth.v2`, `dbPassV2`, `api_key_hex_raw_old_prev_v2`, `tokenＶalue`;
  - látható maradt: `oauthValue`, `OAuthHeader`, `bypassOld`, `compassValue`, `spinValue`, `keyboardInput`, `authorInput`.

### Ellenőrzés szempontonként
1. **Helyesség**
   - **`parseJsonBody`:** csak `SyntaxError`-t fordít le, a `bodyLimit` streamjéből jövő `HTTPException(413)` változatlanul továbbmegy. A parser szövegét még `cause`-ként sem tartja meg.
   - **`createErrorHandler`:** a sorrend helyes: `RequestValidationError`, majd 4xx `HTTPException`, majd minden más 500 loggal. A belső `ZodError` 500, `details` nélkül. A közvetlen `c.req.json()` `SyntaxError`-jából csak a típus kerül a logba (`error.ts:125`).
   - **`bodyLimit` (`app.ts:29`):** a `normalizeThrown` után és a route-ok előtt fut. A deklarált, a chunked és a pontosan a limitnél lévő eset is tesztelve van, valódi `Bun.serve`-vel is.
   - **`fatal.ts`:** `finally`-ben, egyszer lép ki. Nem-`Error` oknál csak a típust logolja. A modul tetején települ, így a `999.1.1.1` induláskori hibája is pino-n megy át (`index.test.ts`).
   - **Redakció:** a ciklus minden körben legalább egy karaktert levág, így lineáris; ezt 400k karakteres kulcsokkal teszt rögzíti. A terv teljes névlistája redaktálódik. A `*tokens`/`commitHash` értékszabályok dekorációval is működnek.
2. **Spec:** a SPEC 6. csak a formátumot rögzíti (`{ error: { code, message, details? } }`), ezt minden ág betartja. Kódlistát a SPEC nem ad, a terv a dedikált kódot kifejezetten megengedi, ezért ADR nem kell.
3. **Tesztek:** a T4-tesztek módosításai indokolt viselkedésváltozások, nem gyengítések:
   - a 403 `FORBIDDEN`;
   - a `hash_value` átkerült a rögzített túlredaktálásba;
   - a `csrf` lekerült a látható listáról;
   - két `test.todo` valódi teszt lett;
   - a `health-edge` most pontos 500-at vár, és a logot is ellenőrzi.

   Titok nincs a tesztekben, csak nyilvánvalóan kamu értékek.
4. **Biztonság (alapszint):** a parser szövege, az `err.message` és az `err.res` nem jut ki, a 4xx nem tölti a logot, a fatal ág nem logol nyers értéket.
5. **Karbantarthatóság:** lásd a nem blokkoló javaslatokat.
6. **Scope:** a változások mind a T5a-hoz tartoznak. A `PROGRESS.md` szerkesztése a branch indulásakor érvényes developer-szabály szerint történt (`.claude/agents/developer.md` a `8846b5b`-n: "Frissítsd a `PROGRESS.md`-t"). A `main` azóta átadta ezt a feladatot az integratornak (lásd lent).

### Nem blokkoló javaslatok (karbantarthatóság)
1. **A szóhatáros szavak két helyen vannak felsorolva** (`packages/shared/src/redact.ts:127-129`). A `BOUNDARY_WORDS` tömb és a `WORD_BOUNDARY_SENSITIVE` regex kézzel írva, háromféle betűalakban (`pin|Pin|PIN`) is tartalmazza ugyanazt az öt szót. Ha valaki csak a tömbhöz ad szót, az csendben hatástalan marad. Javaslat: a regexet a tömbből generálni (kisbetűs, nagybetűs kezdetű és csupa nagybetűs alak), vagy egy tesztet írni, amely minden `BOUNDARY_WORDS` elemre ellenőrzi a `fooWord`, `foo_word` és `FOO_WORD` alakot. A következő redakciós feladatban (T5 vagy a T1c 4. pontja, M3) érdemes megcsinálni.
2. **A `classifyKey` és az `isUrlKey` kétféle sorrendben normalizál.** Az egyik `stripKeyDecorations(cleaned)`, majd kisbetűsítés és a szeparátorok törlése. A másik `normalizeKey(stripKeyDecorations(cleanKey(key)))`, vagyis kétszer tisztít (az NFKC idempotens, tehát helyes). Egy közös `baseKey(key)` segédfüggvény csökkentené az eltérés kockázatát.
3. **Két különböző 404-üzenet van** (`error.ts:8` és `error.ts:90-96`): „A kért útvonal nem található” a `notFoundHandler`-ben, „A kért erőforrás nem található” a `HTTPException(404)` ágban. Szándékosnak tűnik (útvonal vagy erőforrás), de dokumentálni kellene a hibakód-listával együtt (lásd az 1. nyitott kérdést).
4. **Duplikáció a redakciós tesztekben.** A `redact-t5a.test.ts` és a `redact-t5a-qa.test.ts` több helyen ugyanazt teszteli:
   - a `*tokens`/`commitHash` kivételeket dekorációval (`input_tokens_old`, `commitHashValue`);
   - a `DATABASE_URL_OLD`/`database_url_v2` URL-kulcsokat;
   - egy-egy 400k karakteres linearitás-blokkot, mindkettő 1500 ms-os kerettel.

   A QA-fájl valódi hozzájárulása a kis/nagybetűs, NFKC és zero-width változatok; ez rendben van. Javaslat a következő redakciós feladatra:
   - a linearitás-teszteket egy helyre gyűjteni (a T1c QA-ban is van ilyen blokk), egy közös patologikus mintalistával;
   - a QA-fájlból törölni a fejlesztői fájlt szó szerint ismétlő eseteket.

   Mindez a tesztidőt is csökkenti. Az api-oldalon a `hardening.test.ts` (`app.request`) és a `hardening-qa.test.ts` (valódi HTTP, chunked, nyers socket) kiegészíti egymást, ott nincs érdemi duplikáció.
5. **A túlredaktálás tesztjei vegyesek.** A rögzített túlredaktálás (`hash_value`, `sessionData`, `AccountSid` stb.) most három fájlban van: `redact.test.ts`, `logger-edge.test.ts` és `redact-t5a.test.ts`. Egy helyre gyűjtve könnyebb lenne egy szándékos döntést visszavonni.
6. **Lefedettségi rés (nem a T5a listáján):** az `otpCode`, a `pinCode` és az `otp_code` látható marad, mert a `code` nem dekoráció, és nem is utótag. A T5-ben nincs OTP. A T1c 4. pontjával együtt (M3) érdemes eldönteni.

## Nyitott kérdések / kockázatok
A developer és a tester nyitott kérdéseire hozott döntések:

1. **`PAYLOAD_TOO_LARGE` és a `BAD_REQUEST` fallback (saját kódok): nem blokkoló.** A SPEC 6. nem ad kódlistát, a terv a dedikált kódot megengedi. Az ismeretlen 4xx-re egy általános kód és fix üzenet fail-closed, és nem szivárogtat. Lezárás: az architect a T5 indítása előtt rögzítse a kódlistát (SPEC 6. vagy a terv "Közös technikai keretek" része). A T5 úgyis hozzáteszi az `UNAUTHENTICATED`-et, és használja a `FORBIDDEN`/`RATE_LIMITED`-et.
2. **Globális 1 MiB-os törzslimit: nem blokkoló.** Az M0-ban egyetlen törzset olvasó éles útvonal a login lesz (T5), ehhez az 1 MiB bőven sok, de a 128 MiB-os Bun-alapértéknél sokkal jobb. Kockázat: a globális `bodyLimit` után egy route-szintű limit nem tudja növelni a korlátot. Lezárás: az a feladat, amely a `POST /agents/import` (multipart) és a `POST /agents/export` útvonalat megvalósítja (M1). Ott a globális limit kerülje ki ezeket az útvonalakat, vagy útvonal-specifikusan kell beállítani. A T5-ben megfontolható egy kisebb limit a loginra (pl. 16 KiB), de ez nem kötelező.
3. **A semleges szavak listája és a túlredaktálás: nem blokkoló, elfogadom.**
   - A lista szó szerint a T1c security javaslata, plusz `next` és `b64url`/`base64url`.
   - Az irány fail-closed, ugyanaz a filozófia, mint a `SENSITIVE_WORDS`-nél.
   - A túlredaktált alakok (`sessionData`, `tokenString`, `keyText`, `AccountSid`) a jelenlegi és tervezett logolásban nem hordoznak diagnosztikai értéket. Tesztben rögzítve vannak, tehát egy későbbi szűkítés tudatos döntés lesz.
   - Hamis negatívot a próbám nem talált.
   - Felülvizsgálat: ha az M3 RunEvent-redaktora (SPEC 8.1) zavaró túlredaktálást mutat.
4. **A `Retry-After` (és a `WWW-Authenticate`) elvész a `HTTPException`-ből: nem blokkoló a T5a-ban, de a T5-ben dönteni kell.** Két lehetőség van:
   - a rate limiter maga adja vissza a 429-es választ a SPEC 6. formátumban, `Retry-After`-rel;
   - az error handler egy szűk fehérlista (`Retry-After`, `WWW-Authenticate`) szerint átmásolja az `err.res` fejléceit, mást nem.

   A második egységesebb, és nem szivárogtat törzset. A T5 reviewer ellenőrizze.
5. **A 4xx nem logolódik: nem blokkoló, szándékos** (ezt a T4 security 2. pontja kérte, hogy a log ne legyen teleírható). Lezárás a T5-ben: ha a sikertelen bejelentkezés vagy a rate limit miatt audit kell, az legyen `info`/`warn` szintű, saját, korlátozott mezőkészletű sor (`url` mezővel, fejlécek és törzs nélkül). Ne a generikus error handlerben legyen.
6. **A többes számú `authHeaders` (és a `tokenValues`, `sessionHeaders`) nem redaktálódik: nem blokkoló.** A T5a listáján nem szerepelt, és a T4 logolási szabály szerint a fejlécek a valódi nevükkel logolandók. Lezárás:
   - a T5 reviewer ellenőrizze, hogy nincs ilyen nevű logmező;
   - az olcsó javítás (a `headers` és a `values` felvétele a `KEY_DECORATIONS`-be, teszttel) mehet a T5-tel vagy a következő redakciós feladattal, legkésőbb az M3 RunEvent-redaktor előtt.

### Egyéb kockázatok
- **`PROGRESS.md` merge-ütközés:** `git merge-tree main feat/api-hardening` → CONFLICT a `PROGRESS.md`-ben, mert a `main` azóta kapott egy sort. A mai szabály szerint a `PROGRESS.md` az integratoré, ezért rebase-kor az integrator oldja fel. A branch "Folyamatban" és "T5 kötelező" sorai helyett a merge-kori állapotot kell beírni.
  - A `docs/plan/M0.md` automatikusan összefésülődik.
  - Védett fájl nem változott.
- **Process-szintű kezelők:** egy kezeletlen elutasítás mostantól leállítja az api-t (exit 1, fail-closed). A T4 reviewer 4. pontja (`void shutdown(...)`) így leálláskor fatal logot adhat. Ez nem a T5a hatóköre, a T9 előtt rendezendő.
- **`parseJsonBody`:** a T5 route-jainak ezt kell használniuk. Ha egy route közvetlenül a `c.req.json()`-t hívja, az 500-at ad (szivárgás nélkül). A T5 reviewer ellenőrizze.

## Következő lépésnek
- **Security-reviewer** (a terv szerint kötelező): a redakciós szólista és a linearitás, a `SyntaxError` logolása, a `bodyLimit` chunked útja és a fatal handler nem-`Error` ága.
- **Integrator:** a security APPROVE után rebase a `main`-re, a `PROGRESS.md` ütközés feloldása, tesztek, merge.
- **Architect (a T5 előtt):**
  - a hibakód-lista rögzítése (1. kérdés);
  - a törzslimit-politika feljegyzése az M1 import/export feladathoz (2. kérdés);
  - a "Közös technikai keretek" logolási sorának kiegészítése a dekorációs és a szóhatáros (`sid`/`pin`/`otp`) szabállyal (developer 7. pontja).
- **T5 developer/reviewer:** a 4., 5. és 6. kérdés döntései, és a `parseJsonBody` használata a loginon.
- **Következő redakciós feladat:** az 1., 4. és 5. nem blokkoló javaslat (a regex generálása a listából, a tesztduplikáció összevonása).

VERDICT: APPROVE

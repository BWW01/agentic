# M0 T1c – Redakciós utómunka – tester handoff

Branch: `feat/redaction-followups`. Tesztfájl: `packages/shared/test/redact-t1c-qa.test.ts` (új, ~400 sor; a diff a limit alatt).

## Összefoglaló
A T1c mind az öt elfogadási feltétele teljesül. Adverzális próbával sem találtam kijátszható szivárgást a feladat hatókörében. Csak alacsony súlyú, a feltételeken kívüli maradék rések vannak (lent). Parancsok: `bun test` 786 pass / 3 todo / 0 fail, `bun run lint` zöld, `bun run typecheck` zöld.

Ellenőrzőlista:
- ✅ `sk-ant-` lookbehind nélkül: `Bearer%20sk-ant-…`, `key%3Dsk-ant-…`, `Bearersk-ant-…`, JSON-escape-elt `\nsk-ant-…`, idézőjel, `&`, `;`, tab, többszörös kulcs egy szövegben. A logger-en keresztül is.
- ✅ Származtatott kulcsnevek: mind a 9 kért név, plusz kisbetű/nagybetű, NFKC (teljes szélességű `ＰＡＳＳＷＯＲＤ`), zero-width és soft hyphen, `[0]`, számjegy, `b64`/`hex`/`pem`/`Base64`/`Encrypted`, záró `:`/szóköz. A túlredaktálás (`passwordPolicy`, `secretaryName`, `cookieConsent`) rögzítve. `keyboard`, `bypass`, `sessionId`, `sha256`, `x509`, `authMode` láthatók maradnak.
- ✅ `*tokens` és `commitHash` kivételek: számláló marad, nem számláló redaktált; `commitHash`/`commit_hash_2`/`mergeCommitHash`/`commitHash:` csak git-azonosítóval marad; `passwordTokens`, `cookie_tokens`, `secretCommitHash` mindig redaktált.
- ✅ Pino formázó argumentumok: `%j`, `%o`, `%O`, `%s`, vegyes placeholderek, `%%`, több argumentum mint placeholder, `Error` (`%j`, `%s`, merge, önálló), körkörös, BigInt, dobó getter, dobó proxy, `toJSON`, null/undefined merge-slot, child logger, merge-objektum + formázó argumentum együtt, minden szint. 3000 esetes differenciális fuzz (véletlen placeholder-elrendezés, 20000 esettel kézzel is): nulla szivárgás. A pino `quick-format-unescaped` forrásával egybevetve a placeholder-számlálás helyes.
- ✅ Kulcs-cache: 256 karakter még cache-be kerül, 257+ nem (érzékeny sem); 10 000 különböző kulcs után a cache korlátos, az osztályozás a törlés után is helyes.
- ✅ Linearitás: 400k karakteres kulcsok és szövegek (`sk-ant-` ismétlés, hosszú törzs, írásjel, számjegy, minősítő-ismétlés, zárójel, kombináló jelek, szóköz, `%`, `%s`), mind néhány ms alatt (10–25 ms a legrosszabb), a teszt 1,5 s-os kerete bőséges.
- ✅ `bun test`, lint, typecheck zöld.

## Mit csináltam
- Elolvastam a `CLAUDE.md`-t, a T1c tervét, a fejlesztői handoffot, a `redact.ts`-t és a `logger.ts`-t, és a pino formázóját.
- Eldobható próbaszkriptekkel (`/tmp/probe`, nem a repóban) ~100 kulcsnevet, ~20 kódolási változatot, ~50 logger-hívást és időmérést futtattam.
- Új fókuszált tesztfájl, 6 `describe`, a fenti pontokra. Meglévő tesztet nem töröltem és nem gyengítettem. Az alkalmazáskódot nem érintettem.
- Három `test.todo` rögzíti a maradék réseket.

## Nyitott kérdések / kockázatok
Hibák, a feltételeken kívül, mind **alacsony** súlyú:
1. **Alacsony:** a `SENSITIVE_WORDS` nem fedi le a nem-erős szavakból származtatott neveket. Nem redaktált: `tokenValue`, `token_v2`, `TOKEN_V2`, `keyValue`, `signingKeyValue`, `pwdConfirm`, `pwd_confirmation`, `passConfirm`, `authConfirm`, `authValue`, `bearerValue`, `jwtValue`, `access_token_2fa`, `hashValue`. A `passwordConfirm` redaktált, a `pwdConfirm` nem: következetlen. Javaslat: a `pwd`, `token`, `bearer`, `jwt` szavakat is a „tartalmazza” listára, vagy a kulcsnév-számjegy/utótag-levágás kiterjesztése. Repro: `isSensitiveKey('pwdConfirm')` → `false`; elvárt `true`.
2. **Alacsony:** a `base64url` nem szerepel a `KEY_QUALIFIERS`-ben: `keyBase64url`, `keyB64Url` nem redaktált (a `key` utótag nem látszik). Javaslat: `base64url`, `b64url` felvétele.
3. **Információ:** `sk-ant-` kódolt vagy átírt változatai nem egyeznek: `sk%2Dant-…`, `SK-ANT-…`, teljes szélességű `ｓｋ-ant-`, Unicode kötőjel. Valódi Anthropic-kulcs kisbetűs ASCII, tehát nem reális szivárgás.
4. **Információ (nem cél, M3):** a `%s` egyedi `toString`-gel (`{toString(){return 'pw='+X}}`) és a `%j` szöveg-argumentum (`'password=…'`) szabad szöveg, csak tartalomalapú redakciót kap. Ez a dokumentált tervezési korlát és a „Nem cél” lista (szabad szövegű `KEY=value`). `String([secretString])` ugyanígy.
5. **Információ:** `commit_hash_b64`/`commitHash_hex` (minősítővel) is megtartja a git-szerű értéket; az értékellenőrzés miatt ártalmatlan.
6. **Információ:** leetspeak (`passw0rd`) nem redaktált; nem elvárt.

## Következő lépésnek
- A security-reviewer döntsön az 1–2. pont felvételéről (kis javítás, a T4 előtt vagy utána).
- Ha jóváhagyott: integrator merge. A 3 `test.todo` a javítás után valódi teszttel váltható.

VERDICT: APPROVE

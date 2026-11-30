# M0 T1c – Redakciós utómunka – reviewer handoff

Branch: `feat/redaction-followups` (HEAD `7e9d77a`, diff: `git diff main...feat/redaction-followups`).

## Összefoglaló
A T1c mind az öt elfogadási feltétele teljesül, a „Nem cél” listán lévő témákhoz a diff nem nyúl, és nincs blokkoló probléma. Az új kulcsbesorolás nem hoz új szivárgást: egy 120 ezer kulcsos differenciális próbában egyetlen olyan kulcs sincs, amelyet a `main` redaktált, a branch pedig nem. A `hooks.logMethod`-ban a placeholder-számlálás pontosan követi a pino 10.4.0 által használt `quick-format-unescaped` formázót. A fejlesztő és a tesztelő által jelzett maradék rések és túlredaktálások alacsony súlyúak, és később is javíthatók. A merge előtt még a security-reviewer jóváhagyása kell (a terv szerint a T1c security-érintett).

## Mit csináltam
- Átnéztem a teljes diffet (`redact.ts`, `logger.ts`, 5 tesztfájl, `PROGRESS.md`, handoffok), a `CLAUDE.md`-t, a `docs/plan/M0.md` T1c szakaszát és Logolás pontját, valamint a `docs/handoff/M0-T1b-security.md` 1., 3., 5. és 8. találatát.
- Parancsok:
  - `bun test`: 786 pass, 3 todo, 0 fail;
  - `bun run lint`: zöld (eslint és prettier);
  - `bun run typecheck`: zöld.
- Diffméret a `bun.lock` és a `docs/` nélkül: 8 fájl, +767 / −47 sor, ez bőven az 1500 soros limit alatt van. Védett fájl nem változott, és új függőség sincs.
- A próbákat eldobható szkriptekkel futtattam a repón kívül (`/tmp/t1c-review`):
  - **Differenciális próba, `main` és branch:** a `redactValue({ [k]: v })` hívást 120 099 generált kulcsra futtattam (3 elemű kombinációk ebből: `password`, `pass`, `auth`, `key`, `token(s)`, `hash`, `commit`, `url`, minősítők, számjegyek, írásjelek…), mindegyiket 3 értékkel (hexa, string, szám). Az eredmény 0 regresszió: nincs olyan eset, ahol a `main` redaktált, a branch pedig nem.
  - **Elvi ellenőrzés:** egyik érzékeny utótag sem végződik `KEY_QUALIFIERS`-elemre, és fordítva sem. Ezért a régi utótag-, `pass`/`auth`-, `*tokens`- és URL-szabály a levágott `base`-en legalább annyit fog, mint korábban a `normalized`-en. A `commitHash2`, a `commitHash:` és a `commitHashHex` korábban `plain` volt, most `commithash`, tehát csak git-hash értékkel maradnak meg. Ez szigorítás.
  - **`textArgIndexes` és `quick-format-unescaped` összevetése a forrásból:** minden `%`+karakter egy argumentumot fogyaszt, a `%%` egyet sem. Az ismeretlen placeholdernél a pino csak egy karaktert lép, a fejlesztői ciklus kettőt, de ez egyenértékű, mert a második karakter csak `%` esetén számítana, az pedig a `%%` ág. Az objektum-üzenetes ágban a pino minden további argumentumot `stringify`-jal ír ki, ezt a `NO_TEXT_ARGS` lefedi.
  - **`genLog`:** a hook `hook.call(this, args, LOG, level)` formában hívódik, a `method.apply(this, …)` helyes. A child loggerek öröklik a hookot (a tesztek is fedik).

### Az elfogadási feltételek
1. `sk-ant-` lookbehind nélkül (`redact.ts:349`): a `Bearer%20…`, `key%3D…`, `Bearer…` és `\n…` alakokra van teszt. A túlredaktálás (`task-ant-colony` → `ta[REDACTED]`) dokumentált, és teszt rögzíti. Teljesül.
2. Származtatott kulcsnevek: mind a 9 kért név redaktálódik (`redact.test.ts`, `redact-t1c-qa.test.ts`). A túlredaktálás rögzítve van (`passwordPolicy`, `secretaryName`, `cookieConsent`, `authorizationStatus`), és a `*tokens`/`commithash` kivételek működnek. A „tartalmazza” szabály mindkét kivétel előtt fut, ahogy a security handoff kérte. Teljesül.
3. `%j`/`%o` a `hooks.logMethod`-ban (`logger.ts:98-109`, `127-129`): a `log.info('cfg %j', { password })` kimenete `cfg {"password":"[REDACTED]"}`. A szerializálhatatlan argumentumra fail-closed. Teljesül.
4. Kulcs-cache (`redact.ts:255-275`): 256 karakter felett a kulcs nem kerül cache-be. Mindkét oldalra van határteszt (256: igen, 257: nem). Teljesül.
5. A tesztek, a lint és a typecheck zöldek. Teljesül.

### Karbantarthatóság
- A `classifyKey` sorrendje (`redact.ts:213-229`) olvasható, és a JSDoc-ok indokolják a döntéseket. Két kódút van: a „tartalmazza” szabály a `normalized`-en, minden más a `stripKeyDecorations` utáni `base`-en. Az egyetlen kivétel a `pass`/`auth` szóhatár-regex, amely a `cleaned`-en fut. Ez az oka a `dbPassHex` résnek (lásd lent).
- A `trimTrailingNoise` kézi ciklus, a `SENSITIVE_WORD_RE` rövid literálok alternációja, így mindkettő lineáris. A 400 ezer karakteres patologikus esetekre van teszt.
- Az `isKeyCached` és a `redactLogArgs` nincs exportálva az `index.ts`-ből, és a csomag `exports` mezője csak a `.`-ot engedi. A teszthook ezért nem része a publikus API-nak. Rendben.
- `any` nincs. Az egyetlen cast (`as Parameters<pino.LogFn>`) indokolt, mert a pino `LogFn` overloadjait tömbből nem lehet típusosan előállítani.

## Nyitott kérdések / kockázatok

### Blokkoló problémák
Nincs.

### Nem blokkoló javaslatok
1. **`msgPrefix` placeholderrel elcsúsztatja a számlálást** (`logger.ts:103-106`). A pino a hook *után* fűzi a child `msgPrefix`-ét az üzenet elé (`tools.js` `LOG`), a `redactLogArgs` viszont csak az üzenetet látja. Próbával ellenőrizve: a `log.child({}, { msgPrefix: '[%j] ' }).info('x %s', { password })` kimenete `"msg":"[{\"password\":\"fake-pw-zzz\"}] x %s"`, vagyis a jelszó szivárog.
   - Fejlesztő által írt `msgPrefix` kell hozzá, `%j`/`%o`-val, ami valószínűtlen. Ezért alacsony súlyú.
   - Olcsó, fail-closed javítás: a `%s`/`%d`/`%i`/`%f` pozíción álló objektumot ne változatlanul adjuk tovább, hanem `String(arg)` (illetve `Number(arg)`) formában. A `%s` kimenete ugyanaz marad (`Error: boom`), elcsúszott számlálásnál pedig a `%j` legfeljebb egy idézőjeles szöveget ír ki, nyers JSON-t nem.
   - Alternatíva: dokumentálni, hogy `msgPrefix`-ben nem lehet `%`.
   - Javaslom a T4 előtt vagy azzal, ha a security-reviewer is fontosnak tartja.
2. **Maradék rések a kulcsnevekben**: a tesztelő 1–2. pontja, plusz a saját próbáim. Mind alacsony súlyú, és mind későbbre halasztható:
   - `pwdConfirm`, `passConfirm`, `tokenValue`, `token_v2`, `keyValue`: a gyengébb szavak (`pwd`, `token`, `key`) nincsenek a „tartalmazza” listán. Ez szándékos: a `key`/`token` tartalmazás-szabály tömeges túlredaktálást okozna (`keyboard`, `tokenType`). A `pwd` felvehető a listára.
   - `keyBase64url`: a `base64url`/`b64url` hiányzik a `KEY_QUALIFIERS`-ből. Egysoros javítás.
   - `master_key_b64_2`: a minősítő utáni számjegy miatt a minősítő nem vágódik le. A levágási sorrend (számjegy → minősítő → számjegy) lefedné.
   - `dbPassHex`, `dbPass_b64`: a szóhatár-regex nem a levágott alapon fut (`redact.ts:220-223`). A fejlesztői handoff ezt jelezte.
   - Egy záró DEL (`\x7f`) karakter (`'MASTER_KEY\x7f'`): a `main`-en is így volt, nem regresszió.
   - Ezek mind kódban választott kulcsnevek. A támadó által választott kulcsokat (nyers body-dump) a T1b security handoff 3. pontja amúgy is tiltja.
3. **Túlredaktálás, amire a T4/T5/M3 fejlesztőinek figyelniük kell:**
   - a `cookieSecure` (a `COOKIE_SECURE` config logolása), az `apiKeyId`, a `credentialId`, az `apiKeySet` és a `secretsCount` mostantól redaktált;
   - a `claudeAuth` kulcs már a `main`-en is redaktált volt (a `Auth` a szó végén), így ha a T4 a `/health` választ `checks.claudeAuth` kulccsal logolja, az egész blokk `[REDACTED]` lesz.
   - Ezek nem szivárgások, de diagnosztikát vesztünk. A T4 reviewer ellenőrizze.
4. **Tesztduplikáció**: a `redact-t1c-qa.test.ts` (409 sor) jelentős része átfedésben van a fejlesztő `redact.test.ts`/`logger.test.ts` bővítéseivel:
   - a származtatott kulcslisták;
   - a `*tokens`/`commitHash` kivételteszt (`redact.test.ts:450-470` és `redact-t1c-qa.test.ts:140-191`);
   - a 256 karakteres cache-határ (`redact.test.ts:472-483` és `redact-t1c-qa.test.ts:357-366`);
   - az `sk-ant-` alakok.
   - A feladat szerint elnevezett tesztfájl (és a `redact-adversarial.test.ts` „T1b round 2” blokkjai) hosszabb távon nehezen követhető. Javaslat: egy későbbi takarító feladatban a QA-teszteket egységenként (`redact`, `logger`) olvasszuk be, a duplikátumokat töröljük, a 3 `test.todo`-t pedig a rések javításakor valódi tesztre cseréljük. Ez nem blokkol, mert a tesztek helyesek, gyorsak (a teljes suite kb. 3,3 s), és nem gyengítenek meglévő ellenőrzést.
5. **A terv Logolás pontja elavult** (`docs/plan/M0.md:64-67`): nem említi a „tartalmazza” szabályt, a dekoráció-levágást, a lookbehind elhagyását és a formázó argumentumok redakcióját. A számozási eltérést (a T1c cél „7. pont”-ot ír, a kulcs-cache valójában a 8. pont) a fejlesztő is jelezte. Az architect javítsa.
   - ADR nem kell: a SPEC 8.4 csak strukturált JSON logot ír elő, a redakciós szabályokat a terv rögzíti, és a túlredaktálást maga a T1c elfogadási feltétele kéri.
6. **Viselkedésváltozás**: a körkörös `%j` argumentum `[Circular]` helyett teljes egészében `[REDACTED]` lesz. Ez fail-closed, elfogadható, és a fejlesztői handoff dokumentálja.

## Következő lépésnek
- Security-reviewer: a `logMethod` útvonal kijátszhatósága, különösen a fenti 1. pont (`msgPrefix`). Azt is döntse el, hogy a 2. pont gyors javításai (`pwd` a listára, `base64url`) a T4 előtt kellenek-e.
- Integrator: a reviewer részéről merge-elhető, ha a security-reviewer is `APPROVE`-ot ad. Védett fájl nem változott, és nincs új függőség.
- Architect: a `docs/plan/M0.md` Logolás pontjának frissítése, a T1c célban a „7.” helyett „8.”. A 2. pont maradék réseit és a 4. pont tesztösszevonását érdemes egy kis követő feladatba vagy az M3 redakciós munkájába felvenni.
- T4/T5 fejlesztők: lásd a 3. pontot (túlredaktált mezőnevek, `claudeAuth`).

VERDICT: APPROVE

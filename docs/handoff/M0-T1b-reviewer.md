# M0 T1b – Logger redakció megerősítése – reviewer handoff

Branch: `feat/logger-redaction-hardening`, ellenőrzött HEAD: `6d3e786` (`git diff main...HEAD`, 6 commit).

## Összefoglaló
A T1b mind a 8 elfogadási feltétele és az orchestrator 2. körös kérései teljesülnek. Ezek: a `commithash` pontos kulcslistája hexa-ellenőrzéssel, a fail-closed URL-szkenner, az NFKC + `\p{Cf}`, a `passphrase`/`pwd`/`bearer`/`jwt` utótag, a szóhatáros `pass`/`auth`, a `MAX_REDACT_DEPTH` és a frissített terv-sor. A `redact.ts` jól tagolt, a kézi szkenner kommentezett, és a működése helyes: lineáris, és saját próbáimon sem szivárgott. Blokkoló problémát nem találtam. Néhány kisebb rés van (osztálypéldányok, `*tokens` URL-paraméter, `urls` tömb, vegyes kis- és nagybetűs `pAss`), ezeket az M3 RunEvent-író előtt érdemes rendezni.

## Mit csináltam
- Átnéztem a `git diff main...HEAD` teljes tartalmát (`redact.ts`, `logger.ts`, `index.ts`, `.gitignore`, `PROGRESS.md`, `docs/plan/M0.md`, tesztek), valamint a developer (1. és 2. kör) és a tester handoffját.
- Parancsok: `bun test` 481 pass / 0 fail, `bun run lint` zöld (eslint + prettier), `bun run typecheck` zöld.
- `grep redactSecrets`: a teszteken kívül nincs fogyasztó, így az API-törés jelenleg nem okoz kárt.
- Saját próbák a scratchpadban (a repóban nem): osztálypéldány, URL-paraméterek, vegyes kis- és nagybetűs kulcsok, `urls` tömb, fejlécek, `DATABASE_URL` `sslpassword`-del. Az eredményeket lent írom le.
- Kézzel végigkövettem a `redactUserinfo` (redact.ts:216-252) működését. A `runEnd` cache helyes: ha `passStart < runEnd`, akkor a korábbi futás whitespace-mentes, tehát ugyanott ér véget. A jelöltek diszjunktak, a `nextScheme` keresés legfeljebb kétszer fut végig egy szakaszon, így a futásidő lineáris.

### Elfogadási feltételek
1. Kulcsnormalizálás: teljesül (redact.ts:89-99). A nyomtatható ASCII kulcsokra gyors út van, ez helyes, mert ott az NFKC és a Cf-szűrés nem változtat semmin.
2. Érzékeny utótagok, URL-kulcsok, túlredaktálás elleni tesztek, `tokens_used`/`input_tokens`: teljesül (redact.ts:21-69, 143-157). A `classifyKey` sorrendje helyes: a `commithash` pontos egyezése megelőzi a `hash` utótagot, a `*tokens` szabály pedig csak a secret-ellenőrzés után jön.
3. Tartalomalapú redakció (`msg`, `err.message`, `err.stack`): teljesül. Exportált, tiszta függvény. Az `sk-ant-` lookbehind (redact.ts:262) eltér a terv szövegétől, de indokolt (`task-ant-…`) és dokumentált. SPEC-eltérés nincs, ezért ADR nem kell.
4. `__proto__`: teljesül (redact.ts:334-340, `defineProperty`), teszttel.
5. A fail-closed sor tartalmazza a `name`-et és a `time`-ot (logger.ts:33-39). A `time` ISO formátumú, egyezik a pino `isoTime` beállításával (logger.ts:65). Teljesül.
6. `.gitignore`: teljesül.
7. A karakterizációs tesztek frissítve, a KNOWN GAP blokkok átfordítva: teljesül.
8. Teljesítmény: a mérés a handoffban van, +15–45%, a legnagyobb többlet 200k egyedi kulcsnál jelentkezik. A „nem lényegesen lassabb” feltételt a valós, ismétlődő kulcsú logsorokra elfogadhatónak tartom. A regexek mentesek a katasztrofális backtrackingtől: az URL_PARAM névosztálya kizárja a `=`-t, a WORD_BOUNDARY regex fix hosszúságú, végre horgonyzott alternáció.

## Blokkoló problémák
Nincs.

## Nem blokkoló javaslatok
1. **Osztálypéldányok változatlanul mennek át (redact.ts:287-291, 348): ez az M3 RunEvent-írónál fail-open.** Próba: `redactValue({ cfg: new Cfg() })`, ahol a `Cfg` mezői `apiKey` és `password`. Kimenet: `{"cfg":{"apiKey":"sk-zzz","password":"p"}}`, vagyis a `JSON.stringify` után a titok szivárog. A loggerben ez nem gond, mert ott a szerializált soron fut a redakció, és a JSDoc (redact.ts:305-307) is jelzi. A modul viszont kifejezetten a RunEventek redaktoraként készült. Javaslat az M3 előtt (vagy az M3 feladat elfogadási feltételeként): a nem plain objektumok saját enumerálható kulcsait is járja be, vagy `[REDACTED]`-re cserélje őket, vagy a belépési pont végezzen JSON round-tripet. Ezt a tervben is rögzíteni kell.
2. **`*tokens` és `commithash` URL-paraméterként (redact.ts:281-285).** A `redactUrl` az `isSensitiveKey`-t hívja, és ez az értékfüggő kulcsokra `false`-t ad. Ezért a `https://h/x?refresh_tokens=abc&commit_hash=zz` változatlan marad, holott objektumkulcsként mindkettő `[REDACTED]` lenne (nem szám, illetve nem hexa érték). Javaslat: itt a `classifyKey` és ugyanaz az értékszabály fusson, mint a `redactEntry`-ben (redact.ts:351-364).
3. **`urls`/`uris` tömb (redact.ts:69).** A `{ urls: ['postgres://u:pw@h/d?password=x'] }` bemenetből a userinfo redaktálódik, a `?password=x` viszont nem, mert az `urls` nem URL-kulcs. Javaslat: az `urls` és az `uris` kerüljön a listára, a URL-kulcs alatti string-tömb elemei pedig menjenek a `redactUrl`-en.
4. **Vegyes kis- és nagybetűs `pass`/`auth` (redact.ts:50-51).** A `pAss` és a `Db_PaSS` nem érzékeny, és ezt teszt sem rögzíti (csak a `SMTPPASS`). Javaslat: az elválasztó után álló szóra kis- és nagybetűtől független illesztés (pl. `(?:^|[^\p{L}\p{N}])(?:pass|auth)$/iu` az első ágon). A camelCase ág maradhat így. Alacsony súlyú.
5. **Duplikált normalizálás.** A `classifyKey` (redact.ts:144-145) megismétli a `normalizeKey` logikáját, az `isUrlKey` (redact.ts:172-174) pedig a `classifyKey`-től függetlenül dönt. Egy belső `normalizeCleaned(cleaned)` helper és az `isUrlKey = classifyKey(key) === 'url'` megszüntetné az eltérés lehetőségét. A `isWhitespaceCode` kézi táblája (redact.ts:117-132) a `\s`-t tükrözi: érdemes egy teszt, amely a 0–0xFFFF tartományon összeveti a kettőt.
6. **Homályos SPEC-hivatkozások.** A „SPEC 5.x merge reports” (redact.ts:55) és a „SPEC 4.x” (redact.ts:62) helyett pontos szakaszszám kellene.
7. **Teszt-tagolás és redundancia.** A kb. 1100 soros redakciós teszt két fájlban van, a `redact-adversarial.test.ts` blokkjai pedig a review-kör szerint vannak elnevezve (`T1b round 2: …`, 415–632. sor), nem téma szerint. Átfedés van a `redact.test.ts` 428-456. és a `redact-adversarial.test.ts` 594-632. sora (lineáris futásidő), valamint a kulcslisták között. Egy későbbi takarításnál érdemes téma szerint összevonni őket. A falióra-alapú korlátok (1000–3000 ms, 8 helyen) terhelt CI-on flakyk lehetnek. Ms-os műveletekhez a korlát bőséges, de figyelni kell rá.
8. **`PROGRESS.md` (Folyamatban sor) elavult.** Még „újratesztelésre vár” szerepel benne, pedig a tester 2. körben `APPROVE`-ot adott. Az integrator vagy az orchestrator frissítse a merge-nél.

## Ami jó
- Tiszta szétválasztás: a `redact.ts` tiszta modul, a logger egyetlen ponton (`streamWrite`) hívja.
- A kézi URL-szkenner fail-closed és lineáris, a túlredaktálás és a maradék rés (whitespace vagy `://` a jelszóban) őszintén dokumentált és tesztelt.
- Az értékfüggő kivételek (`*tokens`, `commithash`) szűkek és biztonságos irányba hibáznak.
- A mélységkorlát miatt a `redactValue` mély bemenetre sem dob kivételt, így a hívó (M3) biztonságban hívhatja.
- Az exportált API (`redactValue`, `redactString`, `redactUrl`, `isSensitiveKey`, `isUrlKey`, `normalizeKey`, `REDACTED`, `MAX_REDACT_DEPTH`) az 1. pont kivételével alkalmas az M3 RunEvent-írónak.

## Nyitott kérdések / kockázatok
- Az 1. javaslatot (nem plain objektumok) az M3 RunEvent-író feladat elfogadási feltételei közé kell felvenni. Ha ez elmarad, fail-open rés keletkezik.
- A szabad szövegű titkok (`api_key=…` a `msg`-ben) és a `.env`-tartalom felismerése továbbra sem megoldott. Ez a terv szerint nem cél, M3 feladat.

## Következő lépésnek
- Security-reviewer: a párhuzamos értékelés alapján döntsön a 2–4. javaslat súlyáról.
- Integrator: merge, ha a security-reviewer is `APPROVE`-ot ad. Védett fájl nem változott. A `PROGRESS.md`-t frissíteni kell.
- Architect (M3 tervezésekor): az 1–3. javaslat kerüljön a RunEvent-redakció feladatába.

VERDICT: APPROVE

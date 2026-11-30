# M0 T1b – tester handoff

## Összefoglaló
A T1b mind a 8 elfogadási feltétele tesztelve. A security handoff szivárgási listájának minden eleme redaktálódik. Két valódi rés maradt (1. és 2. találat), ezek karakterizációs tesztben rögzítve. Új tesztfájl: `packages/shared/test/redact-adversarial.test.ts` (128 új teszt). Eredmény: `bun test` 374 pass / 0 fail, `lint` és `typecheck` zöld.

## Ellenőrzőlista
1. ✅ Kulcsnormalizálás (kisbetű, `-`, `_`, `.`, szóköz, záró szóköz, tab/NBSP/em space): `API_KEY ` és `api__--..key` is redaktált.
2. ⚠️ Érzékeny kulcsok / URL kulcsok / nem érzékeny párok / `tokens_used`, `input_tokens`: ✅ a felsorolt utótagokra és a `tokens` szabályra. ❌ a `commithash` kivétel rést nyit (1. találat).
3. ⚠️ Tartalomalapú redakció (`msg`, `err.message`, `err.stack`, child binding): ✅ sk-ant- minden vizsgált alakban, IPv6, `@` / `:` / `%40` a jelszóban, jelszó nélküli user, több URL, `postgresql+asyncpg://`. ❌ nyers `/`, `?`, `#` a jelszóban (2. találat).
4. ✅ `__proto__`: megmarad saját tulajdonságként, a prototípus nem szennyeződik, a benne lévő jelszó redaktált.
5. ✅ Fail-closed sor: csak `level`, `time`, `name`, `msg`; a `name` is redaktált; mélyen egymásba ágyazott bemenet nem szivárog.
6. ✅ `.gitignore`: `*.pem`, `*.key`, `credentials*.json` jelen van a diffben.
7. ✅ Karakterizációs tesztek az új viselkedésre frissítve (developer), kiegészítve a "KNOWN GAP" tesztekkel.
8. ✅ Teljesítmény/backtracking: 300k kulcsos objektum kb. 0,3 s; 50k egyedi érzékeny kulcs gyors; a cache 4096 felett törlődik és a besorolás helyes marad; a backtracking tesztek zöldek.

## Találatok

### ❌ 1. `commithash` kivétel: `secret…commithash` nincs redaktálva
A kivétel utótag-illesztés, ezért egy érzékeny szó + `commithash` kulcs kiszivárog.
- Reprodukció: `redactValue({ secretcommithash: 'fake-pw-000' })`, hasonlóan `tokencommithash`, `passwordcommithash`, `apikey_commit_hash`.
- Elvárt: `{ secretcommithash: '[REDACTED]' }`
- Tényleges: `{ secretcommithash: 'fake-pw-000' }`
- Javaslat: a kivétel csak akkor érvényes, ha a normalizált kulcs egyenlő `commithash`-sel, vagy a `commithash` előtt nincs érzékeny utótag/szó (pl. kizárólag `commithash`, `mergecommithash`, `headcommithash` engedőlista). Megjegyzés: a kihasználás kulcsnév-kontrollt igényel, ezért alacsony súlyú.

### ❌ 2. URL jelszó nyers `/`, `?`, `#` karakterrel: semmi nem redaktálódik
A handoff szerint "csak a `/` előtti rész redaktálódik", a valóságban a teljes string változatlan, mert a `[^\s/?#]*@` illesztés meghiúsul.
- Reprodukció: `redactString('postgres://u:p/ss@h/d')`, `…u:p?x@h/d`, `…u:p#x@h/d`
- Elvárt: legalább a jelszó eleje redaktált (pl. `postgres://u:[REDACTED]…`)
- Tényleges: a bemenet változatlanul visszajön.
- Súly: alacsony (a jelszavakat URL-kódolni kell), de fail-open, ezért javasolt: ha `://user:` után nincs illeszkedő `@`, redaktáljuk a `:` utáni szakaszt a következő whitespace-ig.

### Tanácsadó jellegű (nem blokkoló, karakterizációs tesztben rögzítve)
- Nem érzékeny kulcsnak számít: `passphrase`, `bearer`, `auth`, `jwt`, `pass`, `pwd` (a T1b listán nincsenek). A query-paraméterekben a `pass`/`pwd` viszont redaktált.
- Nem normalizált Unicode: záró zero-width space (`apikey​`), fullwidth (`Ｋey`), cirill hasonmás (`аpi_кey`) kijátssza a kulcsillesztést. Javaslat: NFKC normalizálás és a `\p{Cf}` karakterek eltávolítása.
- `redactValue` nagyon mély (100k) bemenetre `RangeError`-t dob; a logger ezt fail-closed kezeli, de az M3 RunEvent-író nem fogja, ha közvetlenül hívja.
- `sk-ant-` közepén zero-width karakter: csak az előtte lévő rész redaktált (a maradék nem titok-prefix).

## Futtatott parancsok
- `bun test`: 374 pass, 0 fail
- `bun run lint`: zöld
- `bun run typecheck`: zöld

## Nyitott kérdések / kockázatok
- Az 1. és 2. találat javítása után a két "KNOWN GAP" tesztet meg kell fordítani (elvárt: redaktált).

## Következő lépésnek
Developer: 1. és 2. találat javítása, a KNOWN GAP tesztek átfordítása, majd újratesztelés.

VERDICT: CHANGES_REQUESTED

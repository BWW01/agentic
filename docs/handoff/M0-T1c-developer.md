# M0 T1c – Redakciós utómunka – developer handoff

Branch: `feat/redaction-followups` (a `main` `5925e6d`-ből). Kódcommit: `41cae35 fix(shared): close redaction gaps from the T1b security review`.

## Összefoglaló
A T1b security-review 1., 3., 5. (csak a `%j`/`%o` rész) és 8. (kulcs-cache) találata javítva, a terv négy elfogadási feltétele szerint.
- Az `sk-ant-` mintából kikerült a lookbehind. A `Bearer%20sk-ant-…`, a `key%3Dsk-ant-…`, a `Bearersk-ant-…` és a JSON-szövegben escape-elt `\nsk-ant-…` is redaktálódik.
- A származtatott kulcsnevek redaktálódnak: `Password2`, `passwordConfirm`, `password_confirmation`, `user[password]`, `secretValue`, `privateKeyPem`, `apiKey1`, `master_key_b64`, `password:`.
- A pino formázó argumentumai (`%j`, `%o`, `%O`) a `hooks.logMethod`-ban redakción mennek át.
- A 256 karakternél hosszabb kulcsok nem kerülnek a kulcs-cache-be.

Eredmények: `bun test` 693 pass / 0 fail (ebből `packages/shared` 535), `bun run lint` zöld, `bun run typecheck` zöld. Diff a `docs/` és a `bun.lock` nélkül: 6 fájl, +355 / −44 sor. Új függőség nincs.

## Mit csináltam

### Változott fájlok
- `packages/shared/src/redact.ts`: lookbehind törölve, új kulcsszabályok, cache-korlát, `isKeyCached` teszthook.
- `packages/shared/src/logger.ts`: `hooks.logMethod` és az exportált `redactLogArgs`.
- `packages/shared/test/redact.test.ts`: az új tesztek nagy része itt van, téma szerint a meglévő `describe` blokkokban.
- `packages/shared/test/logger.test.ts`: két új `describe`: a formázó argumentumok és a `redactLogArgs`.
- `packages/shared/test/redact-adversarial.test.ts`, `logger-edge.test.ts`: az átfordult rögzítések (lásd lent) és 4 új patologikus kulcs a linearitási tesztben.

### 1. `sk-ant-` lookbehind
- `ANTHROPIC_KEY = /sk-ant-[A-Za-z0-9_-]+/g`. Továbbra is literál prefixszel indul, egyetlen karakterosztállyal, tehát lineáris.
- Túlredaktálás tesztekkel rögzítve: `task-ant-colony` → `ta[REDACTED]`, `1sk-ant-fake` → `1[REDACTED]`. A puszta `sk-ant-` törzs nélkül változatlan marad.
- Átfordult tesztek: a `redact.test.ts`-ben a „leaves look-alikes unchanged”, a `redact-adversarial.test.ts`-ben a „prefix inside a word is left alone”.

### 2. Származtatott kulcsnevek (`classifyKey`)
Az új sorrend:
1. **„Tartalmazza” szabály (`SENSITIVE_WORDS`)**: a normalizált kulcs bárhol tartalmazza a `password`, `passwd`, `passphrase`, `secret`, `apikey`, `privatekey`, `credential`, `authorization` vagy `cookie` szót → secret. A lista a security handoff 3. pontjának javaslata. Minden kivétel előtt fut, ezért a `passwordTokens`, a `cookie_tokens` és a `secretCommitHash` redaktálódik.
2. **Dekoráció levágása (`stripKeyDecorations`)**, kézi ciklussal, lineárisan:
   - a záró írásjelek levágása (minden nyomtatható ASCII, ami nem betű és nem számjegy);
   - egy kódolási minősítő levágása (`KEY_QUALIFIERS`: `b64`, `base64`, `hex`, `pem`, `enc`, `encoded`, `encrypted`, `ciphertext`, `raw`, `bytes`);
   - a záró számjegyek és írásjelek levágása.
   - Példák: `password:` → `password`, `user[password]` → `user[password`, `apikey1` → `apikey`, `masterkeyb64` → `masterkey`, `sessiontokenraw` → `sessiontoken`.
   - A minősítő a számjegy-levágás előtt fut, különben a `b64`-ből `b` lenne.
3. A régi szabályok a levágott alapra: `commithash` pontos egyezés → utótagok → szóhatáros `pass`/`auth` → `*tokens` → URL.
   - A `pass`/`auth` regex az eredeti (tisztított) kulcson fut. Ott most a záró számjegyek és írásjelek is levágódnak, nem csak az elválasztók: a `db_pass1` és a `dbPass:` érzékeny.
   - Az `isUrlKey` is a levágott alapot nézi: a `DATABASE_URL_2` URL-kulcs.

**Túlredaktálás (tesztekkel rögzítve):** `passwordPolicy`, `passwordLength`, `secretary`, `secretaryName`, `secretName`, `cookieName`, `cookieConsent`, `authorizationStatus`. Ezek közül a `secretary`, a `secretName`, a `passwordLength`, a `cookieName`, a `secret.name` és a `cookie_name` korábban „nem érzékeny” rögzítés volt. Ezek kikerültek a „nem érzékeny” listákról: a `redact.test.ts`, a `logger.test.ts` és a `logger-edge.test.ts` érintett. A `Password2` „not sensitive (characterization)” rögzítés is kikerült a `redact-adversarial.test.ts`-ből.

**Változatlanul nem érzékeny (teszt):** `keyboard`, `keyId`, `hash_value`, `tokenType`, `sessionId`, `input_tokens`, `commitHash`, valamint `sha256`, `md5`, `x509`, `hex`, `raw`, `bytes`, `keyboard2`, `tokenType1`. Az utóbbiak azt igazolják, hogy a levágás nem tesz érzékennyé semmit önmagában.

**Kivételek (teszt):** `input_tokens: 5` és `inputTokens2: 3` megmarad. `commitHash` és `commit_hash_2` hexa értékkel megmarad. `passwordTokens`, `cookie_tokens` és `secretCommitHash` redaktált.

**URL-paraméterek:** a `redactUrl` az `isSensitiveKey`-t használja, így a `?password2=…&user[password]=…` is redaktálódik (teszt).

### 3. Formázó argumentumok (`hooks.logMethod`)
- Az API-t a telepített pino 10.4.0 forrásából ellenőriztem:
  - `pino.d.ts`: `logMethod?: (this: Logger, args: Parameters<LogFn>, method: LogFn, level: number) => void`, és a hooknak `method.apply(this, …)`-val kell hívnia;
  - `lib/tools.js` `genLog`/`LOG`: melyik argumentum az üzenet;
  - `quick-format-unescaped`: a `%j`/`%o`/`%O` a pino `stringify`-ját használja, a `%s` `String()`-et, a `%d`/`%i`/`%f` `Number()`-t, és minden `%`+karakter egy argumentumot fogyaszt, kivéve a `%%`-t.
- A `redactLogArgs(args)` (`logger.ts`):
  - Az első argumentumot (a merge-objektumot) nem bántja, mert az a JSON-sor mezője lesz, és azt a `streamWrite` redaktálja.
  - Az üzenet indexe 1, ha az első argumentum objektum, `null` vagy `undefined`, különben 0. Ez a pino logikáját követi.
  - Az üzenet utáni minden objektum-argumentumot redaktált, plain másolatra cseréli: `JSON.stringify`, `JSON.parse`, majd `redactValue`. Ez pontosan az, amit a `%j` kiírna, redaktálva. Akkor is cserél, ha az üzenet maga objektum.
  - **Kivétel:** a `%s`/`%d`/`%i`/`%f` által fogyasztott argumentum. Ezek szövegként kerülnek a `msg`-be, és ott tartalomalapú redakciót kapnak. Így a `log.error('failed: %s', err)` továbbra is `failed: Error: boom`.
  - Fail-closed: ha a placeholder-számlálás valamiért nem egyezne a pinóéval, a félreszámolt objektum redaktált másolatot kap, nem nyerset. Kivétel ez alól, ha a hibás számlálás egy `%j` argumentumot `%s`-nek nézne; ezt tesztek fedik (`%%`, ismeretlen `%x`, `%s %j`, `%j %s`).
  - A szerializálhatatlan argumentum (körkörös, BigInt) és a `toJSON` → `undefined` esetén `[REDACTED]` lesz.
  - Gyors út: ha nincs formázó argumentum és az üzenet nem objektum (a tipikus `log.info(obj, 'msg')`), csak egy tömbmásolat.
- Teszt:
  - a kért eset: `log.info('cfg %j', { password })` → `cfg {"password":"[REDACTED]"}`;
  - `%o`/`%O` merge-objektummal és child loggerrel;
  - Error saját mezővel, `toJSON`, körkörös objektum;
  - `%s` és Error;
  - a `redactLogArgs` placeholder-indexelése.
- Mutációs próba: a hook nélkül a 3 logger-teszt elbukik.

### 4. Kulcs-cache
- `KEY_CACHE_MAX_KEY_LENGTH = 256`: a hosszabb kulcsot osztályozzuk, de nem tároljuk. Legrosszabb esetben a cache 4096 × 256 karaktert tart meg.
- Teszthook: `isKeyCached(key)` (`@internal`, csak a `redact.ts`-ből exportált, az `index.ts`-ből nem).
- Teszt: a 257+ karakteres érzékeny és sima kulcs nem kerül a cache-be, a pontosan 256 karakteres igen. Mutációs próba: korlát nélkül a teszt elbukik.

### Linearitás és teljesítmény
- Minden új lépés lineáris: a „tartalmazza” regex rövid literálok horgonyzatlan alternációja, a levágás kézi ciklus, a minősítő egy `endsWith` lista.
- 4 új patologikus kulcs (500k+ karakter) került az adversarial linearitási tesztbe.
- Mérés (5 futás mediánja, `main` vs. branch):
  - 200k elemű tömb: 133 ms vs. 133–151 ms;
  - 200k egyedi kulcs: 121–144 ms vs. 172–177 ms, kb. +20–45%, mert ott minden kulcs osztályozódik.
  - Ismétlődő kulcsoknál a cache miatt a többlet elhanyagolható.

## Nyitott kérdések / kockázatok
- **Viselkedésváltozás:** a körkörös objektum `%j`-vel eddig a pino biztonságos stringify-ján ment át (`[Circular]` jelöléssel). Most a teljes argumentum `[REDACTED]`. Fail-closed, de kevesebb diagnosztikai információt ad. Ha ez zavaró, a `redactValue` körkörös-kezelése felhasználható lenne, de a nem plain objektumok miatt az nem fail-closed (M3, „Nem cél”).
- **`%s` egyedi `toString`-gel:** egy saját osztály `toString()`-je titkot írhat a `msg`-be, és erre csak tartalomalapú redakció fut. Ez a szabad szöveges minták kérdéskörébe tartozik (M3, „Nem cél”).
- **Ismert rés:** a minősítő a `pass`/`auth` szóhatáros szabályban nincs levágva. A `dbPassHex` nem érzékeny, a `db_pass_1` és a `dbPass:` igen. Alacsony kockázat.
- **Túlredaktálás:** a `secretName`/`secretaryName` és a `cookieName`/`cookieConsent` mostantól redaktált. Ha az M3-ban egy titok *nevét* (nem értékét) kell logolni, más mezőnevet kell választani (pl. `envVarName`). A T4/T5 fejlesztők figyeljenek erre.
- **Terv:** a `docs/plan/M0.md` „Közös technikai keretek” Logolás sora nem említi a „tartalmazza” szabályt és a dekoráció-levágást. Nem írtam át, mert a feladat érintett fájljai között nincs. Az architect döntse el, kell-e egységesíteni.
- **Számozási eltérés:** a terv T1c célja az „1., 3., 5., 7. pont”-ra hivatkozik, de a security handoffban a 7. pont a homoglif-kérdés (javítás nem szükséges), a kulcs-cache pedig a 8. pont. Az elfogadási feltételt (kulcs-cache) követtem, a homoglifekhez nem nyúltam. Az architect javítsa a hivatkozást a tervben.
- A security handoff 4. pontja (`SMTPPASS`, `DBPASS`) nem volt scope, nem változott.

## Következő lépésnek
- Reviewer:
  - `classifyKey` sorrendje és a `stripKeyDecorations` (`redact.ts`);
  - a `redactLogArgs` placeholder-számlálása a `quick-format-unescaped`-hez képest (`logger.ts`);
  - az átfordult rögzítések (fent felsorolva) indokoltak-e.
- Security-reviewer: a 3 javított szabály kijátszhatósága, különösen a `logMethod` útvonal (az üzenet indexe, a `%s` kivétel).
- Integrator: védett fájl nem változott, új függőség nincs.

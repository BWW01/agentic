# M0 T5a – tester handoff

## Összefoglaló
A T5a mind a 7 elfogadási feltétele teljesül, alkalmazáskódi hibát nem találtam. Két kis megfigyelés (alacsony súlyú) lent. `bun test`: 1051 pass / 4 skip / 1 todo / 0 fail; lint és typecheck zöld.

## Mit csináltam
Ellenőrzőlista:
- ✅ Hibás JSON → 400 `VALIDATION_ERROR`, a parser szövege és a kamu token sem a válaszban, sem a logban (csonka, rossz content-type, content-type nélkül, érvénytelen escape, üres törzs).
- ✅ `HTTPException` 4xx a saját státusza szerint (400/401/403/404/409/413/429 a fejlesztő tesztjében; 402/405/418/422/451 `BAD_REQUEST` az enyémben), üzenet/`res` nem szivárog, nincs log; 5xx → 500 + log.
- ✅ Törzslimit: pontosan a limitnél átmegy (chunked is), limit+1 → 413 (chunked, deklarált, bájt-alapú ékezetes szöveg, nem létező útvonal); óriási `Content-Length` nyers socketen, törzs nélkül → 413/400.
- ✅ Belső `ZodError` → 500 `INTERNAL` részletek nélkül; kérés-validáció 400 `details`-szel; nem-`Error` dobás → 500, szöveg nincs logban.
- ✅ Fatal kezelők: Error, nem-Error, secret-es elutasítás (cause-lánccal és extra mezőkkel is redaktált), `API_HOST=999.1.1.1` (a meglévő `index.test.ts` zöld), egyszeri exit.
- ✅ Redakció: a terv teljes névlistája + változatok (kis/nagybetű, elválasztó, számjegy, minősítő, NFKC, zero-width); túlredaktálás-pinek; `*tokens`/`commitHash` kivételek; verziózott URL-kulcsok.
- ✅ Linearitás: 400k karakteres patologikus kulcsok (≈1–25 ms).
- ✅ Regresszió: a meglévő tesztek zöldek; a T4-tesztek módosításai (403 `FORBIDDEN`, `hash_value`, `csrf`) szándékosak és a tervvel egyeznek.

Új tesztek (221 sor, a ~250 alatt): `apps/api/test/hardening-qa.test.ts`, `packages/shared/test/redact-t5a-qa.test.ts`. A fejlesztői diff 816 sor (`bun.lock` és `docs/` nélkül).

## Nyitott kérdések / kockázatok
- Alacsony: az `authHeaders` (többes szám) látható marad, mert a `headers` nem dekoráció. Hasonlóan `*Headers`/`*Values` többesek. Javaslat: a T5-ben ne nevezzünk így mezőt, vagy a `headers`/`values` kerüljön a listára.
- Alacsony/info: a nem létező útvonalra küldött túl nagy törzs 413, nem 404 (a fejlesztő dokumentálta).
- Info: a 4xx `HTTPException` fejlécei (`Retry-After`) elvesznek (fejlesztő 5. pont); a T5 rate limitjét ezt figyelembe véve kell megírni.
- A tesztelhetőség határa: éles törzset olvasó route a T5a-ban nincs, a limitet tesztútvonalakon, valódi `Bun.serve`-en át ellenőriztem.

## Következő lépésnek
Reviewer és security-reviewer; az architect rögzítse a hibakódokat és a limitet (fejlesztői 1., 2. kérdés).

VERDICT: APPROVE

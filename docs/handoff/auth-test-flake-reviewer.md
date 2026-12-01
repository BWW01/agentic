Átnézett commit: c465288fd01bb6c541c3d1f3c08cd1046dfaf34f

## Összefoglaló
Egyetlen tesztesetet érint, alkalmazáskód nélkül. Az új index mindig az aláírásban van, mindig valódi bájtot változtat, és a teszt nem gyengült.

## Blokkoló problémák
Nincs.

## Nem blokkoló javaslatok
- Az index 10 az aláírás első 43 karakterén belül van; ez csak azért igaz, mert a HMAC-SHA256 mindig 44 karakteres base64 (32 bájt). Ha az algoritmus változik, érdemes újragondolni.

## Ami jó
- Index: a token base64url (43 karakter, nincs `.`), az aláírás szabványos base64 (nincs `.`), ezért `lastIndexOf('.')` pontosan az elválasztót találja. +10 az aláírás 44 karakteréből (43 adat + `=`) a 11. karakter, tehát a belsejében van.
- Bájtváltozás: a 11. karakter mind a 6 bitje jelentős (a kitöltő bitek csak az utolsó adatkarakterben vannak). `flipped` A→B, minden más→A, így a karakter mindig más, a dekódolt bájt is más.
- Nem gyengült: ugyanaz az elvárás (401), ugyanaz a hat hamisított süti, az eset megmaradt és determinisztikus lett.
- Ellenőrzés: `bun test apps/api/test/auth.test.ts` 10 egymás utáni futásban 32 pass / 0 fail; lint és typecheck zöld.

VERDICT: APPROVE

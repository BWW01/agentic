# M0-T5 – Bejelentkezés – tester handoff

Branch: `feat/api-auth`. Tesztek: `apps/api/test/auth-qa.test.ts` (új, 104 sor prettier után).

## Összefoglaló
A T5 minden elfogadási feltétele és a PROGRESS.md T5-ös blokkoló pontjai teljesülnek. Hibát nem találtam, csak két alacsony súlyú megfigyelést (lent). A T8 által feltételezett szerződés mind a hat pontban egyezik a valós app viselkedésével.
`bun test` 1228 pass / 0 fail, `bun run lint` és `bun run typecheck` zöld. A diff (`bun.lock` és `docs/` nélkül): +1365/-48 = 1413 sor.

## Mit csináltam
Ellenőrzőlista (✅ = igazolva teszttel vagy eldobható szkripttel):
- ✅ login 200 + aláírt, HttpOnly, SameSite=Strict, Max-Age=604800, Path=/ cookie; `Secure` csak `COOKIE_SECURE=true` esetén
- ✅ rossz / üres (400) / 1024 (401) / 1025 (400) / unicode / NUL jelszó; hibás JSON 400, text/plain és hiányzó CT 415, `application/jsonx` 415, nagy törzs 413
- ✅ cookie: módosított, aláíratlan, rossz kulcsú, üres aláírás, `__Secure-` előtag, hibás %-kódolás, duplikált: mind 401; 7 nap -1 ms érvényes, pontosan 7 nap lejárt (injektált óra); logout után 401; a tárolt hash != token
- ✅ alapértelmezett tiltás: ismeretlen útvonal/metódus, `/auth//me`, `/AUTH/me`, `/auth/me/`, `OPTIONS` mind 401; `HEAD /health` 200
- ✅ CSRF: idegen origin, `null`, üres, más port, hasonmás host, `cross-site`/`same-site`/`none`: 403; saját origin és fejléc nélküli: 200
- ✅ rate limit: a 6. hiba 429 + `Retry-After: 60`, a jelszót nem ellenőrzi (helyes jelszóval is 429); +59 s -> `Retry-After: 1`; +60,001 s után újra engedett; 20 párhuzamos kérésből 5 jut át; 4 hiba + siker nullázza a számlálót
- ✅ env: hiányzó/hibás `ADMIN_PASSWORD_HASH`, rövid `SESSION_SECRET`, hibás `COOKIE_SECURE`: exit 1, csak a változó neve és fix üzenet (értéket nem ír ki)
- ✅ `hash-password`: stdout egyetlen sor, a `bun --env-file` körút után a hash `$argon2id$`-val kezdődik és `Bun.password.verify` igaz (ékezetes és emoji jelszóval); üres és 1025 karakteres bemenet exit 1
- ✅ logok: sem a jelszó, rossz jelszó, hash, secret, token, `as_session` nem szerepel a logban (teljes flow)

### T8 kompatibilitás (valós app, `app.request()`)
1. Logout `POST /auth/logout`, body és Content-Type nélkül, same-origin fejlécekkel: **200** (nem 415), utána `/auth/me` 401. ✅
2. Login JSON `{password}`: 200 + `{authenticated:true}`; `application/json; charset=utf-8` is elfogadott. ✅
3. Login 401 mindig `INVALID_CREDENTIALS` (hibás jelszó). Más login-401 nem létezik (CSRF 403, séma 400). ✅
4. `/auth/me` kizárólag 200 vagy 401. ✅
5. 429 `Retry-After` egész másodpercben (`60`, `1`); a T8 `parseRetryAfter` regexe elfogadja. ✅
6. Same-origin fetch (Origin + `Sec-Fetch-Site: same-origin`) átmegy. A böngésző mindig küld Origin-t a POST-nál; a Host-ot a proxy megtartja, ezért a dev proxy (3000-es port) is átmegy, ezt valódi proxyn nem próbáltam. ✅
Megjegyzés: lejárt/érvénytelen cookie-val a `POST /auth/logout` 401 (nem 200); a T8 `onUnauthorized` ilyenkor a loginra irányít, ez elfogadható.

## Nyitott kérdések / kockázatok
- **Alacsony:** a regexnek megfelelő, de értelmetlen hash (pl. `$argon2id$v=19$m=8,t=1,p=1$abc$def`) átmegy az indítási validáción; minden login 500 `INTERNAL` (a hash nem kerül logba), és a próbálkozás a limitbe is beleszámít. Javaslat: indításkor próbaverify. A kezelhető hiba a `hash-password` használata, ezért nem blokkoló.
- **Info:** az `Origin` sémáját nem hasonlítja (`https://localhost` a `http://localhost` kérésre átmegy) és csak a hostot (`http://evil.com@localhost` host=localhost; böngésző ilyet nem küld). A dokumentált, indokolt döntés; a security-reviewer ítéletére tartozik.
- Nem ellenőriztem: valódi Nuxt dev proxy, `Bun.serve` HTTP, TTY-prompt (kézi), Compose-oldali `$` kezelés (T9).
- A tesztfájl a ~80 soros kerethez képest 104 sor (a prettier kibontotta a táblázatokat).

## Következő lépésnek
Reviewer és security-reviewer (kötelező). A T9-nél a Compose `ADMIN_PASSWORD_HASH` újraellenőrzés.

VERDICT: APPROVE

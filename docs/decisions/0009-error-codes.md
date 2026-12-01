# 0009 – Az API hibakódjai

**Státusz:** elfogadva (2026-12-01, developer, M0-T5; a T5a reviewer 1. nyitott kérdése alapján)

## Kontextus
A SPEC 6. csak a hibaformátumot rögzíti (`{ error: { code, message, details? } }`), kódlistát nem. A T4 és a T5a már bevezetett kódokat (`VALIDATION_ERROR`, `NOT_FOUND`, `PAYLOAD_TOO_LARGE`, `BAD_REQUEST`, `INTERNAL`), a T5 újakat hoz (`UNAUTHENTICATED`, `INVALID_CREDENTIALS`, `UNSUPPORTED_MEDIA_TYPE`, `RATE_LIMITED`). A frontendnek (T8) egy zárt listára van szüksége, hogy a hibákat típusosan kezelje.

## Döntés
A teljes lista a `packages/shared/src/errors.ts` `API_ERROR_CODES` konstansában van. Új kód csak ennek a listának és ennek az ADR-nek a bővítésével vehető fel.

| HTTP | Kód | Mikor |
|---|---|---|
| 400 | `VALIDATION_ERROR` | csak a kérés-validáció (`parseJsonBody`): hibás JSON (`details` nélkül) vagy sémahiba (`details`: `path`, `code`, `message`, a bemeneti érték nélkül) |
| 401 | `UNAUTHENTICATED` | nincs, hamis, lejárt vagy visszavont session (alapértelmezett tiltás) |
| 401 | `INVALID_CREDENTIALS` | `POST /auth/login` rossz jelszóval |
| 403 | `FORBIDDEN` | CSRF: nem same-origin nem-GET kérés; vagy a `Host` nincs az `ALLOWED_HOSTS` listán (DNS rebinding elleni védelem, M0-T9) |
| 404 | `NOT_FOUND` | ismeretlen útvonal (bejelentkezve) vagy nem létező erőforrás |
| 413 | `PAYLOAD_TOO_LARGE` | a törzs nagyobb 1 MiB-nál |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | törzset olvasó végpont nem `application/json` content-type-pal |
| 429 | `RATE_LIMITED` | login throttling; a válasz `Retry-After` fejlécet is ad (másodperc) |
| egyéb 4xx | `BAD_REQUEST` | bármely más 4xx `HTTPException` (fail-closed tartalék) |
| 500 | `INTERNAL` | minden más, beleértve a belső `ZodError`-t és az 5xx `HTTPException`-t |

- Az üzenet mindig fix magyar szöveg, a kliens vagy a kivétel szövege soha nem kerül bele.
- A `/health` 503-as válasza nem hibaformátum, hanem a health-szerződés (ADR 0005).
- A 4xx válaszok nem kerülnek az error logba. A login kivétel: a sikertelen és a sikeres bejelentkezés fix szövegű `warn`/`info` audit sort ír, mezők nélkül.

## Következmények
- A T8 api-kliense a kódokra ágazhat el (pl. `UNAUTHENTICATED` → login oldal, `RATE_LIMITED` → `Retry-After` kijelzése).
- Új kód felvétele ADR-módosítással jár; ez szándékos, hogy a kliens és a szerver ne térjen el.
- A 401-nek két kódja van: a kliens így meg tudja különböztetni a „lejárt a session” és a „rossz jelszó” esetet.

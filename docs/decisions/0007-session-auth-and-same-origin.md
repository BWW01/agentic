# 0007 – Session-kezelés és same-origin útvonalak

**Státusz:** elfogadva (2026-11-30, architect, M0 tervezés)

## Kontextus
SPEC 5.7: egyetlen admin, `ADMIN_PASSWORD_HASH` (argon2) és HTTP-only session cookie. A SPEC 10. fejezete `SESSION_SECRET`-et is felsorol. Nincs eldöntve, hogy a session állapotmentes (aláírt cookie) vagy szerveroldali legyen, és az sem, hogyan éri el a frontend az api-t.

## Opciók
1. Állapotmentes, aláírt cookie lejárattal. Egyszerű, de kijelentkezéskor szerveroldalon nem érvényteleníthető.
2. **Szerveroldali `sessions` tábla**, a cookie-ban egy véletlen token, a DB-ben csak a token hash-e.

## Döntés
- **Jelszó-ellenőrzés:** `Bun.password.verify` (argon2id PHC stringet felismer, nincs új függőség; https://bun.com/docs/runtime/hashing). A hash előállításához a repó ad egy scriptet: `bun run hash-password`.
- **Session:** `sessions` tábla (`id uuid`, `token_hash text unique`, `created_at`, `expires_at`). A token 32 véletlen bájt. A DB-ben a token SHA-256 hash-e van. A cookie-t a `SESSION_SECRET`-tel aláírjuk (Hono signed cookie). A TTL fix 7 nap. Kijelentkezéskor a sor törlődik. A lejárt sorokat lazán takarítjuk (login során).
- **Cookie:** név `as_session`, `HttpOnly`, `SameSite=Strict`, `Path=/`. A `Secure` attribútum a `COOKIE_SECURE` env-től függ (alapértelmezés `false`, mert localhoston HTTP-n fut). Ez **új env változó** a SPEC 10. fejezetéhez képest.
- **Alapértelmezett tiltás:** az auth middleware minden útvonalat véd, kivéve a `/health`-et és a `POST /auth/login`-t. Így a később felvett végpontok automatikusan védettek.
- **CSRF:** a `SameSite=Strict` mellett a nem-GET kéréseknél Origin-ellenőrzés (Hono `csrf` middleware; a fejlesztő a dokumentációból ellenőrzi).
- **Same-origin:** a böngésző mindig egy originről kér. Élesben a Caddy a `/api/*` kéréseket a prefix levágásával az `api`-hoz továbbítja (a WebSocket a `/api/ws/*`-on megy majd), minden mást a `web`-hez. Fejlesztésben a Nuxt dev proxy a `/api`-t a `http://localhost:3001`-re irányítja. Az api útvonalai prefix nélküliek (`/health`, `/auth/login`, ahogy a SPEC 6. írja). Így nincs szükség CORS-ra.

## Következmények
- A kijelentkezés valóban érvényteleníti a sessiont, és később listázható vagy visszavonható.
- A `sessions` tábla az első migrációba kerül (ADR 0008).
- Az argon2 hash `$` karaktereket tartalmaz. A Bun `.env` betöltője és a Docker Compose változóhelyettesítése is értelmezheti ezeket, ezért a `hash-password` script olyan formában írja ki az értéket, amely mindkét helyen változatlanul megmarad, és ezt teszt vagy dokumentált kézi ellenőrzés igazolja.
- Brute-force elleni rate limitet a SPEC nem ír elő. Javaslatként szerepel a nyitott kérdések között.

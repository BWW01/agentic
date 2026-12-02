# pre-m1-hardening – tester

Átnézett commit: 8d95fa6a17a4d2f6fb8d2129c711252b4bbe9371

## Összefoglaló
A 11 pont ellenőrizve. `bun test` (1460 pass, 25 skip DB nélkül), `bun run lint`, `bun run typecheck` zöld.
A `bun run test:db` egy eldobható compose `db` ellen (külön projektnév, env fájl a repón kívül) lefutott: 1475 pass, 0 fail, 1 todo.
Nincs hiba. Egy ellenőrzés függőben, lásd lent (valódi DB elleni rossz jelszavas `db:migrate`), mert a Docker menet közben elérhetetlenné vált.

## Mit csináltam
1. Host middleware: nyers socketes próba valódi `Bun.serve` + a valódi `createApp` ellen (VPN-only allowlist): `Host: x:99999` és HTTP/1.0 Host nélkül = 403; 200 kérés után 0 logrekord; 127.0.0.1[:port] és [::1][:port] = 200; 127.0.0.2, 0x7f000001, [::ffff:127.0.0.1] = 403. Nincs 500. ✅
2. Loopback: lásd fent, a Caddy lista nem változott. ✅
3. `db:migrate` hibaüzenet: zárt porton `... (ECONNREFUSED)`, a jelszó/URL nincs a kimenetben. A 28P01 eset a fejlesztő hamis-Postgres tesztjén (a teljes `test:db` futásban zöld). ⏳ A valódi DB elleni rossz jelszavas próba függőben (Docker elérhetetlen).
4. Teszt-DB guard: `database|db|user|options` query paraméter (kis-nagybetű is) elutasítva; `_test` végű `DATABASE_URL` elutasítva; a nem-`_test` `TEST_DATABASE_URL` továbbra is elutasított. ✅
5. UI health poll (5 s / 4 s timeout, abort): unit tesztek zöldek. ✅
6. Login `role="alert"`, fókusz: unit és statikus tesztek zöldek (DOM-os próba nincs, ismert korlát). ✅
7. "A szerver nem érhető el": tesztek zöldek. ✅
8. T8 másolat / `auth-contract.test.ts`: zöld. ✅
9. `apiError(code: ApiErrorCode)`: typecheck és tesztek zöldek. ✅
10. Lint szabályok: eldobható `routes/zz-probe.ts` fájlon a `c.req.json()`, `c.req.raw` (no-restricted-syntax) és a lebegő Promise (no-floating-promises) jelez; a fájl törölve. ✅
11. `docs/dev-setup.md`: átolvasva, összhangban a kóddal. ✅

Kód vagy teszt nem módosult. Az eldobható compose db a 127.0.0.1:15432 porton futott (override fájllal, mert a 5432-t a fejlesztői db foglalja); az env fájl a scratchpadből eltűnt (nem maradt hátra).

## Nyitott kérdések / kockázatok
- Docker a WSL-ben elérhetetlen lett a futás közben. A `qa-premh` compose projekt (`qa-premh-db-1`) lebontása nem sikerült, ezt Docker elérhetősége után kell megtenni: `docker compose -p qa-premh down -v`. A `dms-tenants-*` konténereket nem érintettem.
- Valódi DB elleni rossz jelszavas `db:migrate` nem futott; az integrációs teszt lefedi.
- Védett fájlok elavult kommentjei (`docker-compose.yml:48`, `.env.example:33-34`) emberi javítást igényelnek (a developer is jelezte).
- Host próba: az absolute-form target authority-ját a Bun figyelmen kívül hagyja (dokumentált), ezért a Host fejléc dönt.

## Következő lépésnek
Integrator: a `qa-premh` projekt lebontása után merge; a védett fájl kommentek emberi felvétele.

VERDICT: APPROVE

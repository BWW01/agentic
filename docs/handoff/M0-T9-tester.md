# M0-T9 – Teljes compose stack – tester

Ellenőrzött commit: `5cfe11227662d7a95b96872dbd446a8bfc1ae022` (`feat/compose-stack`). Kódot és tesztet nem módosítottam.

## Összefoglaló
Az M0 end-to-end ellenőrzést Dockerrel (külön projekt: `astest9`, eldobható env fájl a worktree-n kívül) újrafuttattam, minden pont zöld. `bun test` 1429 teszt, 0 fail (25 skip DB nélkül); `bun run test:db` a compose DB-n 1418 pass, 0 fail; lint és typecheck zöld. Hiba nincs.

## Mit csináltam
Az 8080 és 5432 port szabad volt, a `dms-tenants-*` konténerekhez nem nyúltam. Env: véletlen DB-jelszó, `SESSION_SECRET`, admin jelszó; a hash `bun run hash-password`-del stdin-en (egy sor; a pipe-os mód a teljes bemenetet jelszónak veszi, ez dokumentált). Értékeket nem írtam ki.

- ✅ `docker compose up --build --wait`: db, api, web, caddy fut; api és db healthy.
- ✅ Publikált portok: csak `127.0.0.1:8080` (caddy) és `127.0.0.1:5432` (db); a web csak EXPOSE; 3000/3001 a hoston nem figyel.
- ✅ `bun run runner` a hoston (a valódi `claude` CLI-vel, kimenet nélkül): `runner started`.
- ✅ Login `localhost:8080`-on: rossz jelszó 401; jó jelszó 200 + HttpOnly cookie; `/api/auth/me` 200; logout 200; utána `/me` 401.
- ✅ `$` a hashben túlél a Compose-on (a jó jelszavú login 200).
- ✅ `/api/health`: status ok, db ok, runner ok, claudeAuth ok.
- ✅ SIGTERM a `bun run runner`-nek: `runner shutting down`, árva folyamat nincs; a `/health` a jelzéstől számított 12 s-nál `degraded`/`runner: stale` (az utolsó heartbeat már pár másodperces volt).
- ✅ A gyökér `runner` script továbbítja a SIGTERM-et (ld. fent).
- ✅ `bun run test:db` a compose DB ellen: 1418 pass, 1 todo, 0 fail.
- ✅ Idegen `Host`: 403 a `/` és az `/api/health` útvonalon is.
- ✅ Biztonsági fejlécek `/` és `/api/health` esetén: CSP (a webnél hash-es, az api-nál `default-src 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`; nincs `Server`.
- ✅ Az image-ekben (api, web, caddy, postgres) nincs `.env*` vagy `*.key` fájl.
- ✅ Hibás `ADMIN_PASSWORD_HASH`: az api exit 1-gyel újraindul-ciklusba kerül, a log csak `invalid environment: ADMIN_PASSWORD_HASH` (+ fix üzenet); a hibás érték nem szerepel a logban.
- ✅ Takarítás: `down -v --rmi local`, nincs maradék konténer/volume; az env fájlok `shred`-elve.
- ✅ `bun test`, `bun run lint`, `bun run typecheck` zöld.

## Nyitott kérdések / kockázatok
- Böngészős kattintásos E2E nem volt (ahogy a developer handoff is jelzi); az embernek egyszer kézzel érdemes végigmennie.
- A `/health` a `stale` állapotot a heartbeat 15 s-os korhatáránál mutatja; a UI poll miatt legfeljebb ~25 s a megjelenítés (ADR 0005/T8).
- A developer kérdései (`ALLOWED_HOSTS` és a `127.0.0.1`, image digest-pinning) emberi döntést igényelnek.

## Következő lépésnek
Reviewer és security-reviewer verdiktje után az integrator rebase-el és merge-el (védett fájlok: az ember előre jóváhagyta).

VERDICT: APPROVE

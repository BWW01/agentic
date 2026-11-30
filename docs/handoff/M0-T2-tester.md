# M0 T2 – Drizzle séma – tester handoff

## Összefoglaló
Az elfogadási feltételeket a kódon és a SPEC 4.1/7.7 alapján önállóan ellenőriztem. Minden feltétel teljesül, blokkoló hibát nem találtam. Két alacsony súlyú észrevétel van (lent). `bun test` 619 pass / 0 fail, `bun run lint` és `bun run typecheck` zöld.

### Ellenőrzőlista
- ✅ SPEC 4.1 táblák és mezők (12 tábla + `runner_heartbeat`, `sessions`), a `projects.slug` (text, not null, unique, kebab-case check) is. A mezők, típusok és nullable-ek a SPEC-et követik. A SPEC-ben nem szereplő extra: `agent_versions.id` (PK, a FK miatt kell), `(agent_id, version)` unique, plusz FK-indexek; ezek a szemantikát nem változtatják.
- ✅ Alapértékek: `auth_mode=subscription`, `merge_policy=auto_merge`, `max_auto_merge_lines=1500`, `protected_paths` = SPEC 7.7 lista, `agents.max_turns=30`, `workflow_stages.max_loops=3`.
- ✅ Enumok Postgres enumként, értékeik szó szerint egyeznek a SPEC-kel (Task, Run, StageExecution, verdict, RunEvent, Approval, Job, workspace_type, auth_mode, merge_policy). `jobs.type` text (SPEC szerint).
- ✅ `runner_heartbeat` (ADR 0005) és `sessions` (ADR 0007) megvan.
- ✅ Indexek/uniquek: `run_events(run_id, id)`, `jobs(status)`, `agents.slug` unique, `sessions.token_hash` unique (DDL-szinten is ellenőrizve), `projects.slug` unique.
- ✅ `createDb(url)`: postgres + drizzle-orm/postgres-js, `close()` működik (kapcsolat nélkül és kétszer hívva is). Import-időben nincs kapcsolat (külön processzben, PGHOST-ra mutató hamis listenerrel igazolva).
- ✅ Enum-értékek TS konstansként exportálva, a konstans-modul függőségmentes.
- ✅ `drizzle.config.ts` a `./migrations` mappára mutat; a mappa nem létezik.
- ✅ `bun test`, `lint`, `typecheck` zöld.

## Mit csináltam
- Új teszt: `packages/db/test/qa.test.ts` (33 teszt): drizzle config (out, nincs `dbCredentials`), a `migrations` mappa hiánya, import-idejű kapcsolat nélküliség (subprocess), rosszul formázott URL-ek (nem szám port, hibás IPv6, üres host, hibás százalékkódolás, nagybetűs séma, vezető szóköz) mellett a jelszó nem szivárog a hibába, null/undefined/szám bemenet elutasítása, `close()` idempotencia, slug éles esetek (ékezetes, CJK, tab, CRLF, NUL, `..`, `\`), nagyon hosszú slug, backtracking-teszt, a DDL-ben a slug check/unique/index constraintek.
- Alkalmazáskódot nem módosítottam.
- Parancsok: `bun test` (619 pass, 0 fail), `bun run lint` (zöld), `bun run typecheck` (zöld).

## Nyitott kérdések / kockázatok
Hibák (alacsony súly, nem blokkoló, a teszt nem rögzíti őket hibás viselkedésként):
1. `createDb('postgres://')` (üres host/user/db) átmegy a validáción, és a postgres.js ilyenkor a `PG*` környezeti változókra/localhostra esik vissza. Pont ezt akarta a validáció megelőzni. Elvárt: hibát dob. Reprodukció: `createDb('postgres://')` hibátlanul visszatér. Javaslat: `new URL(url).hostname` ellenőrzése.
2. A szintaktikailag hibás URL-ek (pl. `postgres://u:pw@host:notaport/db`) a postgres.js saját hibáját kapják (`Invalid URL`, `URI error`), nem a `Invalid database URL` üzenetet. A jelszó nem szivárog (tesztelve), csak az üzenet inkonzisztens. A záró `\n`-es URL is átmegy.

Megfigyelések (a developer handoffja már jelzi őket): nincs maximális slug-hossz (az 5000 karakteres slug érvényes); az `ON DELETE` NO ACTION, a nullability-döntések és a `workflows` 1:1 emberi/reviewer döntésre várnak; valódi PG16-on a séma még nem futott (T3-ban esedékes, Docker); a `drizzle-kit/api` kevéssé dokumentált felület.

## Következő lépésnek
Reviewer: a "Nyitott kérdések" és a fenti 1. pont mérlegelése. Utána T1c, majd T3 (védett fájlok, emberi jóváhagyás).

VERDICT: APPROVE

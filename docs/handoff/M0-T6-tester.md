# M0-T6 – Runner heartbeat – tester handoff

## Összefoglaló
Az `apps/runner` megfelel a T6 elfogadási feltételeinek, a SPEC 7.1/7.5 és az ADR 0005 szerint. Hibát nem találtam. Két kisebb, nem blokkoló megfigyelés a "Nyitott kérdések" alatt. Az egyetlen nem ellenőrizhető elem a valódi DB-vel futó `/health` (nincs DB a gépen).

## Mit csináltam
Ellenőrzőlista:
- ✅ `bun run runner` script a gyökérben, a gyökér `.env`-et tölti (`--env-file=../../.env`). Hibás env: `invalid environment: DATABASE_URL`, exit 1, érték nélkül (`index.test.ts`, `env.test.ts`).
- ✅ Azonnali első heartbeat és CLI-ellenőrzés, 5 s / 60 s ütem (fake timerrel), az írások és a checkek nem fedik egymást.
- ✅ DB-hiba: `warn`, újrapróbálás a következő ticken, a runner nem lép ki, helyreálláskor `info`.
- ✅ Leképezés (ADR 0005): `claude.ai` és `oauth_token` → `ok`; `api_key` stb. → `unsupported_method`; exit 1 → `not_logged_in`; ENOENT, timeout, hibás/részleges JSON, exit 2 és szignál (`null`) → `error`.
- ✅ Whitelist: a tárolt objektumnak pontosan az 5 kulcsa van. Az email, orgName és configDirectory soha nem kerül bele, és a `message` fix szöveg (ellenőrizve szintetikus adattal).
- ✅ `ANTHROPIC_API_KEY` hiányzik a gyerek env-jéből, a bemenet nem módosul (a kisbetűs változat Linuxon külön változó, megmarad, ez helyes).
- ✅ Kompatibilitás az api-val: a runner kimenetét JSON-roundtrip után átadtam az api `evaluateHealth`-jének (`/home/richrd/.claude/jobs/c407262a/tmp/compat.test.ts`). Mind a 9 eset (UTC Z, `+02:00` eltolás, `null`, exit 1, hibás JSON, ENOENT, timeout, exit 2, szignál) a várt státuszt adta, egyik sem `unknown`. A `loginExpiresAt` UTC `…Z` alakra normalizálódik.
- ✅ `stop()`: törli az időzítőket, megszakítja a CLI-t, nincs több írás, és a leállás utáni írási hiba nincs logolva.
- ✅ SIGTERM/SIGINT → exit 0 (`index.test.ts`, gyerekfolyamat).
- ✅ Secret a kimenetben: az index tesztek szerint a szintetikus jelszó és API kulcs nem jelenik meg.
- ✅ Nem cél betartva: a runner nem pollozza a `jobs` táblát és nem ír WebSocketet. A `claude` CLI-t nem futtattam.
- ⚠️ Nem ellenőrizhető: a `/health` `runner.status = ok` valódi DB-vel, és a `stale` leállítás után kb. 15 s-mal (DB-s integrációs teszt kihagyva, `TEST_DATABASE_URL` nincs).

Új tesztek (`apps/runner/test/exec.test.ts`, +21 sor):
- 1 MiB feletti kimenet: a folyamat megáll, `exitCode: null`, csonka stdout.
- már megszakított `AbortSignal`: elutasítás.

Throwaway-próbák (`/home/richrd/.claude/jobs/c407262a/tmp/`): a 3 MB-os kimenet a `checkClaudeAuth`-ban `error`-t ad (`exited with an unexpected code` szöveggel, nem az "invalid JSON"-nal). Egy előre megszakított signal a `runCommand`-ban elutasít, a `checkClaudeAuth` ezt `error`/`could not be started` állapotra képezi.

Parancsok a worktree-ben: `bun test` zöld (a bővítés előtt 919 pass / 7 skip / 3 todo / 0 fail, utána a runner csomag 64 pass / 3 skip), `bun run lint` zöld, `bun run typecheck` zöld. Diff `bun.lock` és `docs/` nélkül: 1443 + 21 = 1464 sor (limit 1500).

## Nyitott kérdések / kockázatok
- Alacsony: túl nagy kimenetnél (maxBuffer) a tárolt `message` "unexpected code", ami félrevezető, de a státusz (`error`) helyes. A `/health` amúgy sem mutatja a `message`-et.
- Alacsony: a fejlesztő 1., 2., 9. nyitott kérdése (csak `ANTHROPIC_API_KEY` törlése, teljes env a gyereknek, SIGTERM a `bun --filter` szülőnek) továbbra is nyitott. Ezek M3 és security-review témák, nem T6 hibák.
- A valódi DB-s ellenőrzés a T3 merge után vagy a T9-ben pótolandó.

## Következő lépésnek
Reviewer és security-reviewer (a runner érintett: shell, env). Az integrator a `PROGRESS.md`-t merge-kor frissíti.

VERDICT: APPROVE

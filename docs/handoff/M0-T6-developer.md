# M0 T6 – Runner: heartbeat és CLI-állapot – developer handoff

Branch: `feat/runner-heartbeat` (a `main` `8846b5b`-ből, külön worktree-ben). Commitok:
- `feat(runner): add heartbeat loop and claude auth status check`
- `docs(handoff): add M0-T6 developer handoff`

## Összefoglaló
Elkészült az `apps/runner` workspace. A `bun run runner` a gyökérből indul, a gyökér `.env`-et tölti be, és két dolgot csinál:
- induláskor, majd 5 s-onként upsertel a `runner_heartbeat` táblába (`id='default'`, `last_seen_at = now()` a DB oldalán);
- induláskor, majd 60 s-onként lefuttatja a `claude auth status --json` parancsot, és az eredményt whitelistelt mezőkkel a `claude_auth` oszlopba írja.

SIGINT/SIGTERM esetén leállítja a loopokat, lezárja a DB poolt, és 0-s kóddal lép ki. A `PROGRESS.md`-t a kérésnek megfelelően nem módosítottam (az integrator frissíti merge-kor).

Eredmények (a worktree-ben):
- `bun test`: 929 teszt, 0 fail, 7 skip, 3 todo. A runner új tesztjei: 62 pass, 3 skip (a DB-s integrációs teszt és két hookja, mert nincs `TEST_DATABASE_URL`).
- `bun run lint`: zöld (eslint + prettier).
- `bun run typecheck`: zöld (gyökér, `db`, `shared`, `runner`, `api`).
- Diff `bun.lock` és `docs/` nélkül: 18 fájl, +1443 / −0 sor (ebből kb. 940 sor teszt). A `bun.lock` +12 sor (csak a workspace-bejegyzés).

## Mit csináltam

### Fájlok
- `apps/runner/package.json`, `tsconfig.json`: új workspace (`@agent-studio/runner`).
  - `start`: `bun --env-file=../../.env src/index.ts`. Ugyanaz a megoldás, mint az api `dev` scriptjénél: a `--filter` miatt a cwd `apps/runner`, ezért a gyökér `.env` relatív úttal töltődik be.
  - `typecheck`: `bunx --bun tsc -p tsconfig.json`.
- Gyökér `package.json`: csak a `"runner": "bun --filter @agent-studio/runner start"` sor.
- `src/subscription-env.ts`: `buildSubscriptionEnv(env)`. Új objektumot ad vissza `ANTHROPIC_API_KEY` nélkül (az üres értékűt is kihagyja), és az `undefined` értékeket is elhagyja. A bemenetet nem módosítja. Az M3 ezt használhatja újra.
- `src/exec.ts`:
  - a `CommandRunner` interfész: argv-tömb, explicit `env`, `timeoutMs`, opcionális `AbortSignal`;
  - a `runCommand` implementáció `Bun.spawn`-nal:
    - shell nincs, az `env` teljes egészében explicit;
    - `stdin`/`stderr`: `ignore`, a stderr-t nem is olvassuk;
    - saját időzítő, timeoutkor SIGKILL és `timedOut: true`;
    - `maxBuffer` 1 MiB;
    - az `AbortSignal` megöli a folyamatot.
  - Hiányzó binárisnál a `Bun.spawn` szinkron, `code: 'ENOENT'` hibát dob. Ezt helyben kipróbáltam.
- `src/claude-auth.ts`: `checkClaudeAuth(exec, { env?, now?, signal? })`. Soha nem dob és soha nem logol.
  - Parancs: `['claude', 'auth', 'status', '--json']`, `buildSubscriptionEnv(env ?? process.env)`, `timeoutMs: 10_000`.
  - Leképezés (ADR 0005):
    - exit 0 + `claude.ai`/`oauth_token` → `ok`;
    - exit 0 + más `authMethod` → `unsupported_method`;
    - exit 1 → `not_logged_in`;
    - ENOENT, egyéb indítási hiba, timeout, érvénytelen JSON vagy hiányzó/nem string `authMethod`, illetve bármely más exit kód vagy szignál → `error`.
  - Whitelist: csak `status`, `authMethod`, `loginExpiresAt`, `checkedAt`, `message`. A Zod séma csak az `authMethod`-ot és a `loginExpiresAt`-et olvassa, minden más kulcsot eldob (pl. `email`, `orgName`, `configDirectory`).
    - Az `authMethod` csak az api-val azonos regexnek (`^[A-Za-z0-9._-]{1,64}$`) megfelelve tárolódik, különben `null`.
    - A `loginExpiresAt` szigorú ISO datetime (`z.iso.datetime({ offset: true })`), UTC `…Z` alakra normalizálva, minden más `null`.
    - A `checkedAt` ISO datetime (`toISOString()`).
    - A `message` fix angol szöveg (lásd a nyitott kérdések 4. pontját). Se a CLI kimenete, se a hibaüzenet nem kerül bele.
- `src/repository.ts`:
  - a `HeartbeatRepository` interfész (`upsert(record)`);
  - a `heartbeatUpsertQuery` (Drizzle `insert … onConflictDoUpdate`, a `last_seen_at` mindkét ágon `sql\`now()\``);
  - a `createDrizzleHeartbeatRepository`.
- `src/heartbeat.ts`: `startHeartbeatLoop(deps)`. Injektálható `repository`, `checkAuth`, `logger`, `timers` (`every(ms, cb) → cancel`) és intervallumok.
  - Indításkor azonnal ír és ellenőriz. Egy befejezett CLI-ellenőrzés eredményét azonnal kiírja, nem vár a következő tickre.
  - DB-hiba: `warn` log, és a következő tick újrapróbálja. A loop nem áll le. Helyreálláskor egy `info` sort ír. A logba csak a Drizzle által becsomagolt driverhiba kerül (`err.cause`), mert a `DrizzleQueryError` az egész SQL-t és a paramétereket ismétli.
  - Az írások nem fedik egymást. Egy lógó DB alatt a tickek egyetlen utólagos írássá olvadnak össze, így nem halmozódnak fel a lekérdezések, és az utolsó írás mindig a legfrissebb állapotot viszi. A CLI-ellenőrzések sem fedik egymást.
  - Állapotváltáskor `info` log, csak `status`, `authMethod` és `reason` (a fix `message`) mezőkkel. A `claudeAuth` kulcsnevet a redaktor érzékenynek tekinti, ezért lapos mezőket használok.
  - `stop()`: törli a két időzítőt, és abortálja a futó CLI-ellenőrzést (a gyerekfolyamat SIGKILL-t kap). A leállás utáni írási hibát már nem logolja.
- `src/env.ts`: `parseRunnerEnv`. Csak a `DATABASE_URL` kötelező, az `assertDatabaseUrl` alapján, fix üzenettel. Hibánál csak a változó neve, a `code` és a `message` kerül vissza, érték soha. Ez az api mintája.
- `src/index.ts`: csak összedrótoz.
  - `createDb(url, { max: 1 })`, a loop, és a `version` az `apps/runner/package.json`-ból.
  - SIGINT/SIGTERM → `loop.stop()`, majd `close()` (legfeljebb 5 s), majd `exit 0`. Ha a `close` hibát ad, `warn` log, és ekkor is 0-s kóddal lép ki.
  - Hibás env → `fatal` log a változónevekkel, majd exit 1.

### Tesztek (`apps/runner/test/`)
- `subscription-env.test.ts`: a kulcs hiányzik, a bemenet változatlan, a másolat független.
- `claude-auth.test.ts`: **szintetikus** JSON-nal (`synthetic-user@example.invalid`, `synthetic-org-name`, `/home/synthetic/.claude`), valódi fiókadat nélkül.
  - Az argv tömb, a 10 s és az `ANTHROPIC_API_KEY` nélküli env.
  - Minden leképezési ág: `claude.ai`, `oauth_token`, a négy nem támogatott metódus, exit 1, ENOENT, egyéb indítási hiba, timeout, 7 féle érvénytelen kimenet, exit 2/127/`null`.
  - Whitelist: csak az 5 kulcs marad, az e-mail, a szervezet és a könyvtár nem kerül az eredménybe. Akkor sem, ha az e-mail az `authMethod` vagy a `loginExpiresAt` mezőben érkezik.
  - A `loginExpiresAt` 10 esete.
- `exec.test.ts`: a valódi `runCommand` a Bun binárissal és inline szkriptekkel, nem a `claude`-dal.
  - A shell-metakarakterek nem értelmeződnek, és pontosan az átadott env jut át.
  - Exit kód, stderr nincs, timeout, abort, ENOENT.
- `heartbeat.test.ts`: fake timerrel és fake repositoryval.
  - Az 5 s és a 60 s, az azonnali indulás, és hogy a tickek a legfrissebb állapotot írják.
  - Átmeneti DB-hiba (3 hiba, a loop fut tovább, logol, helyreáll).
  - A driverhiba logolása, nem átfedő írások és ellenőrzések.
  - Állapotváltás-log, a nem várt rejection logolása a hiba szövege nélkül, és a `stop`.
- `repository.test.ts`:
  - `toSQL()`: az upsert, a `now()` kétszer, a paraméterek között nincs `last_seen_at`;
  - elérhetetlen DB esetén elutasít;
  - integrációs teszt `describe.skipIf(!TEST_DATABASE_URL)`-lel, az api tesztjének `_test` védelmével.
- `index.test.ts`: a valódi belépési pont gyerekfolyamatként fut, `--no-env-file`-lal, elérhetetlen DB-vel, és a `PATH` egy üres ideiglenes könyvtár, így a valódi `claude` nem indulhat el.
  - Hibás vagy hiányzó env → exit 1, érték nélkül.
  - DB-hiba mellett fut tovább, és jelzi a hiányzó CLI-t (`claude CLI not found`).
  - SIGTERM és SIGINT → exit 0.
  - A szintetikus jelszó és API kulcs nem jelenik meg a kimenetben.

### A `claude auth status` formátumának ellenőrzése
- Dokumentáció: https://code.claude.com/docs/en/cli-reference (`claude auth status` sor):
  - alapból JSON, exit 0 bejelentkezve, 1 ha nem;
  - `authMethod` ∈ `none`, `claude.ai`, `oauth_token`, `api_key`, `api_key_helper`, `third_party`;
  - `loginExpiresAt` a v2.1.318-tól, vagy `null`;
  - `configDirectory` a v2.1.268-tól.
- https://code.claude.com/docs/en/authentication.md („Check when a stored login ends”): a `--text` kimenet ISO időt mutat (`2026-11-23T17:04:11.000Z`).
- Ezen a hoston: `claude --version` → `2.1.332`. A `claude auth status --help` szerint a `--json` (alapértelmezés) és a `--text` kapcsoló létezik.
- Egyszer lefuttattam a valódi `claude auth status`-t úgy, hogy **csak a kulcsneveket és a típusokat** írattam ki, az értékeket nem (a fájlt utána töröltem).
  - Kulcsok: `loggedIn`, `authMethod`, `apiProvider`, `analyticsDisabled`, `projectsDirectory`, `configDirectory`, `loginExpiresAt`, `consoleProfileSignInOffered`, `email`, `orgId`, `orgName`, `subscriptionType`, `storedClaudeAiLogin`, `planTier`.
  - A `loginExpiresAt` 24 karakteres ISO `…Z` string.
  - Ezért a whitelist és a szigorú ISO-ellenőrzés indokolt. Valódi adat nem került fixture-be. A tesztek a valódi CLI-t nem futtatják.

### Új függőségek
Új külső csomag nincs. A `drizzle-orm@^0.45.4` és a `zod@^4.6.7` már a lockfile-ban van (az api ugyanezeket deklarálja). A Bun izolált linkere miatt minden workspace-nek deklarálnia kell, amit közvetlenül importál (`sql`, `z`). Ezen felül a `@agent-studio/db` és a `@agent-studio/shared` workspace-függőség.

### Kézi ellenőrzés
- `bun run runner` `.env` nélkül → `invalid environment: DATABASE_URL`, exit 1.
- `bun run runner` explicit, elérhetetlen `DATABASE_URL`-lel és `claude` nélküli `PATH`-szal:
  - elindul, `warn`-t logol a DB-hibára, és jelzi a hiányzó CLI-t;
  - a runner folyamatnak küldött SIGTERM után a script 0-s kóddal áll le.
- **Nem futott:** a valódi DB-s ellenőrzés (`/health` → `runner.status = ok`, leállítás után kb. 15 s-mal `stale`), mert nincs Docker vagy DB a WSL-ben. A T3 merge után vagy a T9-ben pótolandó.

## Nyitott kérdések / kockázatok
1. **Csak az `ANTHROPIC_API_KEY`-t távolítjuk el** (SPEC 7.5 szó szerint). A Claude Code hitelesítési sorrendjében viszont az `ANTHROPIC_AUTH_TOKEN`, az `apiKeyHelper`, a `CLAUDE_CODE_OAUTH_TOKEN` és a `CLAUDE_CODE_USE_BEDROCK/VERTEX/FOUNDRY` is megelőzi vagy felülírja az előfizetéses logint (https://code.claude.com/docs/en/authentication.md, „Authentication precedence”).
   - A `/health` ezt `unsupported_method`-ként látja, mert az `authMethod` más lesz.
   - Az M3 subscription módjában viszont csendben másik credential futhatna.
   - Döntés kell: bővüljön-e a `buildSubscriptionEnv` (SPEC-módosítás).
2. **A gyerekfolyamat a runner teljes env-jét kapja** (az `ANTHROPIC_API_KEY` kivételével). A `--env-file` a gyökér `.env`-et tölti be, így a `DATABASE_URL`, a `SESSION_SECRET`, az `ADMIN_PASSWORD_HASH` és a `MASTER_KEY` is benne van.
   - A `claude auth status` esetén ez alacsony kockázat.
   - Az M3-ban viszont az agent-sessionök (tool use, Bash) olvashatnák ezeket. Javaslat az M3-ra: allowlist-alapú gyerek-env (`PATH`, `HOME`, `LANG`, `CLAUDE_CONFIG_DIR` stb.). Security-reviewer fókusz.
3. **Mit tárolunk exit 1 és exit 0 + `loggedIn: false` esetén.**
   - Exit 1-nél nem parse-olom a kimenetet: `authMethod` és `loginExpiresAt` `null`.
   - Exit 0-nál a `loggedIn` mezőt figyelmen kívül hagyom, csak az exit kód és az `authMethod` számít, ahogy a leképezési táblázat írja.
4. **A tárolt `message` fix angol szöveg** (pl. `claude CLI not found`, `claude auth status timed out`). Az api ezt nem adja tovább, státuszonként saját magyar szöveget mutat (T4 nyitott kérdés 2.). Így a `/health`-ben továbbra sem különböznek az `error` altípusai. Ha kell, külön `errorKind` mező a szerződésben (api + `ClaudeAuthState`).
5. **`loginExpiresAt`:** a runner csak szigorú ISO datetime-ot (UTC `…Z`) vagy `null`-t ír. Ez kompatibilis a T4 jelenlegi (≤64 karakter) és a tervezett szigorú (`z.iso.datetime({ offset: true })`) api-sémával is (T4 security 5.).
6. **A `started_at` a runner órájából jön**, nem a DB `now()`-jából. Az ADR 0005 csak a `last_seen_at`-re ír elő DB-időt, és az api a `started_at`-et nem használja.
7. **Induláskor a `claude_auth` `null`-ra íródik**, amíg az első ellenőrzés le nem fut (általában ms-ok, legfeljebb 10 s). Az előző runner-futás állapota így nem marad meg, a `/health` addig `unknown`-t mutat.
8. **Log-zaj:** DB-kiesés alatt 5 s-onként egy `warn` sor (driverhiba stackkel). Ritkítás vagy csak állapotváltáskor logolás később.
9. **Szignálkezelés `bun --filter` mögött:** a runner folyamatnak közvetlenül küldött SIGTERM-et és a Ctrl-C-t (a teljes folyamatcsoport kapja) a runner kezeli. Azt nem ellenőriztem, hogy a `bun run runner` **szülőfolyamatnak** küldött SIGTERM-et a `bun --filter` továbbítja-e (a próbát a jogosultsági szabály blokkolta). A T9 vagy egy systemd-szerű futtatás előtt ellenőrizendő. Szükség esetén a gyökér script közvetlenül is indíthatja: `bun --env-file=.env apps/runner/src/index.ts`.
10. **Diffméret:** 1443 sor az 1500-ból. Ha a tester QA-tesztekkel bővíti a branchet, a limit szűkös.
11. **Egyetlen runner:** két párhuzamos runner felülírná egymás sorát (`id='default'`). Ez az MVP-ben elfogadott (ADR 0005), csak jelzem.

## Következő lépésnek
- Reviewer:
  - `heartbeat.ts`: a `drainWrites`/`writeAgain` logika (nem átfedő írások, nem vész el írás) és a `stop`;
  - `exec.ts`: timeout és abort, a stdout olvasása timeout után;
  - `claude-auth.ts`: a leképezés és a whitelist.
- Security-reviewer:
  - a gyerekfolyamat env-je (1. és 2. pont);
  - a `--env-file` betöltés;
  - hogy sem a stdout/stderr, sem a hibaszöveg nem kerül logba vagy DB-be;
  - a `DrizzleQueryError` helyett csak a `cause` logolása;
  - a `maxBuffer`/SIGKILL.
- Tester: a `bun run runner` kézi ellenőrzése DB-vel (T3 után): a `/health` `runner.status = ok`, a `claudeAuth` a tényleges állapotot mutatja, leállítás után kb. 15 s-mal `stale`.
- Integrator: a `PROGRESS.md` frissítése merge-kor (T6 kész, a fenti nyitott kérdések 1–2. pontja az M3 tervezéshez).

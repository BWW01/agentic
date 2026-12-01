# M0-T6 – Runner heartbeat – security review

Átnézett commit: 8c3c2de03e3811a63c23c643c95e209de6cb5a00 (`feat/runner-heartbeat`)

## Összefoglaló
Kritikus vagy magas súlyosságú találatot nem találtam.
- A parancsfuttatás argv-tömbbel megy, shell nélkül. Van timeout, SIGKILL, 1 MiB-os kimeneti korlát, és a stdin le van zárva, így interaktív prompt nem akaszthatja el.
- A CLI kimenetéből csak az 5 whitelistelt mező kerül a DB-be, és formátumuk szigorú. A CLI kimenete és a hibaszövegek nem kerülnek logba.
- Az SQL paraméterezett, a `now()` a DB oldalán készül.
- A tesztek nem futtatják a valódi `claude`-ot, és nincs bennük valódi adat.

Két közepes súlyosságú találatom van, mindkettő az M3-ra halasztható: a gyerekfolyamat teljes env-et kap, és csak az `ANTHROPIC_API_KEY` törlődik. A T6-ban ezek nem kihasználhatók érdemben, mert a gyerek a megbízható `claude` CLI egy csak olvasó alparancsa. Az első SDK-session előtt viszont kötelezőek.

Próbával igazoltam két alacsony súlyosságú hibát:
- **3.** Ha a gyerek kilép, de egy unokafolyamat nyitva tartja a stdoutot, a timeout nem érvényesül.
- **4.** A `bun run runner` szülőfolyamatnak küldött SIGTERM-et a `bun --filter` nem továbbítja, így a runner árván fut tovább.

## Mit csináltam
- Elolvastam: `CLAUDE.md`, `docs/plan/M0.md` (T6 és a közös keretek), `SPEC.md` 7.1, 7.5, 8. és 10., ADR 0002 és 0005, `M0-T6-developer.md`, `M0-T6-tester.md`, `M0-T4-security.md` (4. és 5. találat), `apps/api/src/health/evaluate.ts`, `packages/db/src/client.ts`, `packages/shared/src/logger.ts`, a postgres.js 3.4.10 hibakezelése (`src/errors.js`, `src/connection.js:399-413`).
- Átnéztem a `git diff main...feat/runner-heartbeat` teljes forrás- és tesztrészét.
- `bun test apps/runner`: 64 pass, 3 skip, 0 fail.
- `bun audit`: csak a már ismert `esbuild` moderate találat (a `drizzle-kit` dev-függősége, T1c 8.). Új külső függőség nincs.
- Próbák a `/home/richrd/.claude/jobs/c407262a/tmp/sec/` alatt. A valódi `claude`-ot nem futtattam, és CLI-kimenetet nem rögzítettem.
  - `probe-path.ts`: a `Bun.spawn` a **megadott `env.PATH`** alapján keresi a binárist. Üres PATH mellett `ENOENT`-et dob, nem a szülő PATH-ját használja.
  - `probe-grandchild.ts`: a gyerek azonnal 0-val kilép, egy leválasztott unokája 6 s-ig nyitva tartja a stdoutot. A `runCommand` 1 s-os timeouttal 4 s után is függőben van (3. találat).
  - `ws/`: minimális workspace `bun --filter … start` scripttel. A szülő `bun` folyamatnak küldött SIGTERM után a szülő kilépett, a csomagscript folyamata viszont tovább futott, és nem kapott SIGTERM-et (4. találat). A próbafolyamatot utána leállítottam.

### Az ellenőrzőlista pontjai
1. **Titkok.**
   - Az API kulcsot a runner nem tárolja és nem logolja.
   - A CLI stdoutját csak a Zod séma olvassa (`authMethod`, `loginExpiresAt`), a stderr-t nem is olvassuk.
   - A `message` fix szöveg. Az indítási hibák (`err`) szövege sem a logba, sem a DB-be nem kerül.
   - A DB-hibáknál csak a `cause` kerül a logba. A postgres.js `query`, `parameters` és `args` mezője nem enumerálható (csak `debug: true` mellett lenne), így a pino nem írja ki. A kapcsolati hibák üzenete csak `host:port`, jelszó nélkül. A PostgresError (pl. sikertelen hitelesítés) a DB-felhasználónevet tartalmazhatja, ami elfogadható.
   - Az env-hiba csak a változó nevét írja ki (`index.test.ts` szintetikus jelszóval igazolja).
   - Ellenőriztem, rendben.
2. **Hitelesítési mód elkülönítése.**
   - Az `ANTHROPIC_API_KEY` biztosan hiányzik a gyerek env-jéből (`buildSubscriptionEnv`, tesztelve). A bemenet nem módosul, így a runner saját `process.env`-je változatlan.
   - Hiányosságok: 1. és 2. találat.
3. **Fájlrendszer.**
   - A diff nem ír fájlt, és nincs `workspace_path` kezelés.
   - A gyerek cwd-je implicit (5. találat).
   - Ellenőriztem.
4. **Parancsfuttatás.**
   - Fix argv (`['claude','auth','status','--json']`), shell nincs. Az `exec.test.ts` igazolja, hogy a metakarakterek nem értelmeződnek.
   - 10 s timeout, SIGKILL, 1 MiB `maxBuffer`, `stdin: 'ignore'`. Az abort leállításkor megöli a gyereket.
   - A zombikat a Bun begyűjti (`proc.exited`).
   - Hiányosságok: 3., 6. és 8. találat.
5. **Agent jogosultságok.** Még nincs SDK-hívás. A CLI nem kérhet interaktív engedélyt, mert a stdin le van zárva. Ellenőriztem.
6. **API és WebSocket.** A diff nem ad hozzá végpontot. A `/health` publikus kimenete a T4 szerint változatlan (7. találat). Ellenőriztem.
7. **Bemenetek és SQL.**
   - Az env-et Zod validálja (`assertDatabaseUrl`), a CLI kimenetét Zod parse-olja.
   - Az upsert a Drizzle query builderrel készül. A `now()` egy konstans `sql` template, a `last_seen_at` nem paraméter (`repository.test.ts` `toSQL()`).
   - Nincs string-összefűzés.
   - Ellenőriztem, rendben.
8. **Függőségek.** Új külső csomag nincs. A `drizzle-orm` és a `zod` már a lockban van, a `bun audit` nem jelez újat. Ellenőriztem.

### Fixture-ök és tesztek
- A `claude-auth.test.ts` csak szintetikus adatot használ (`synthetic-user@example.invalid`, `/home/synthetic/.claude`), és injektált `CommandRunner`-rel fut.
- Az `exec.test.ts` a Bun binárist futtatja.
- Az `index.test.ts` üres `PATH`-szal, `HOME`-mal és cwd-vel, `--no-env-file`-lal indul, így a valódi `claude` nem indulhat el (a PATH-feloldást a `probe-path.ts` igazolta).
- Valódi e-mailt, kulcsot vagy felhasználói útvonalat nem találtam a tesztekben.

## Találatok

1. **Közepes – a gyerekfolyamat a runner teljes env-jét örökli, a titkokkal együtt.** Halasztható az **M3**-ra, de az első SDK-session előtt kötelező.
   - Hely: `apps/runner/src/subscription-env.ts:14-15`, `apps/runner/src/index.ts:18`, `apps/runner/package.json:7` (`--env-file=../../.env`).
   - Forgatókönyv: a gyerek megkapja a `DATABASE_URL`-t, a `SESSION_SECRET`-et, az `ADMIN_PASSWORD_HASH`-t, és ha be van állítva, a `MASTER_KEY`-t is. A T6-ban ez a megbízható CLI egy alparancsa (és az esetleges, a felhasználó által beállított `apiKeyHelper` szkript). Az M3-ban viszont egy Bash eszközzel rendelkező agent `env`-vel kiolvashatná, illetve prompt injection után kiszivárogtathatná a `MASTER_KEY`-t (ezzel minden tárolt API kulcsot), és közvetlenül írhatná a DB-t. Ez ütközik a SPEC 8.1-gyel („A runner nem fér hozzá éles titkokhoz”).
   - Javítás (M3): allowlist-alapú gyerek-env, például `PATH`, `HOME`, `USER`, `LOGNAME`, `SHELL`, `LANG`, `LC_*`, `TERM`, `TMPDIR`, `XDG_*`, `CLAUDE_CONFIG_DIR`, és api_key módban csak az adott híváshoz az `ANTHROPIC_API_KEY`. Teszt: a `DATABASE_URL`, a `MASTER_KEY` és a `SESSION_SECRET` nincs a gyerek env-jében. A `buildSubscriptionEnv` legyen az egyetlen belépési pont, hogy a health-ellenőrzés ugyanazt lássa.
   - A T6-ban nem javítandó: a kockázat jelenleg alacsony, és a diffkeret (1464/1500) szűk.

2. **Közepes – előfizetéses módban csak az `ANTHROPIC_API_KEY` törlődik** (developer 1. nyitott kérdés). Halasztható az **M3**-ra, SPEC 7.5-módosítással és ADR-rel.
   - Hely: `apps/runner/src/subscription-env.ts:5`, `15`.
   - Forgatókönyv:
     - Az `ANTHROPIC_AUTH_TOKEN` és a `CLAUDE_CODE_USE_BEDROCK/VERTEX/FOUNDRY` megelőzi a claude.ai-logint, így előfizetéses módban csendben más credential futna.
     - A legveszélyesebb az `ANTHROPIC_BASE_URL`: ha a runner env-jében egy idegen végpont szerepel, az SDK oda küldené a felhasználó OAuth tokenjét.
     - Az `apiKeyHelper` nem env, hanem settings-beállítás, ezért env-szűréssel nem kezelhető.
   - T6-hatás: a health-ellenőrzés ugyanazt a helpert használja, mint az M3 fogja, és a CLI ilyenkor más `authMethod`-ot ad. A `/health` ezt `unsupported_method`-ként, látható módon jelzi, tehát nem tüntet fel hamis `ok`-t. A `CLAUDE_CODE_OAUTH_TOKEN` (`oauth_token`) az ADR 0005 szerint előfizetéses módnak számít, ez rendben van.
   - Javítás (M3):
     - a subscription env-ből törlendő az `ANTHROPIC_API_KEY`, az `ANTHROPIC_AUTH_TOKEN`, az `ANTHROPIC_BASE_URL`, a `CLAUDE_CODE_USE_*` és a kapcsolódó szolgáltató-változók (az 1. pont allowlistje ezt automatikusan megoldja);
     - az SDK `settingSources` beállítását explicit kell megadni, hogy egy célrepó `.claude/settings.json`-ja ne állíthasson `apiKeyHelper`-t vagy `env`-et;
     - a futás előtt az `authMethod`-ot `claude.ai`/`oauth_token`-ra kell ellenőrizni.

3. **Alacsony – a timeout nem érvényesül, ha a gyerek kilép, de egy unoka nyitva tartja a stdoutot.** Ajánlott ezen a branchen javítani (kb. 5 sor), legkésőbb a T9-ben vagy az M3 elején.
   - Hely: `apps/runner/src/exec.ts:51-58`. A `proc.exited` után a `await stdout` korlát nélkül vár. A timer ugyan lefut, de csak a már halott gyereket öli meg, és a függő olvasást nem szakítja meg.
   - Bizonyíték: `probe-grandchild.ts`, 1 s-os timeouttal 4 s után is függőben.
   - Forgatókönyv: ha a `claude` (vagy egy jövőbeli verziója, pl. egy auto-updater) leválasztott háttérfolyamatot indít örökölt stdouttal, a `runCheck` soha nem ér véget. A `checking !== null` miatt több ellenőrzés nem indul. A `/health` a heartbeat mellett a legutolsó tárolt állapotot (akár `ok`-t) mutatja egyre régebbi `checkedAt`-tel, mert az api nem vizsgálja a `checkedAt` korát. A felhasználó lejárt login mellett is `ok`-t láthat.
   - Javítás: a stdout olvasását versenyeztetni kell egy, a timer által feloldott ígérettel (timeoutkor `timedOut: true` akkor is, ha a gyerek már kilépett), és teszttel kell lefedni (a próba szkriptje felhasználható). Kiegészítés az api-n (T8 vagy egy api-feladat): ha a `checkedAt` 3 percnél régebbi, legyen `unknown` a státusz.

4. **Alacsony – a `bun run runner`-nek küldött SIGTERM-et a `bun --filter` nem továbbítja** (developer 9. nyitott kérdés, próbával igazolva). Javítás: legkésőbb a **T9**-ben, de ezen a branchen is egysoros.
   - Hely: `package.json:11` (`bun --filter @agent-studio/runner start`).
   - Forgatókönyv: process manager vagy `kill <pid>` esetén a szülő kilép, a runner árván fut tovább, és 5 s-onként frissíti a heartbeatet. A `/health` élő runnert mutat, pedig a kezelő leállította. Az M3-ban egy újraindítás így két párhuzamos runnert eredményezhet ugyanazon a `jobs` táblán és `id='default'` soron. A Ctrl-C működik, mert a teljes folyamatcsoport kapja.
   - Javítás: a gyökér script indítsa közvetlenül: `"runner": "bun --env-file=.env apps/runner/src/index.ts"`. Ha a T9 systemd-t vagy más felügyelőt használ, a `KillMode=control-group` is megoldja.

5. **Alacsony – a gyerek cwd-je implicit (a runner cwd-je, `apps/runner`).** Halasztható az **M3**-ra.
   - Hely: `apps/runner/src/exec.ts:36` (nincs `cwd`).
   - Forgatókönyv: a CLI a cwd projektszintű `.claude/settings*.json`-ját is beolvashatja, ami befolyásolhatja a hitelesítést (`env`, `apiKeyHelper`). Ma a repóban nincs ilyen fájl, csak `.claude/agents/`, így T6-ban nem kihasználható. Az M3-ban a cwd a célrepó worktree-je lesz, ott ez valódi támadási felület (lásd 2.).
   - Javítás: a health-ellenőrzés fix, semleges cwd-vel fusson (pl. `os.homedir()` vagy egy üres könyvtár). Az M3-ban explicit `settingSources` kell.

6. **Alacsony / információ – a `claude` a PATH alapján oldódik fel.** Halasztható az **M3**-ra.
   - Hely: `apps/runner/src/claude-auth.ts:8`, `exec.ts:36`. Próba: a `Bun.spawn` a megadott `env.PATH`-ot használja.
   - Forgatókönyv: aki a felhasználó PATH-jában előrébb álló könyvtárba (pl. `~/.local/bin`) ír, az eltérítheti a `claude`-ot. Ez ma azonos jogosultságot feltételez, tehát nem jogosultság-emelés. Az M3-ban viszont egy Bash-jogú agent így tartósan meghamisíthatná az állapotjelzést. Ha a PATH relatív bejegyzést (`.` vagy üres elem) tartalmaz, a cwd-ben (`apps/runner`) lévő fájl is feloldódhat.
   - Javítás (M3): induláskor egyszer abszolút útra kell feloldani (`Bun.which`) vagy egy `CLAUDE_BIN` env-ből venni; a relatív PATH-elemeket el kell dobni. Az SDK `pathToClaudeCodeExecutable` beállítását is érdemes explicit megadni.

7. **Alacsony – a `/health` publikus részletei** (a T4 4. és 5. találatának folytatása). Halasztható a **T8**-ra vagy az api szigorítására.
   - Hely: `apps/api/src/health/evaluate.ts:62`, `64`.
   - A runner most csak szigorú ISO `…Z` `loginExpiresAt`-et ír, így a T4 5. találata a forrásnál megszűnt. Az api sémája viszont továbbra is bármilyen, legfeljebb 64 karakteres szöveget átenged. Az `authMethod` a runnerben és az api-ban is csak egy karakterosztályt ellenőriz (`[A-Za-z0-9._-]{1,64}`), így egy jövőbeli CLI-mező (pl. egy azonosító) publikusan kimehetne.
   - Javítás: az api `loginExpiresAt`-je legyen `z.iso.datetime({ offset: true })`, az `authMethod` pedig a dokumentált értékek enumja (`none`, `claude.ai`, `oauth_token`, `api_key`, `api_key_helper`, `third_party`), minden más `null` vagy `other`, a runnerben és az api-ban is. A publikus részletességről továbbra is architect döntés kell (T4 4.).

8. **Információ – timeoutkor csak a közvetlen gyereket öljük meg** (nincs process-group kill), így egy unoka túlélheti. Halasztható az **M3**-ra: ott a Bash eszköz folyamatfái miatt úgyis kell `detached` indítás és csoportos `kill(-pgid)`. A T6-ban az 1 MiB-os korlát és a 10 s-os timeout a közvetlen gyereket megfelelően korlátozza (a tester túlméretes kimenetes tesztje igazolja).

## Nyitott kérdések / kockázatok
- **Developer 1. kérdés** (csak az `ANTHROPIC_API_KEY` törlése): a T6-ban elfogadható, mert a hiba látható módon, `unsupported_method`-ként jelenik meg. Az M3-ban SPEC 7.5-módosítás és ADR szükséges (2. találat). Az `ANTHROPIC_BASE_URL` törlése az M3-ban kötelező.
- **Developer 2. kérdés** (teljes env a gyereknek): az allowlist az **M3**-ban jöjjön, az első SDK-hívás előtti kötelező feltételként (1. találat). A T6-ban nem javasolom, mert a kockázat alacsony és a diffkeret szűk. Javaslom, hogy az integrator vegye fel a `PROGRESS.md` M3-blokkolói közé.
- **Developer 7. kérdés** (`claude_auth = null` induláskor): biztonsági szempontból helyes. Az előző futás állapota nem jelenik meg frissként, a `/health` legfeljebb kb. 10 s-ig `unknown`-t mutat (fail-closed). Így maradjon.
- A valódi DB-s futás (`/health` → `runner.status = ok`, majd `stale`) nem volt ellenőrizhető, mert nincs DB. A T9-ben pótolandó.

## Következő lépésnek
- Developer (opcionális, a diffkeret függvényében): a 3. találat javítása tesztestül és a 4. találat egysoros javítása ezen a branchen. Egyik sem blokkoló.
- Integrator: a merge nem blokkolt. A `PROGRESS.md`-be M3-előfeltételként kerüljön be az 1., 2., 5., 6. és 8. találat, T9-teendőként a 4. (ha itt nem javul) és a valódi DB-s ellenőrzés, T8/api-teendőként a 7., és ha itt nem javul, a 3. találat api-oldali kiegészítése.
- Architect: a T4 4. kérdése (a `/health` publikus részletessége) továbbra is nyitott.

VERDICT: APPROVE

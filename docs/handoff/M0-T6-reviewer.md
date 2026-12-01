Átnézett commit: 8c3c2de03e3811a63c23c643c95e209de6cb5a00 (`feat/runner-heartbeat`)

# M0-T6 – Runner: heartbeat és CLI-állapot – reviewer handoff

## Összefoglaló
Az `apps/runner` teljesíti a T6 elfogadási feltételeit, és megfelel a SPEC 7.1/7.5-nek, valamint az ADR 0002-nek és 0005-nek. A tárolt `claude_auth` alak kompatibilis az api `apps/api/src/health/evaluate.ts` parserével. Blokkoló problémát nem találtam. A nyitott kérdések egyike sem T6-hiba: a SPEC-et szó szerint követik, az M3-ra, illetve a T9-re halaszthatók.

## Mit csináltam
- Átnéztem a diffet (`git diff main...feat/runner-heartbeat`, 3 commit). A szempontok: helyesség, spec, tesztek, biztonság, karbantarthatóság, scope.
- Ellenőrzések a worktree-ben:
  - `bun install`: nincs változás;
  - `bun test`: 921 pass, 7 skip, 3 todo, 0 fail;
  - `bun run lint`: zöld;
  - `bun run typecheck`: zöld (db, shared, runner, api).
- Diffméret `bun.lock` és `docs/` nélkül 1464 sor, a limit 1500 (M0 emberi döntés 1. és 7.). Védett fájl nincs a diffben, scope-on kívüli fájl sincs.
- Az elfogadási feltételek egyenként:
  - `buildSubscriptionEnv`: másolatot ad vissza, a bemenetet nem módosítja (teszt van). Rendben.
  - `checkClaudeAuth`:
    - argv-tömbbel fut, shell nélkül (`Bun.spawn`), `buildSubscriptionEnv`-vel és 10 s timeouttal;
    - a leképezés megfelel az ADR 0005-nek;
    - minden ághoz van teszt szintetikus JSON-nal.
    Rendben.
  - Whitelist: pontosan 5 kulcs. Az e-mail akkor sem kerül be, ha whitelistelt mezőben érkezik. A stderr nincs olvasva, a stdout nincs logolva. Rendben.
  - Heartbeat-loop: azonnal, majd 5 s-onként fut; az ellenőrzés azonnal, majd 60 s-onként; az időzítők injektálhatók; DB-hibánál logol és újrapróbál. Rendben.
    - Átnéztem a `drainWrites`/`writeAgain` logikát. A `writing = null` ugyanabban a szinkron lépésben áll be, mint a ciklusfeltétel, így nem veszhet el írás, és az írások nem fedik egymást.
  - SIGINT/SIGTERM: `stop()`, majd `close()` (legfeljebb 5 s), majd `exit 0`. A gyerekfolyamatos teszt ezt ellenőrzi. Rendben.
  - Env: Zod, a `DATABASE_URL` kötelező, érték nem kerül a kimenetbe. A `--env-file=../../.env` a gyökér `.env`-et tölti be, ugyanúgy, mint az api `dev` scriptje. Rendben.
  - Kézi DB-s ellenőrzés: nem futott (nincs DB). A T3 merge után vagy a T9-ben pótolandó.
- Api-kompatibilitás:
  - a `status` a `CLAUDE_AUTH_STATUSES` része;
  - az `authMethod` ugyanazzal a regexszel szűrt, vagy `null`;
  - a `loginExpiresAt` UTC ISO (24 karakter, belefér a ≤64 korlátba), vagy `null`;
  - a `checkedAt` `toISOString()`, ezt a `z.iso.datetime({ offset: true })` elfogadja.
  - Egyik ág sem esik `unknown`-ba (a tester roundtrip próbája ugyanezt mutatta).
- SIGTERM `bun --filter` mögött, saját próbával: `env -i`, elérhetetlen DB, `claude` nélküli PATH, `timeout -s TERM 4 bun run runner`.
  - A szülő `bun run` SIGTERM-mel leállt, és 2 s múlva nem maradt árva runner folyamat.
  - A runner `runner shutting down` sora viszont nem jelent meg a kimenetben. A rendezett leállás útja a szülőn keresztül tehát nem bizonyított, csak az, hogy nem marad árva folyamat.

## Döntés a nyitott kérdésekről
1. **Csak az `ANTHROPIC_API_KEY`-t távolítjuk el:** nem blokkoló.
   - A SPEC 7.5 és az ADR 0005 szó szerint ezt írja elő.
   - A T6-ban a `/health` a többi credential-forrást (`ANTHROPIC_AUTH_TOKEN`, `apiKeyHelper`, Bedrock/Vertex) `unsupported_method`-ként jelzi, tehát nem hallgat el semmit.
   - Halasztás: az M3 subscription mód / `AgentEngine` feladatára, SPEC-módosítással vagy ADR-rel együtt. A `buildSubscriptionEnv` bővítése ott egy helyen megoldja.
2. **A gyerekfolyamat a teljes env-et kapja:** a T6-ban nem blokkoló.
   - A `claude auth status` nem futtat eszközöket, és a kimenetéből csak whitelistelt mező marad.
   - Az M3-ban viszont előfeltétel, hogy az agent-sessionök allowlist-alapú env-et kapjanak (a `DATABASE_URL`, `SESSION_SECRET` és `MASTER_KEY` ne jusson át). Javaslom, hogy az M3 tervezésekor ez legyen elfogadási feltétel.
   - A végső besorolás a security-reviewer döntése.
3. **SIGTERM `bun --filter` mögött:** nem blokkoló.
   - A Ctrl-C a folyamatcsoporton keresztül működik.
   - A szülőnek küldött SIGTERM után nem marad árva folyamat. A heartbeat-sor hirtelen leállásnál is legkésőbb 15 s után `stale` lesz, adat nem sérül.
   - Halasztás: a T9-re, vagy arra a feladatra, amely a runnert felügyelt módon (systemd vagy hasonló) indítja. Ha a rendezett leállás kell, a gyökér script közvetlenül is indíthatja: `bun --env-file=.env apps/runner/src/index.ts`.
4. **A `started_at` a runner órájából jön:** nem blokkoló, és halasztani sem kell. Az ADR 0005 csak a `last_seen_at`-re ír elő DB-időt, az api a `started_at`-et nem használja. Ha később UI-ban megjelenik („fut X óta”), akkor érdemes `now()`-ra váltani.
5. **A `message` fix angol szöveg:** nem blokkoló. Az api nem adja tovább, státuszonként saját magyar szöveget mutat (ADR 0005, T4). Ha a UI-nak kell az `error` altípusa, akkor egy `errorKind` mező kerüljön a szerződésbe: M1 vagy M3, igény szerint.

## Nyitott kérdések / kockázatok
Nem blokkoló javaslatok:
- `apps/runner/src/heartbeat.ts:107-121` (`runCheck`/`check`): ha a `checkAuth` **szinkron** dobna, a `finally` a `checking = null` értéket még a `checking = runCheck()` értékadás előtt állítaná be. Így a `checking` örökre nem-null maradna, és több CLI-ellenőrzés nem futna.
  - A jelenlegi `checkClaudeAuth` async, ezért ez most nem fordulhat elő.
  - Robusztusabb: `checking = Promise.resolve().then(runCheck)`, vagy a `checking = null` kerüljön a hívóba (`.finally`).
- `apps/runner/src/exec.ts:50-57`: normál kilépés után az `await stdout` nincs időkorláttal védve.
  - Ha egy unokafolyamat nyitva tartja a pipe-ot, az ellenőrzés örökre lóg (a timer ekkor már csak egy kilépett folyamatot ölne). Ez a `checking` zárolás miatt minden további ellenőrzést blokkolna.
  - A `claude auth status` esetén valószínűtlen. Ha az M3 újrahasználja a `runCommand`-ot, érdemes a stdout olvasását is a timeouthoz kötni.
- `apps/runner/src/heartbeat.ts:126` (az első `write()`): induláskor a `claude_auth` `null`-lal felülíródik, így legfeljebb 10 s-ig `unknown` látszik az előző állapot helyett (fejlesztői 7. pont). Elfogadható, de ha zavaró, a `null`-t ki lehet hagyni az `onConflictDoUpdate` `set`-jéből.
- A tester észrevétele: maxBuffer-túllépésnél a tárolt `message` „exited with an unexpected code”. Ez félrevezető, de a státusz (`error`) helyes, és az api nem mutatja a szöveget. Kozmetikai.
- A valódi DB-s kézi ellenőrzés (`/health` `runner.status = ok`, leállítás után kb. 15 s-mal `stale`) nyitott. A T3 után vagy a T9-ben pótolandó.

Ha a fenti javaslatokból bármi bekerülne ebbe a branchbe: a két robusztussági javítás tesztekkel együtt kb. 15–30 sor, belefér a maradék kb. 36 soros keretbe. Nem kérem.

## Ami jó
- Tiszta interfészek: `CommandRunner`, `HeartbeatRepository`, `Timers`. A tesztek valóban fake-ekkel futnak (ADR 0006), és a valódi `claude` CLI-t egyik teszt sem indíthatja (üres PATH).
- Következetes titokkezelés:
  - fix üzenetek;
  - a `DrizzleQueryError` helyett csak a `cause` kerül logba;
  - az env-hibák értékek nélkül jelennek meg;
  - a szintetikus jelszót és API kulcsot a tesztek a kimenetben is keresik.
- A `last_seen_at` mindkét upsert-ágon a DB `now()`-ja, és ezt `toSQL()`-alapú teszt rögzíti.
- Az átfedésmentes írás/ellenőrzés logikája rövid és jól dokumentált.

## Következő lépésnek
- Security-reviewer: a gyerekfolyamat env-je (1. és 2. pont), a `--env-file` betöltés, a log- és DB-whitelist.
- Integrator:
  - merge a security-reviewer `APPROVE`-ja után;
  - a `PROGRESS.md`-be: az 1. és 2. pont az M3 tervezéshez, a 3. pont és a DB-s kézi ellenőrzés a T9-hez.

VERDICT: APPROVE

# M1 – Agent-könyvtár – architect

Branch: `feat/m1-plan` (worktree: `/home/richrd/projects/agent-studio-wt/m1-plan`, a `main` `15ae1eb`-ből). Csak dokumentáció, kód nincs. A commitot az orchestrator végzi (nincs shellem).

## Összefoglaló
Az M1 16 kis feladatra bontva: `docs/plan/M1.md`.
- **Tartalom:**
  - a SPEC 12 M1 agent-könyvtára (CRUD, verziók, `.md` export/import, előnézet);
  - az ADR 0011 négy kötelező feladata (MP1 = T2, MP2a = T11, MP2b = T12, MP3 = T13 + T14);
  - az M0-ból M1-re halasztott infra- és UI-tételek (T7, T15, T16).
- **Védett feladatok (emberi jóváhagyás):** T2 (migráció), T15 (compose-keményítés), T16 (DB-szerepkör).
- **Öt új ADR** a nyitott technikai kérdésekre: 0012–0016.
- **A legfontosabb döntés (ADR 0012):** a bájtazonos oda-vissza út a frontmatter-bejegyzések nyers szövegének megőrzésével teljesül (`agents.md_source`, a T2 migrációjában). Enélkül a feltétel a valós Claude Code-fájlokon (YAML-listás `tools`, `color`, idézett `description`) nem teljesíthető.

## Mit csináltam
- **Elolvastam:**
  - `CLAUDE.md`, a teljes `SPEC.md`, `PROGRESS.md`, `docs/plan/M0.md`;
  - ADR 0001–0011;
  - `M0-T3-reviewer.md`, `M0-T9-security.md`, a `model-providers-*` handoffok;
  - a még nem merge-elt `pre-m1-hardening` developer- és reviewer-handoffja;
  - a releváns kód: db-séma, konstansok, `migrate.ts`, api `app.ts`, `error.ts`, `host.ts`, auth middleware, rate limiter, shared `errors`/`health`/`package.json`, web Modal, api-kliens, settings, compose, `.env.example`, `.dockerignore`, Dockerfile-ok.
- **Hivatalos források** (a hivatkozások az ADR-ekben):
  - **Claude Code subagent-frontmatter** (https://code.claude.com/docs/en/sub-agents):
    - csak a `name` és a `description` kötelező;
    - a `tools` lehet vesszős string vagy YAML-lista, hiányában a subagent minden eszközt örököl;
    - az ismeretlen mezőket a Claude Code csendben figyelmen kívül hagyja;
    - van natív `maxTurns` és `color` mező.
  - **`yaml` (eemeli)** (https://eemeli.org/yaml/): `parseDocument`, `doc.errors`, a csomópontok `range`-e, YAML 1.2 core séma (a `yes`/`no`/`on`/`off` string), `maxAliasCount` = 100, nincs függősége, böngészőben is fut.
  - **Hono** (`parseBody`, `bodyLimit`) és **Bun DOM-tesztelés** (https://bun.com/docs/test/dom: `@happy-dom/global-registrator`, preload).
  - **Agent SDK:** az M1 nem használja, ezért SDK-API-t nem kellett ellenőrizni.
- **Új ADR-ek:**
  - **0012** – `.md` formátum:
    - bejegyzésekre bontás;
    - ismert kulcsok, köztük az új `x-agent-studio-name`, `x-agent-studio-max-turns` és `x-agent-studio-tags`;
    - `failsafe`-sémás olvasás, ezért a `model` mindig string;
    - engedékeny egysoros tartalék;
    - kanonikus skalár-szabály;
    - normalizálás és garancia;
    - `agents.md_source`; az `inherit` a domainben `null`.
  - **0013** – verziózás:
    - minden `PUT` új verziót ad, `expectedVersion`-nel (optimista zár);
    - a visszaállítás új verzió, és a slug szerkeszthető;
    - törlés: 409 `AGENT_IN_USE`;
    - új végpont: `GET /agents/:id/versions/:v`;
    - zip-export és multipart import (`dryRun`, `overwrite`, státusztábla).
    - A projekt-munkaterületre szóló export/import az M2-be kerül.
  - **0014** – öt új hibakód (`SLUG_TAKEN`, `VERSION_CONFLICT`, `AGENT_IN_USE`, `UPSTREAM_UNAVAILABLE`, `NOT_CONFIGURED`), `DomainError`, általános 415-üzenet, érvénytelen útvonal-paraméter → 404, per-fájl import-kódok, az ADR 0009 kiegészítése (fordítási idő, ismeretlen kód a kliensben).
  - **0015** – üzemeltetés:
    - alkalmazás-szerepkör + egyszeri `migrate` szolgáltatás;
    - `edge`/`backend` hálózatok;
    - digestek, `.dockerignore`, web `USER`, log-rotáció, fejlécek;
    - lock határidővel;
    - a `/health` bejelentkezés nélkül csak `{ status, time }`;
    - `MASTER_KEY` opcionális (hiányában a `POST /credentials` 503);
    - a `WORKSPACE_ROOTS` elválasztója `:`;
    - cookie-jegyzet; a rate limit vizsgálata lezárva; WebSocket nincs.
  - **0016** – Vue DOM-tesztek a `bun test` alatt: happy-dom fájlonként, `.vue` betöltő Bun-pluginnel; a vitest elvetve.
- **A terv:**
  - minden feladathoz: érintett fájlok, ellenőrizhető elfogadási feltételek, „Nem cél”, függőség, security-review és védett fájl;
  - párhuzamosítási hullámok, a közös fájlok gazdái és a `bun.lock` szabálya;
  - a SPEC 12 feltételeinek megfeleltetése, mérföldkő-lezárási lista, az M2/M3-ra átvitt követelmények.
- **Az ADR 0011 12. pontjának pontosításai** (nem tartalmi változások):
  - az MP1 nem tartalmaz shared Zod-sémákat: a `modelMap` a T3-ba, a credential-sémák a T11-be, az `engineConfig` az M3-MP5-be kerül, így a védett feladat kicsi;
  - a `CLAUDE_MODEL_ALIASES` a `packages/shared`-ben van, nem a `db/constants.ts`-ben;
  - az MP3 két feladatra bomlik (api: T13, UI: T14);
  - a modell-listából a `claude-` ID-k kiesnek.
- **Saját, kisebb döntés a T11-ben:** a credential-ciphertext AAD-ja `agent-studio:credential:v1:<id>:<provider>`, így egy DB-ben átírt provider nem vezethet Anthropic-kulcsot a DeepInfrához. Ez a terv része, nem külön ADR.

## Nyitott kérdések / kockázatok
**Csak az ember dönthet:**
1. **Előzetes jóváhagyás a védett merge-ekhez** (T2 migráció; T15 és T16 compose / `.env.example` / `Caddyfile`). Ugyanúgy, mint az M0 15. döntésénél: „mehet a merge, ha a tester, a reviewer és a security APPROVE”.
   - A T2 a kritikus út elején áll (T2 → T5 → T8 → T9 → T10). Jóváhagyás nélkül az agent-könyvtár egésze vár.

**Kockázatok (döntés nem kell, figyelni kell):**
- **A `pre-m1-hardening` merge-e előfeltétel:** a lint-szabályok, a loopback és az `ApiErrorCode` típus onnan jön. Ha nem merge-el előbb, a T1 és a T15 ütközik vele (`error.ts`, `host.ts`-kommentek, `dev-setup.md`).
- **SPEC-eltérések** (az ADR-ekben indokolva, az orchestrator delegált döntésével). A `SPEC.md`-be még nincsenek bejelölve, mert az a `docs/`-on kívül van:
  - `agents.md_source`;
  - `x-agent-studio-name`;
  - `GET /agents/:id/versions/:v`;
  - `expectedVersion`;
  - az import `dryRun`/`overwrite` mezői;
  - új env-változók (`APP_DB_USER`, `APP_DB_PASSWORD`, `MIGRATION_DATABASE_URL`);
  - a projekt-munkaterületre szóló export/import az M2-ben.
- **A bájtazonosság határai (ADR 0012):**
  - egzotikus YAML (több soron átnyúló flow-mapping 0. oszlopban, kulcs-aliasok) `INVALID_YAML`;
  - a nem kebab-case `name` elutasított;
  - az engedékeny tartalék eltérhet attól, ahogy a Claude Code ugyanazt a sort értelmezi. Ennek a parsere nem dokumentált.
- **A becsült méretek becslések.** Ha egy feladat fejlesztői diffje 900 sor fölé nő, a developer álljon meg, és az orchestrator bontsa tovább: a tesztek és a mintafájlok hamar felduzzadnak.
- **Az `app.ts`/`index.ts` ütközései** a párhuzamos api-feladatok (T5, T6, T11, T13, T15) között várhatók. Triviálisak, de minden rebase után újra kell futtatni a teszteket.
- **A T7 `.vue` betöltője saját kód** (ADR 0016). Ha a Bun-plugin nem működik megbízhatóan, a T7 developere álljon meg, és jelezze. Ilyenkor a tartalék: a Modal-logika kiemelése tiszta TS-be + DOM-teszt happy-dommal, SFC nélkül.
- **A T15/T16 kézi Docker-ellenőrzései** (hálózati elérés, digest-lekérés) hálózatot és Dockert igényelnek a fejlesztői gépen.
- Az ADR-eket független reviewer még nem látta.

## Következő lépésnek
- **Orchestrator:**
  1. commitolja a `feat/m1-plan` branchen:
     - `docs/plan/M1.md`;
     - `docs/decisions/0012-agent-md-format-and-round-trip.md`;
     - `docs/decisions/0013-agent-versioning-and-import-export.md`;
     - `docs/decisions/0014-error-codes-m1.md`;
     - `docs/decisions/0015-m1-operations-hardening.md`;
     - `docs/decisions/0016-web-dom-component-tests.md`;
     - `docs/handoff/M1-architect.md`.
  2. **Javaslat:** reviewer és security-reviewer kör a terven és az ADR-eken a merge előtt, mint az ADR 0011-nél. Különösen:
     - ADR 0012 (parser, nem megbízható bemenet);
     - ADR 0013 (import);
     - ADR 0015 (DB-jogok, `/health`);
     - a T11 titkosítási formátuma.
  3. kérje meg az embert az 1. nyitott kérdésre (előzetes jóváhagyás a T2, T15 és T16 merge-éhez);
  4. a `pre-m1-hardening` merge-e után indítsa az 1. hullámot: **T1, T2, T3, T7, T15**, saját worktree-kben;
  5. egy kis, csak dokumentációs követő feladatban jelölje be a `SPEC.md`-ben az `[ADR 0012]`–`[ADR 0015]` eltéréseket: 4.1 (`md_source`), 6. (új végpont és törzsmezők), 9. (`x-agent-studio-*` kulcsnevek, `inherit` → `null`), 10. (új env-változók, `WORKSPACE_ROOTS` elválasztó).
- **Integrator (merge-kor):** a `PROGRESS.md`-be:
  - „Aktuális mérföldkő: M1”, a 16 feladat listája;
  - a lezárt tételek: kliensenkénti rate limit (ADR 0015 9.), `WORKSPACE_ROOTS` elválasztó (döntve);
  - az átvitt M2/M3-követelmények a `docs/plan/M1.md` végéről.
- **Developerek:** a feladatukhoz a `docs/plan/M1.md` megfelelő szakasza és a hivatkozott ADR-ek a mérvadók. A külső API-kat (`yaml`, `fflate`, `diff`, happy-dom, `@vue/test-utils`, Hono `parseBody`/`bodyLimit`, `vue/compiler-sfc`) kód előtt a hivatalos dokumentációból ellenőrizzék.

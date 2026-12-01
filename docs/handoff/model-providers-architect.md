# model-providers – DeepInfra-modellek támogatása – architect

Branch: `feat/model-providers` (worktree: `/home/richrd/projects/agent-studio-wt/model-providers`). Csak dokumentáció, kód nincs.

**A változások nincsenek commitolva.** Ebben a sessionben nem volt shell-hozzáférésem, git parancsot nem tudtam futtatni. A commitot az orchestrator vagy a következő agent végezze, három commitban:
- `docs(decisions): add ADR 0011 for DeepInfra model providers`
- `docs(spec): add deepinfra auth mode and model map (ADR 0011)`
- `docs(handoff): add model-providers architect handoff`

## Összefoglaló
**Javaslat:** a DeepInfra-modellek **ugyanazon a Claude Agent SDK-motoron** fussanak, harmadik hitelesítési módként (`auth_mode = deepinfra`).
- **Útvonal:** a DeepInfra hivatalos, Claude Code-hoz dokumentált Anthropic-kompatibilis végpontja (`https://api.deepinfra.com/anthropic`), `ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN` env-vel.
- **Saját motor nem kell.** A SPEC 2.3 ("nincs saját LLM-hívó réteg") sértetlen marad.
- **Modellválasztás:** az agent `model` mezője alias marad, a projekt `model_map`-je oldja fel DeepInfra-ID-re. Egyedi agentnél teljes DeepInfra-ID is megadható.
- **Modell-lista:** a DeepInfra publikus, kulcs nélküli modell-listájából jön, az api-n át, cache-elve, szabad szöveges tartalékkal.
- **Gyerek-env:** szigorú allowlist. Az `ANTHROPIC_BASE_URL` csak kódbeli konstansként, csak `deepinfra` módban és csak `ANTHROPIC_AUTH_TOKEN`-nel együtt kerülhet bele. Ez lezárja a T6 security 1–2. találatát is.
- **Sémaváltozás:** egyetlen additív migráció, az M1 első feladatában.
- **Ütemezés:** M0 nem változik. A munka M1-be (séma, credentialök, modell-lista, agent-mező), M2-be (projekt DeepInfra-módja) és M3-ba kerül (spike, env-allowlist, health, hibák).

**Fő kockázat:** az Anthropic hivatalosan nem támogatja, hogy a Claude Code nem Claude modellekkel fusson. A DeepInfra dokumentációja nem írja le kifejezetten a tool use támogatását. Ezért az M3 első lépése egy valódi kulccsal végzett spike, és ennek eredménye kapuként dönt a `deepinfra` mód élesítéséről.

## Mit csináltam
- **Elolvastam:**
  - `CLAUDE.md`, `SPEC.md` (teljes), `PROGRESS.md`, `docs/plan/M0.md` (eleje);
  - ADR 0002, 0005, 0008, 0009;
  - `docs/handoff/M0-T6-security.md`;
  - a `db-bootstrap` worktree-ből `docs/handoff/M0-T3-developer.md` és `.env.example` (a main-en még nincs ott);
  - `packages/db/src/constants.ts`, `schema/{agents,projects,system,enums}.ts`, `apps/runner/src/subscription-env.ts`, és a `packages/shared/src/redact.ts` mintái.
- **Kutattam (csak hivatalos forrás, az URL-ek az ADR "Források" részében):**
  - DeepInfra: az Anthropic-kompatibilis végpont, az OpenAI-végpont, a tool calling, valamint a modell-lista API-k (`/v1/models`, `/models/list`, `/anthropic/v1/models`).
  - Claude Code / Agent SDK:
    - gateway-dokumentáció (formátum, fejlécek, nem Claude modellek, model discovery);
    - env-változók (`CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST`, `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`, a modell-slotok, `CLAUDE_CONFIG_DIR`);
    - hitelesítési sorrend és credential-tárolás;
    - az SDK `env` / `model` / `settingSources` opciói;
    - az SDK áttekintője (licenc).
- **Megírtam:** `docs/decisions/0011-model-providers-deepinfra.md` (Kontextus / Opciók / Döntés / Következmények / Források). Benne a feladatbontás mérföldkövenként (10. pont, M1-MP1 … M3-MP6).
- **Módosítottam a `SPEC.md`-t.** Minden változott bekezdés, táblázatsor és kódsor `[ADR 0011]` jelölést kapott; `grep -n "ADR 0011" SPEC.md` mindet megtalálja. Érintett részek:
  - 2.1 (6.), 2.3;
  - 4.1: Agent.model, Project.auth_mode/credential_id/model_map, Run.total_cost_usd, Credential.provider;
  - 5.1, 5.2, 5.6;
  - 6 (`/credentials`, új `/providers/deepinfra/models`, `/health`);
  - 7.3 (modell, env, költség), 7.5 (új `deepinfra` mód és allowlist bekezdés, `api_key` izolált config dir, `/health`);
  - 8.1 (értékalapú redakció);
  - 10 (`RUNNER_STATE_DIR`, nincs DeepInfra env);
  - 12 (M1, M2, M3 tartalom és elfogadási pontok; M0 változatlan);
  - 13 (4. döntés).
- **Kódot, tesztet, migrációt, `.env.example`-t és `PROGRESS.md`-t nem módosítottam.**

### Kutatási eredmények röviden
| Kérdés | Válasz | Forrás |
|---|---|---|
| DeepInfra OpenAI-végpont | `https://api.deepinfra.com/v1/openai`, `Authorization: Bearer`, `tools`/`tool_choice` támogatott | docs.deepinfra.com/chat/overview, /chat/tool-calling |
| DeepInfra Anthropic-végpont | **Van**: `https://api.deepinfra.com/anthropic` (`/v1/messages`, `count_tokens`, `/v1/models`); Bearer vagy `x-api-key`; Claude Code-hoz dokumentált env-ekkel | docs.deepinfra.com/integrations/anthropic |
| Modell-ID formátum | `org/Model-Name`, `MODEL:VERSION`, `deploy_id:…`; továbbárult Claude: `anthropic/claude-…` | ugyanott |
| Tool use | OpenAI-felületen dokumentált (párhuzamos: "quality may vary", nested: nem). Az Anthropic-felületen **nincs kifejezetten leírva**. Modellenkénti képességlista nincs | docs.deepinfra.com/chat/tool-calling, /api-reference/models/* |
| SDK nem Anthropic backenddel | Működik `ANTHROPIC_BASE_URL`-lel (Anthropic Messages formátum), de az Anthropic **nem támogatja** nem Claude modellekkel | code.claude.com/docs/en/llm-gateway, /llm-gateway-protocol |
| OAuth-szivárgás veszélye | **Dokumentált**: credential-változó nélküli `ANTHROPIC_BASE_URL` mellett a claude.ai-login tokenje megy a gatewayre | code.claude.com/docs/en/llm-gateway |
| Settings-fájl felülírás | A settings `env` felülírja a shell env-et. A `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST=1` letiltja, hogy a settings-fájlok végpontot vagy credentialt állítsanak | code.claude.com/docs/en/llm-gateway-connect, /env-vars |
| Kulcs a Bash-ből | `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` eltávolítja (név- és értékminta alapján) | code.claude.com/docs/en/env-vars |

## Nyitott kérdések / kockázatok
1. **Értelmezés (megerősítendő):** a "setup" kifejezést projekt- és agent-konfigurációként (credential, `auth_mode`, agent `model`, projekt `model_map`) és env/dev-setupként értelmeztem. Telepítő varázslót vagy globális modellválasztót nem terveztem. Ez az én értelmezésem, az ADR is így jelöli.
2. **Kell valódi DeepInfra-kulcs és keret a spike-hoz (M3-MP0).** Kérdések: van-e DeepInfra-fiók, mekkora költséget enged az ember a spike-ra, és ki futtatja. A kulcsot az ember adja meg credentialként vagy egy helyi shellben; agent ne lássa, és ne kerüljön fájlba.
3. **A spike-nak igazolnia kell** (a dokumentáció nem igazolja):
   - a tool use teljes útja (Read, Edit, Bash, Grep, Glob) a DeepInfra Anthropic-végpontján;
   - hogy a `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB` az `ANTHROPIC_AUTH_TOKEN`-t is eltávolítja;
   - hogy a `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST` figyelmen kívül hagyja a projekt `.claude/settings.json`-jában megadott `ANTHROPIC_BASE_URL`-t, és nem rontja el az előfizetéses módot;
   - az SDK hibaformája 401/402/429/404 esetén;
   - a `total_cost_usd` értéke ismeretlen ID-re;
   - hogy szükséges-e a `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1`;
   - mely modellek tartják be a stage-keretet (átadó fájl, `VERDICT:`);
   - az izolált `CLAUDE_CONFIG_DIR` mellett nincs-e first-run/onboarding akadály nem interaktív módban.
4. **Nem támogatott útvonal** (Anthropic: "doesn't support routing Claude Code to non-Claude models"). Tiltást a felhasznált hivatalos oldalakon nem találtam; az SDK-ra a Commercial Terms vonatkozik. Ha az ember jogi megerősítést akar, azt neki kell elvégeznie; én nem értékeltem jogilag.
5. **Adatkezelés:** `deepinfra` módban a kód és a task spec harmadik félhez kerül. Ez üzleti döntés, projektenként. A terv figyelmeztetést ad, tiltást nem.
6. **Scope-bővülés az M1-ben:** a credentialök CRUD-ja eddig egyik mérföldkőben sem szerepelt kifejezetten. Az M1-be tettem, mert az M2 projekt-szerkesztő erre épül. Az M1-terv architectje ezt mozgathatja az M2-be, ha az M1 túl nagy.
7. **`/health`:** csak DeepInfrát használó üzemben a `claudeAuth` miatt az összesített állapot `degraded` maradhat. MVP-ben elfogadottnak jelöltem. Ha zavaró, egy későbbi ADR 0005-módosítás tegye függővé attól, hogy van-e `subscription` projekt.
8. **Új hibakód:** `UPSTREAM_UNAVAILABLE` (502), ADR 0009-bővítéssel az M1-MP3-ban.
9. **Migráció sorszáma:** a T3 `0000_init`-je még nincs a main-en. Ha a T3 merge előtt változik, az M1-MP1 migrációja ettől függetlenül a drizzle-kit által adott következő sorszámot kapja; a terv nem rögzít fájlnevet.
10. **Új függőség nincs a tervben.** A modell-lista a beépített `fetch`-csel készül.

## Következő lépésnek
- **Orchestrator:**
  1. Commitolja a három fájlt (lásd fent), majd kérjen reviewert. A SPEC-diff `grep -n "ADR 0011" SPEC.md`-vel átnézhető.
  2. Döntsön az ADR 0011 elfogadásáról (javasolt → elfogadva), és kérdezze meg az embert a 2. és az 5. pontról.
- **Integrator (merge-kor):** a `PROGRESS.md` "Blokkolók / nyitott kérdések" részébe kerüljön be:
  - az M3 előfeltételek közé: az M3-MP0 spike és az M3-MP5 (env-allowlist). Utóbbi lezárja a T6 security 1., 2., 5. és 6. pontját;
  - az M1-terv elé: az M1-MP1/MP2/MP3 feladatok (ADR 0011, 10. pont).
- **M1-tervező architect:** az M1-MP1 (védett migráció, emberi jóváhagyás) legyen az első M1-feladat, az M1-MP2 és az M1-MP3 utána, párhuzamosíthatóan.
- **M3-tervező architect:**
  - az M3-MP0 spike-ot tegye az SDK-motor feladata elé;
  - a spike eredményét írja be az ADR 0011-be (státusz → elfogadva vagy módosítva);
  - sikertelen tool use esetén új ADR-t írjon a saját motorról (SPEC 2.3-módosítással, emberi döntéssel).

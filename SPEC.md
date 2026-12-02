# AgentStudio – Funkcionális és technikai specifikáció

> Munkanév: **AgentStudio**. Verzió: 0.1 (MVP). Nyelv: a UI magyar, a kód, az azonosítók és a commit üzenetek angolul.

---

## 1. Cél és kontextus

Egy self-hosted webes felület, amelyben a felhasználó (egyetlen admin) **agenteket definiál**, azokat **projektekhez csapatként rendeli**, **munkafolyamatot (pipeline-t) állít össze** emberi jóváhagyási kapukkal, majd **feladatokat futtat** a csapattal, és élőben követi a munkájukat.

A rendszer a **Claude Agent SDK**-ra épül. Nem helyettesíti a Claude Code-ot, hanem kezelőfelület fölötte: az agent-definíciók exportálhatók `.claude/agents/*.md` formátumba, így ugyanaz a csapat a terminálból indított Claude Code-ban is elérhető.

### 1.1 Felhasználási esetek (példák)
- **Fejlesztés:** Tervező → Fejlesztő → Tesztelő → Reviewer egy git repón; ha minden ellenőrzés zöld, az integrátor automatikusan merge-el, az ember utólag összefoglalót kap, és egy kattintással visszavonhatja.
- **Marketing:** Stratéga → Szövegíró → Vizuális prompter → Brand reviewer; a kimenet markdown fájl, publikálás előtt jóváhagyás.
- **Elemzés:** Előszűrő → Idézet-ellenőrző → Kalibráló dokumentumokon; a végső döntés emberi.

A rendszernek tehát **nem csak kódolós** projekteket kell kezelnie: a projekt munkaterülete lehet git repo vagy egy sima mappa.

---

## 2. Scope

### 2.1 MVP (ebben a verzióban kötelező)
1. Agent-könyvtár: CRUD, verziózás, export/import `.claude/agents/*.md` formátumban.
2. Projektek: munkaterület (git repo vagy mappa), `CLAUDE.md` szerkesztés, hitelesítési mód kiválasztása.
3. Csapat és munkafolyamat: agentek hozzárendelése a projekthez, lépések sorrendje, jóváhagyási kapuk, review-hurok.
4. Feladatok: létrehozás, státusz, egyszerű lista nézet (a kanban lehet MVP+).
5. Futtatás: egy feladat végigvitele a pipeline-on, élő event stream, jóváhagyás/visszaküldés gombok.
6. **[ADR 0011]** Hitelesítési módok projektenként: **előfizetés** (bejelentkezett `claude` CLI), **API kulcs** (Anthropic) vagy **DeepInfra** (DeepInfra-kulcs és DeepInfra-modellek, az SDK-n keresztül, lásd 7.5).
7. Seed adatok: 6 csapat-sablon (lásd 11. fejezet).
8. Automatikus integráció: a kapuk után az integrátor merge-el (és ha a beállítás kéri, pushol), visszavonási lehetőséggel (7.7).

### 2.2 MVP+ (később, de az architektúra ne zárja ki)
- Kanban tábla drag & droppal.
- Párhuzamos futások (több feladat egyszerre, külön worktree-ben).
- Költség- és tokenkövetés dashboard.
- Triggerek: GitHub issue címke, webhook, ütemezés.
- Docker-sandbox futásonként.
- Több felhasználó, szerepkörök.

### 2.3 Nem cél
- **[ADR 0011]** Saját LLM-hívó réteg (minden a Claude Agent SDK-n megy; a DeepInfra-modellek is, a DeepInfra Anthropic-kompatibilis végpontján át).
- Multi-tenant SaaS, Claude.ai-bejelentkezés kínálása más felhasználóknak (ezt a felhasználási feltételek nem engedik – lásd 7.5).

---

## 3. Tech stack

| Réteg | Választás | Megjegyzés |
|---|---|---|
| Runtime | **Bun** | minden TypeScript szolgáltatáshoz |
| Nyelv | **TypeScript** (strict) | |
| Backend API | **Hono** Bunon | REST + WebSocket |
| Runner | külön Bun process (`apps/runner`) | ugyanazt a DB-t használja |
| Agent motor | **`@anthropic-ai/claude-agent-sdk`** | implementálás előtt az aktuális API-t a hivatalos dokumentációból ellenőrizni kell |
| Adatbázis | **PostgreSQL 16** + **Drizzle ORM** | migrációk Drizzle Kittel |
| Job queue | Postgres tábla + `FOR UPDATE SKIP LOCKED` | nincs külön queue-függőség |
| Frontend | **Nuxt 3** (Vue 3, TypeScript) | SPA mód elég |
| UI komponensek | **Tailwind CSS** + saját komponensek (`@nuxtjs/tailwindcss`) | ADR 0001 |
| Validáció | **Zod** | közös sémák a `packages/shared`-ben |
| Konténer | Docker Compose | `db`, `api`, `web`, `caddy` konténerben; a **runner a hoston fut** (ADR 0002). **[ADR 0015]** Egyszeri `migrate` szolgáltatás futtatja a migrációt; `edge` (caddy, web, api) és `backend` (api, migrate, db) hálózat; az alkalmazás nem-superuser DB-szerepkörrel csatlakozik. |
| Reverse proxy | Caddy | |
| Tesztek | `bun test` (unit/integration), Playwright (E2E, MVP+) | **[ADR 0016]** Vue DOM-komponenstesztek happy-dommal a `bun test` alatt. |

### 3.1 Monorepo struktúra

```
agent-studio/
├─ apps/
│  ├─ api/          # Hono REST + WebSocket
│  ├─ runner/       # job feldolgozó, Agent SDK hívások
│  └─ web/          # Nuxt 3 frontend
├─ packages/
│  ├─ db/           # Drizzle séma, migrációk, seed
│  └─ shared/       # Zod sémák, típusok, agent-md parser/serializer
├─ docker/
├─ docs/
│  ├─ decisions/    # ADR-ek
│  └─ handoff/      # agentek közti átadó fájlok sablonjai
├─ CLAUDE.md
├─ SPEC.md
└─ PROGRESS.md
```

---

## 4. Domain modell

### 4.1 Entitások

**Agent**
| Mező | Típus | Leírás |
|---|---|---|
| id | uuid | |
| slug | text, unique | kebab-case, ebből lesz a fájlnév |
| name | text | megjelenített név |
| description | text | mikor kell használni (a Claude Code ez alapján delegál) |
| system_prompt | text | az agent instrukciói |
| tools | text[] | engedélyezett eszközök, pl. `Read`, `Edit`, `Bash` |
| model | text, nullable | **[ADR 0011]** Ismert alias (`inherit`, `default`, `best`, `fable`, `sonnet`, `opus`, `haiku`, `sonnet[1m]`, `opus[1m]`, `opusplan`) vagy teljes modell-ID (`^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$`). A `claude-` előtagú ID (kis- és nagybetűtől függetlenül) csak előfizetéses és API kulcsos projektben futtatható, minden más teljes ID (pl. `org/Model-Name`) csak DeepInfra projektben. DeepInfra projektben az alias a projekt `model_map`-je szerint oldódik fel (7.3). **[ADR 0012]** Az `inherit` és az üres érték `null`-ként tárolódik. |
| max_turns | int, default 30 | biztonsági limit lépésenként |
| tags | text[] | pl. `dev`, `marketing`, `review` |
| version | int | minden mentés új verziót ad; **[ADR 0013]** a mentés optimista zárral történik (`expectedVersion`, eltérésnél 409) |
| md_source | jsonb, nullable | **[ADR 0012]** az importált `.md` frontmatter-bejegyzéseinek nyers szövege, a bájtazonos exporthoz; az UI-ban létrehozott agentnél `null` |
| created_at, updated_at | timestamptz | |

**AgentVersion** – az Agent mezőinek pillanatképe (`agent_id`, `version`, `snapshot jsonb`). Egy futás mindig egy konkrét verzióra hivatkozik, hogy reprodukálható legyen.

**[ADR 0013]** A `snapshot` alakja `{ schemaVersion: 1, slug, name, description, systemPrompt, tools, model, maxTurns, tags, mdSource }`. A verziók nem módosíthatók és nem törölhetők (csak az agenttel együtt); a visszaállítás új verziót hoz létre.

**Project**
| Mező | Típus | Leírás |
|---|---|---|
| id | uuid | |
| name | text | |
| slug | text, unique | kebab-case; a worktree útvonalában használjuk (7.2) |
| description | text | |
| workspace_type | enum `git` \| `folder` | |
| workspace_path | text | abszolút útvonal a runner gépén |
| default_branch | text, nullable | gitnél pl. `main` |
| auth_mode | enum `subscription` \| `api_key` \| `deepinfra`, **default: `subscription`** | **[ADR 0011]** lásd 7.5 |
| credential_id | uuid, nullable | **[ADR 0011]** `api_key` módban kötelező, és `anthropic` providerű credential kell; `deepinfra` módban kötelező, és `deepinfra` providerű credential kell; `subscription` módban `null` |
| model_map | jsonb, nullable | **[ADR 0011]** csak `deepinfra` módban, ott kötelező: `{ default: { id, contextTokens\|null }, opus?, sonnet?, haiku? }` azonos alakú bejegyzésekkel; DeepInfra modell-ID-k (7.3) |
| claude_md | text | szerkeszthető; futás előtt kiíródik a munkaterületre |
| done_definition | text[] | parancsok, pl. `bun test`, `bun run lint` (0 exit code = siker) |
| merge_policy | enum `manual` \| `auto_merge` \| `auto_merge_push`, default `auto_merge` | lásd 7.7 |
| protected_paths | text[] | glob minták; az ezeket érintő változás nem merge-elődik automatikusan |
| max_auto_merge_lines | int, default 1500 | e fölött emberi döntés kell |
| created_at, updated_at | | |

**Workflow** (projektenként egy aktív; MVP-ben 1:1 a projekttel)
| Mező | Típus |
|---|---|
| id, project_id | uuid |
| name | text |

**WorkflowStage**
| Mező | Típus | Leírás |
|---|---|---|
| id, workflow_id | uuid | |
| position | int | sorrend |
| agent_id | uuid | ki végzi |
| name | text | pl. "Implementáció" |
| instructions | text | lépés-specifikus kiegészítés az agent promptjához |
| requires_approval | bool | a lépés után megáll, ember dönt |
| is_review | bool | reviewer lépés: kimenete `APPROVE` vagy `CHANGES_REQUESTED` |
| on_reject_goto_stage_id | uuid, nullable | review-hurok célja (pl. vissza a fejlesztőhöz) |
| max_loops | int, default 3 | ennyi visszaküldés után emberi döntés kell |
| run_done_checks | bool | a lépés végén lefutnak a `done_definition` parancsok |

**Task**
| Mező | Típus | Leírás |
|---|---|---|
| id, project_id | uuid | |
| title | text | |
| spec | text (markdown) | cél + elfogadási feltételek |
| status | enum | `backlog`, `queued`, `running`, `awaiting_approval`, `changes_requested`, `done`, `failed`, `cancelled` |
| branch | text, nullable | gitnél `agent/<task-short-id>` |
| created_at, updated_at | | |

**Run** – egy feladat egy végrehajtása a pipeline-on.
| Mező | Típus |
|---|---|
| id, task_id | uuid |
| status | enum `queued`, `running`, `paused`, `integrating`, `succeeded`, `failed`, `cancelled` |
| current_stage_id | uuid |
| loop_count | jsonb (stage_id → szám) |
| started_at, finished_at | timestamptz |
| total_cost_usd | numeric, nullable (**[ADR 0011]** csak `api_key` módban értelmes; `subscription` és `deepinfra` módban `null`) |
| input_tokens, output_tokens | bigint |
| engine_config | **[ADR 0011]** jsonb, nullable – a run indulásakor rögzített `{ authMode, credentialId, modelMap }`; a run minden stage-e ebből dolgozik, a projekt közbeni módosítása csak a következő runra hat |
| integration | jsonb, nullable – `{ status: pending\|merged\|pushed\|conflict\|blocked\|reverted, merge_commit, title, body, blocked_reason?, merged_at, reverted_at? }` |

**StageExecution** – egy lépés egy lefutása.
| Mező | Típus |
|---|---|
| id, run_id, stage_id | uuid |
| agent_version_id | uuid |
| attempt | int |
| status | enum `running`, `succeeded`, `failed`, `rejected`, `approved` |
| verdict | enum `APPROVE`, `CHANGES_REQUESTED`, null |
| summary | text (az agent összefoglalója) |
| handoff_path | text (a kimeneti átadó fájl relatív útvonala) |
| sdk_session_id | text, nullable |
| started_at, finished_at | |

**RunEvent** – az élő stream perzisztált formája.
| Mező | Típus |
|---|---|
| id | bigserial |
| run_id, stage_execution_id | uuid |
| ts | timestamptz |
| type | enum `assistant_text`, `tool_use`, `tool_result`, `system`, `check_result`, `status_change`, `error` |
| payload | jsonb (redaktálva, lásd 8.1) |

**Approval**
| Mező | Típus |
|---|---|
| id, run_id, stage_execution_id | uuid |
| decision | enum `approve`, `reject`, `cancel` |
| comment | text – visszaküldésnél ez megy az agentnek |
| decided_at | timestamptz |

**Credential**
| Mező | Típus |
|---|---|
| id | uuid |
| name | text |
| provider | **[ADR 0011]** enum `anthropic` \| `deepinfra`, default `anthropic`; létrehozás után nem módosítható. Az `anthropic` kulcsnak `sk-ant-` előtagja kell legyen. A `deepinfra` kulcs sehol nem tartalmazhatja az `sk-ant-` sztringet (kis- és nagybetűtől függetlenül). |
| encrypted_api_key | bytea (AES-256-GCM, kulcs: `MASTER_KEY` env) |
| last4 | text |
| created_at | |

**Job** (queue)
| Mező | Típus |
|---|---|
| id | bigserial |
| type | text (`start_run`, `resume_run`, `integrate`, `revert`) |
| payload | jsonb |
| status | `pending`, `processing`, `done`, `failed` |
| locked_at, attempts, last_error | |

### 4.2 Állapotgép (Run)

```
queued → running ──(stage kész, nincs kapu)──→ running (következő stage)
running ──(requires_approval)──→ paused [Task: awaiting_approval]
paused ──approve──→ running (következő stage)
paused ──reject + comment──→ running (on_reject_goto_stage vagy ugyanaz a stage)
running ──(review: CHANGES_REQUESTED, loop < max)──→ running (on_reject_goto_stage)
running ──(review: CHANGES_REQUESTED, loop = max)──→ paused (emberi döntés)
running ──(utolsó stage kész, merge_policy = manual)──→ succeeded [Task: done]
running ──(utolsó stage kész, merge_policy ≠ manual)──→ integrating (7.7)
integrating ──(merge [+ push] sikeres)──→ succeeded [Task: done]
integrating ──(konfliktus, auto-feloldás sikertelen / védett fájl / check fail)──→ paused (emberi döntés)
bármely ──(hiba / max_turns / done-check fail 2× egymás után)──→ failed
bármely ──cancel──→ cancelled
```

---

## 5. Funkcionális követelmények képernyőnként

### 5.1 Agent-könyvtár (`/agents`)
- Lista: név, leírás, tagek, eszközök, utolsó módosítás; szűrés tag szerint, keresés.
- Szerkesztő: minden mező. A system prompt markdown editor (monospace, legalább 20 sor). Az eszközválasztó multiselect az ismert eszközökből (`Read`, `Write`, `Edit`, `Bash`, `Grep`, `Glob`, `WebFetch`, `WebSearch`, `TodoWrite`), szabad szöveges bővítéssel (MCP eszközök).
- **[ADR 0011]** Modellmező:
  - választó az ismert aliasokból (4.1) és szabad szöveges teljes modell-ID;
  - egy "DeepInfra-modell választása" lista a `GET /providers/deepinfra/models` alapján kitölti a szabad mezőt. A listán nem szereplő ID-t is elfogadja, figyelmeztetéssel;
  - a UI jelzi, hogy a DeepInfra-ID csak DeepInfra projektben futtatható.
- **Előnézet:** a generált `.md` fájl élőben (frontmatter + törzs).
- **Export:** egy agent vagy az összes letöltése `.md` fájlként (zip); "Exportálás projektbe" gomb, ami a kiválasztott projekt munkaterületén a `.claude/agents/<slug>.md` fájlba ír.
  - **[ADR 0013]** Az „Exportálás projektbe” az M2-ben készül, mert projektek és munkaterület-hozzáférés kell hozzá.
- **Import:** `.md` fájl(ok) feltöltése, vagy beolvasás egy projekt `.claude/agents/` mappájából. Ütközésnél választás: felülírás új verzióként / kihagyás.
  - **[ADR 0013]** A feltöltés próbafuttatással indul (fájlonkénti eredmény és ütközésenkénti döntés), utána írja be a kiválasztottakat. A projekt mappájából való beolvasás az M2-ben készül.
- Verziótörténet: korábbi verziók listája, diff nézet, visszaállítás.
- Törlés csak akkor engedélyezett, ha egyik aktív workflow sem használja (különben hibaüzenet a hivatkozó projektekkel).
  - **[ADR 0013]** Akkor sem törölhető, ha egy korábbi futás (stage execution) valamelyik verziójára hivatkozik.

### 5.2 Projektek (`/projects`, `/projects/:id`)
- Lista: név, munkaterület típusa, hitelesítési mód, nyitott feladatok száma, utolsó futás.
- **[ADR 0011]** Létrehozás/szerkesztés: minden Project mező. Mentéskor validáció:
  - az útvonal létezik és írható; gitnél érvényes repo;
  - API kulcsos módban kötelező egy `anthropic` credential;
  - DeepInfra módban kötelező egy `deepinfra` credential és a `model_map.default`.
- **[ADR 0011]** DeepInfra módban a projekt-szerkesztő:
  - a `model_map` bejegyzéseit a DeepInfra-listából választja (a `contextTokens` a lista `max_input_tokens` értékéből töltődik);
  - figyelmeztet, ha a workflow bármely agentjének modellje nem illik a projekt módjához;
  - jól láthatóan figyelmeztet, ezzel a tartalommal: „DeepInfra módban az agentek eszközei (fájlolvasás, keresés, Bash) a runner gépén **minden olyan fájlt elérhetnek, amelyet a runner operációs rendszerbeli felhasználója olvasni tud**, és ezek tartalma a DeepInfrához (harmadik félhez) kerülhet. Ide tartozik a munkaterület, más repók, a `~/.claude` könyvtár (az Anthropic-bejelentkezés tokenje) és az AgentStudio `.env` fájlja (`MASTER_KEY`, `DATABASE_URL`) is. Erre nincs technikai korlátozás.”;
  - figyelmeztet, hogy nem Claude-modellek használata az Anthropic által nem támogatott útvonal.
- `CLAUDE.md` szerkesztő; "Beolvasás a munkaterületről" és "Kiírás a munkaterületre" gombok. **[ADR 0011]** Megjegyzés a szerkesztőnél: a futás a `CLAUDE.md` szövegét a system promptba teszi, ezért az `@path` importok nem bontódnak ki (7.3).
- Done-definition: parancslista szerkesztése; "Próbafuttatás" gomb (lefuttatja a parancsokat és megmutatja a kimenetet).

### 5.3 Csapat és munkafolyamat (`/projects/:id/workflow`)
- Lépések függőleges listája; sorrend drag & droppal vagy fel/le gombokkal.
- Lépésenként: agent kiválasztása a könyvtárból, név, kiegészítő instrukció, kapcsolók (`requires_approval`, `is_review`, `run_done_checks`), review lépésnél a visszaküldés célja és a `max_loops`.
- "Sablonból" gomb: a 11. fejezet sablonjai közül választva létrehozza a lépéseket (és a hiányzó agenteket).
- Validáció: legalább 1 lépés; review lépésnél kötelező a visszaküldési cél, és az csak egy korábbi lépés lehet.
- **[ADR 0011]** Mentéskor figyelmeztetés (nem tiltás), ha egy lépés agentjének modellje nem illik a projekt hitelesítési módjához (7.3).

### 5.4 Feladatok (`/projects/:id/tasks`)
- Lista státusz szerint csoportosítva (MVP); a kanban MVP+.
- Létrehozás: cím + spec (markdown, sablonnal: *Cél / Elfogadási feltételek / Nem cél / Megjegyzések*).
- Műveletek: "Futtatás" (Job-ot hoz létre), "Megszakítás", "Újrafuttatás".

### 5.5 Futás nézet (`/runs/:id`)
- Fejléc: feladat, státusz, aktuális lépés, eltelt idő, (API módban) költség.
- Pipeline-sáv: lépések chipekkel, mindegyiknél állapot és próbálkozásszám.
- Élő event stream WebSocketen: az agent szövege, tool hívások (összecsukható), tool eredmények (rövidítve, kibontható), check eredmények.
- Lépésenkénti panel: összefoglaló, átadó fájl tartalma, gitnél a diff (`git diff <default_branch>...<branch>`).
- Jóváhagyási kapunál: **Jóváhagyom**, **Visszaküldöm** (kötelező komment), **Megszakítom**.
- **Integráció panel** (git projekteknél), lásd 7.7:
  - állapot: merge-elve / pusholva / konfliktus / blokkolva (indokkal) / visszavonva; a merge commit hash-e és a generált leírás,
  - **Visszavonás** gomb merge-elt runon (`git revert -m 1 <merge_commit>`, megerősítő dialógussal),
  - blokkolt állapotban: **Merge most** (az ember felülbírálja a blokkot) és **Vissza a fejlesztőhöz** (kötelező komment).
- **Integrációs napló** (`/integrations`): az összes automatikus merge időrendben, projektenként szűrhetően – ez helyettesíti a merge-enkénti jóváhagyást.
- Újratöltés után a stream a DB-ből visszaáll, és onnan folytatódik élőben.

### 5.6 Beállítások (`/settings`)
- **[ADR 0011]** Credentialök kezelése: név, provider (`Anthropic` / `DeepInfra`), kulcs. Mentés után csak az utolsó 4 karakter látszik. A credential nem szerkeszthető, csak törölhető; törléskor a megerősítő dialógus felsorolja az azt használó projekteket.
  - **[ADR 0015]** Ha a szerveren nincs beállítva a `MASTER_KEY`, kulcs nem menthető (503 `NOT_CONFIGURED`); a lista és a törlés ilyenkor is működik.
- Előfizetéses mód állapota: a runner gépén be van-e jelentkezve a `claude` CLI (egészség-ellenőrzés endpoint). **[ADR 0011]** A UI jelzi, hogy ez csak előfizetéses projektekhez szükséges.
- **[ADR 0011]** DeepInfra állapota: elérhető-e a DeepInfra API a runner gépéről (`/health` `deepinfra` check), ha van DeepInfra credential.
- Globális limitek: alapértelmezett `max_turns`, max párhuzamos futás (MVP: 1).

### 5.7 Hitelesítés
- Egyfelhasználós: admin jelszó (`ADMIN_PASSWORD_HASH` env, argon2) + HTTP-only session cookie.
- Alapértelmezésként csak localhost/VPN mögül érhető el; a Caddy konfig ezt dokumentálja.

---

## 6. API (REST + WebSocket)

Minden válasz JSON; minden bemenetet Zod validál; hibaformátum: `{ error: { code, message, details? } }`.

**[ADR 0014]** A hibakódok zárt listája az ADR 0009 és 0014 szerint. Érvénytelen útvonal-paraméter (pl. nem UUID `:id`) 404, hibás query-paraméter 400; a `U+0000`-t tartalmazó bemenet 400. Minden válasz `Cache-Control: no-store`.

```
POST   /auth/login | POST /auth/logout | GET /auth/me

GET    /agents                 ?tag=&q=
POST   /agents
GET    /agents/:id
PUT    /agents/:id             # új verziót hoz létre; [ADR 0013] törzs: expectedVersion (eltérésnél 409)
DELETE /agents/:id
GET    /agents/:id/versions
GET    /agents/:id/versions/:v # [ADR 0013] egy verzió pillanatképe (diffhez)
POST   /agents/:id/versions/:v/restore   # [ADR 0013] törzs: { expectedVersion }; új verziót hoz létre
GET    /agents/:id/export      # text/markdown
POST   /agents/export          # zip, body: { ids?: [] }; [ADR 0013] legfeljebb 1000 id
POST   /agents/import          # multipart .md fájlok; [ADR 0013] mezők: files, dryRun, overwrite
POST   /projects/:id/agents/export   # kiírás a munkaterületre; [ADR 0013] M2
POST   /projects/:id/agents/import   # beolvasás a munkaterületről; [ADR 0013] M2

GET    /projects | POST /projects
GET    /projects/:id | PUT /projects/:id | DELETE /projects/:id
POST   /projects/:id/claude-md/pull | /push
POST   /projects/:id/checks/dry-run

GET    /projects/:id/workflow
PUT    /projects/:id/workflow  # teljes lépéslista atomikus cseréje
POST   /projects/:id/workflow/from-template  { templateId }
GET    /templates

GET    /projects/:id/tasks | POST /projects/:id/tasks
GET    /tasks/:id | PUT /tasks/:id
POST   /tasks/:id/run          # → { runId }
POST   /runs/:id/cancel
GET    /runs/:id               # run + stage executions
GET    /runs/:id/events?after=<eventId>
POST   /runs/:id/approvals     { stageExecutionId, decision, comment? }
GET    /runs/:id/diff
POST   /runs/:id/integrate     # blokkolt integráció kézi felülbírálása → integrate job
POST   /runs/:id/revert        # merge visszavonása → revert job
GET    /integrations           ?projectId=&status=

GET    /credentials | POST /credentials | DELETE /credentials/:id   # [ADR 0011] body/válasz: provider is; a lista a használó projekteket is mutatja
GET    /providers/deepinfra/models   # [ADR 0011] { models: [{ id, maxInputTokens }], fetchedAt, stale }; kulcs nélkül, cache-elve; hiba: 502 UPSTREAM_UNAVAILABLE
GET    /health                 # db, runner heartbeat, claude CLI login állapot, [ADR 0011] DeepInfra elérhetőség; [ADR 0015] bejelentkezés nélkül csak { status, time }

WS     /ws/runs/:id            # szerver → kliens: RunEvent JSON-ok; a kliens ?after=<id>-vel csatlakozik
```

---

## 7. Runner – a futtatás logikája

### 7.1 Életciklus
1. A runner pollozza a `jobs` táblát (`FOR UPDATE SKIP LOCKED`, 1 s intervallum), és heartbeatet ír (`runner_heartbeat` tábla vagy kulcs).
2. `start_run`: előkészíti a munkaterületet (7.2), majd lefuttatja az első stage-et.
3. Minden stage után a 4.2-es állapotgép alapján dönt: következő stage / pause / loop / kész / hiba.
4. `resume_run`: jóváhagyás vagy visszaküldés után a backend hozza létre; a runner a következő megfelelő stage-től folytatja.
5. **Újraindítás-tűrés:** ha a runner leáll, induláskor a `running` állapotú runokat megvizsgálja; a félbemaradt stage executiont `failed`-re állítja, és a runt `paused`-ba teszi "A runner újraindult" üzenettel (ember dönt az újrafuttatásról).

### 7.2 Munkaterület
- **git:** feladatonként külön worktree: `<workspace_path>/../.agent-studio-worktrees/<project-slug>/<task-short-id>`, branch: `agent/<task-short-id>`, a `default_branch`-ről indítva. Ha már létezik (újrafuttatás), újrahasználja.
- **folder:** a munkaterület maga a mappa; a kimenetek a `outputs/<task-short-id>/` alá kerülnek.
- Futás előtt kiírja: `CLAUDE.md` (a projektből), `.claude/agents/*.md` (a workflow összes agentje az aktuális verzióval), `.agent-studio/task.md` (a feladat specje). **[ADR 0011]** A `CLAUDE.md` és a `.claude/agents/*.md` csak a terminálos Claude Code-használathoz és exporthoz készül; az SDK-session ezeket nem olvassa be (`settingSources: []`, 7.3).
- Merge-et és pusht **kizárólag az integrációs lépés** (7.7) végez, a projekt `merge_policy`-ja szerint. A pipeline többi agentje nem merge-elhet és nem pusholhat. Force push semmilyen esetben nincs.

### 7.3 Egy stage végrehajtása
- Az Agent SDK `query()` hívása (a pontos szignatúrát a hivatalos dokumentációból ellenőrizni kell), a következő beállításokkal:
  - `cwd`: a worktree / munkaterület,
  - **[ADR 0011]** system prompt: az agent `system_prompt`-ja + a 7.4-es **stage-keret** + a projekt `claude_md` mezője (preset prompt esetén `systemPrompt.append`-del); az `@path` importok nem bontódnak ki,
  - engedélyezett eszközök: az agent `tools` listája (whitelist),
  - **[ADR 0011]** modell, a run indulásakor rögzített `engine_config` alapján:
    - `subscription` és `api_key` módban az agent `model` mezője (ha `inherit` vagy `default`, akkor nem adjuk meg);
    - `deepinfra` módban a feloldott DeepInfra-ID:
      - `inherit`/`default`/`fable`/üres → `model_map.default`;
      - `opus`/`best`/`opus[1m]`/`opusplan` → `model_map.opus`; `sonnet`/`sonnet[1m]` → `model_map.sonnet`; `haiku` → `model_map.haiku`; ha nincs, `model_map.default`;
      - DeepInfra-ID → önmaga.
    - Ha az agent modellje nem illik a projekt módjához (Claude-ID DeepInfra projektben, vagy DeepInfra-ID más módban), a run `paused`, magyarázó üzenettel.
  - `maxTurns`: az agent `max_turns` értéke,
  - permission mód: nem interaktív, a whitelisten kívüli eszközt elutasítja,
  - **[ADR 0011]** `env`: a 7.5-ös allowlist szerint összeállított környezet (soha nem a runner teljes env-je),
  - **[ADR 0011]** `settingSources: []` és `strictMcpConfig: true` minden módban: user, project és local settings (hookok, `apiKeyHelper`, settings-env, `.mcp.json`, `.claude/agents/`, `CLAUDE.md`-fájlok) nem töltődnek be. Ezen csak az ADR 0011 szerinti spike bizonyítéka alapján lehet lazítani.
- Az SDK minden üzenetét RunEventté alakítja, redaktálja (8.1), menti, és publikálja a WebSocket-feliratkozóknak (Postgres `LISTEN/NOTIFY` az api felé).
- **[ADR 0011]** Az SDK result üzenetéből menti a usage-et, a session ID-t és (csak `api_key` módban) a költséget.
- Ha `run_done_checks` aktív: lefuttatja a `done_definition` parancsokat a munkaterületen (timeout parancsonként 10 perc), és az eredményt `check_result` eventként menti. Hiba esetén a stage egyszer automatikusan újrafut a check kimenetével kiegészítve; második hiba után a run `failed` (vagy `paused`, ha a stage-en be van kapcsolva a kapu).
  - **[ADR 0011]** A done-check parancsok csak a 7.5-ös bázis-allowlistet kapják env-ként (credential, `ANTHROPIC_*`, `CLAUDE_CODE_*` és a runner titkai nélkül). Ha egy projekt tesztjeinek extra env kell, azt a projekt saját konfigurációjából kell olvasniuk.

### 7.4 Stage-keret (minden agent promptja elé/mögé fűzve)
```
Te a(z) "{stage.name}" lépést végzed a(z) "{project.name}" projektben.
Feladat: .agent-studio/task.md
Korábbi lépések átadó fájljai: .agent-studio/handoff/ (olvasd el őket először).
{ha visszaküldés: "A korábbi munkádat visszaküldték. Indoklás: {comment vagy reviewer kimenete}"}
{stage.instructions}

Ha végeztél, írd meg az átadó fájlt ide: .agent-studio/handoff/{position}-{stage-slug}-{attempt}.md
Formátum:
## Összefoglaló
## Mit csináltam
## Nyitott kérdések / kockázatok
## Következő lépésnek
{ha is_review: "Az utolsó sor pontosan ez legyen: VERDICT: APPROVE vagy VERDICT: CHANGES_REQUESTED"}
```
- A verdiktet a runner az átadó fájl utolsó `VERDICT:` sorából olvassa ki. Ha hiányzik vagy érvénytelen: a stage `failed`, és ember dönt.
- Gitnél a stage végén a runner commitol a branchre: `agent({stage-slug}): {task.title} [attempt {n}]` (ha volt változás).

### 7.5 Hitelesítési módok
- **subscription (alapértelmezett):** az SDK környezetéből **kimarad** az `ANTHROPIC_API_KEY` (**[ADR 0011]** és minden más `ANTHROPIC_*` változó, a lenti allowlist szerint), így az SDK a runner gépén bejelentkezett `claude` CLI hitelesítését használja. Ezért a runner a hoston fut, a felhasználó saját fiókjával (ADR 0002). Csak a felhasználó saját munkájára használható; a UI ezt a projekt-szerkesztőben egy figyelmeztető szöveggel jelzi.
  - **[ADR 0011]** Ebben a módban a runner env-jéből örökölt `CLAUDE_CONFIG_DIR` (ha be van állítva) megmarad, mert ott él a login; a health-ellenőrzés ugyanezt használja.
  - Ha a bejelentkezés hiányzik vagy lejárt, a `/health` és a futás nézet egyértelmű hibát mutat ("Futtasd a `claude` parancsot a runner gépén, és jelentkezz be"), a run pedig `paused` állapotba kerül, nem `failed`-be.
  - Előfizetési limit elérésekor (rate limit / usage limit hiba az SDK-tól) a run `paused` állapotba kerül "Elérted az előfizetési limitet" üzenettel, és ember indítja újra. Automatikus újrapróbálkozás nincs.
- **api_key:** a credential (`provider = anthropic`) visszafejtve, kizárólag az adott SDK hívás környezetében kerül átadásra `ANTHROPIC_API_KEY`-ként; soha nem kerül logba, eventbe vagy fájlba. **[ADR 0011]** Izolált, credential nélküli `CLAUDE_CONFIG_DIR`-rel fut (`<RUNNER_STATE_DIR>/claude-config/api_key`).
- **[ADR 0011] deepinfra:** a credential (`provider = deepinfra`) visszafejtve, kizárólag az adott SDK hívás környezetében kerül átadásra `ANTHROPIC_AUTH_TOKEN`-ként.
  - Mellette `ANTHROPIC_BASE_URL=https://api.deepinfra.com/anthropic`. Ez kódbeli konstans, nem konfigurálható, és soha nem öröklődik.
  - A feloldott DeepInfra-ID kerül az `ANTHROPIC_MODEL`, az `ANTHROPIC_DEFAULT_{OPUS,SONNET,HAIKU,FABLE}_MODEL` és a `CLAUDE_CODE_SUBAGENT_MODEL` változóba, így Anthropic modell-ID nem jut a DeepInfrához. A `CLAUDE_CODE_MAX_CONTEXT_TOKENS` a bejegyzés `contextTokens` értéke, ha nem ismert, `131072`.
  - Izolált, credential nélküli `CLAUDE_CONFIG_DIR`-rel fut (`<RUNNER_STATE_DIR>/claude-config/deepinfra`).
  - Hibák: hiányzó (törölt) credential, érvénytelen kulcs, elfogyott egyenleg, DeepInfra rate limit (saját üzenettel, nem az előfizetési limitével) vagy nem elérhető modell esetén a run `paused` magyarázó üzenettel. Automatikus újrapróbálkozás nincs.
  - Ez az Anthropic által nem támogatott útvonal (nem Claude modell a Claude Code alatt); részletek és kockázatok: ADR 0011. A mód élesítése az ADR 0011 spike-kapuján múlik.
- **[ADR 0011] Izolált config könyvtár (`api_key`, `deepinfra`):** minden SDK-hívás előtt ellenőrzött. Valódi könyvtár (nem symlink), a runner felhasználójáé, `0700` jogú, és nincs benne `.credentials.json`, `settings.json` vagy `settings.local.json`. Eltérés esetén nincs SDK-hívás, a run `paused`.
- **[ADR 0011] Runner-oldali credential-ellenőrzés minden SDK-hívás előtt:** a credential providere egyezik a móddal; `deepinfra` módban a kulcs (kisbetűsítve) nem tartalmazza az `sk-ant-` sztringet. Eltérés esetén nincs SDK-hívás, a run `paused`.
- **[ADR 0011] Gyerekfolyamat-környezet: a runner minden gyerekfolyamata allowlistet kap**, soha nem a runner teljes env-jét. Ez vonatkozik az SDK-sessionre, a done-checkekre (7.3), az integráció git- és check-parancsaira (7.7) és a `claude auth status` health-ellenőrzésre.
  - Bázis-allowlist: `PATH` (relatív elemek nélkül), `HOME`, `USER`, `LOGNAME`, `SHELL`, `LANG`, `LC_*`, `TERM`, `TZ`, `TMPDIR`, `XDG_RUNTIME_DIR`, és ha be vannak állítva, a proxy-változók és a `NODE_EXTRA_CA_CERTS`.
  - Az integráció git-parancsai ezen felül az `SSH_AUTH_SOCK`-ot kapják (push). A health-ellenőrzés a `subscription` módé szerinti `CLAUDE_CONFIG_DIR`-t kapja.
  - Az SDK ezen felül a módonként fent felsorolt változókat kapja, valamint mindig a `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST=1`, `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1`, `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` és `DISABLE_AUTOUPDATER=1` értéket.
  - Minden más kimarad: `ANTHROPIC_*`, `CLAUDE_CODE_*`, felhőszolgáltató-változók és a runner saját titkai (`DATABASE_URL`, `MASTER_KEY`, `SESSION_SECRET`, `ADMIN_PASSWORD_HASH`).
  - Az `ANTHROPIC_BASE_URL` kizárólag `deepinfra` módban, kizárólag `ANTHROPIC_AUTH_TOKEN`-nel együtt szerepelhet.
  - A titkokat tartalmazó **fájlok** (pl. az AgentStudio `.env`-je) a runner felhasználója számára továbbra is olvashatók; ezt az 5.2-es figyelmeztetés kimondja.
- A `/health` endpoint jelzi, hogy előfizetéses módban elérhető-e a bejelentkezés. **[ADR 0011]** Ha van DeepInfra credential, azt is, hogy a DeepInfra API elérhető-e a runner gépéről (kulcs nélküli lekérés; a kulcs érvényességét nem ellenőrzi). Az összesített állapot csak `unreachable` esetén romlik (`degraded`).

### 7.6 Limitek és biztonsági szelepek
- `max_turns` stage-enként; `max_loops` review-hurkonként.
- Globális futásidő-limit runonként (alapértelmezés 2 óra) – túllépéskor `paused`.
- MVP-ben egyszerre 1 futó run (konfigurálható).

### 7.7 Automatikus integráció (orchestrator / integrátor)

A merge-et nem az ember végzi, hanem egy **beépített integrátor lépés**, amely minden git-es workflow végén automatikusan lefut (nem kell a workflow-szerkesztőben felvenni). Az ember a **szabályokat** állítja be, nem az egyes merge-eket hagyja jóvá.

**Projekt-beállítás: `merge_policy`**
| Érték | Viselkedés |
|---|---|
| `manual` | nincs automatikus merge; a run `succeeded`, a branch megmarad |
| `auto_merge` (**alapértelmezett**) | merge a `default_branch`-be **lokálisan**, push nélkül |
| `auto_merge_push` | merge + `git push origin <default_branch>` |

**Előfeltételek – mind kötelező, különben `blocked`:**
1. A workflow minden review lépése `APPROVE` verdikttel zárult (a legutóbbi próbálkozásnál).
2. Nincs nyitott, el nem döntött jóváhagyási kapu.
3. A branch nem tartalmaz változást a projekt `protected_paths` mintáira (alapértelmezés: `.env*`, `**/migrations/**`, `.github/workflows/**`, `docker-compose*.yml`, `Caddyfile`). Ezekhez mindig emberi döntés kell.
4. A diff mérete nem lépi túl a `max_auto_merge_lines` értéket (alapértelmezés: 1500 sor).

**Lépések (determinisztikus kód + agent, ahol kell):**
1. `git fetch` (ha van remote), majd a feladat branchének rebase-elése a friss `default_branch`-re.
2. **Konfliktus esetén:** a fejlesztő agent egyszer megpróbálja feloldani (külön stage execution, a konfliktusos fájlokkal és a két oldal handoffjaival), utána újra lefut a reviewer. Ha a feloldás nem sikerül, vagy a reviewer nem hagyja jóvá: `conflict` → `paused`.
3. A `done_definition` parancsok **újrafuttatása a rebase-elt állapoton**. Ha bármelyik hibás: `blocked`.
4. Merge `--no-ff`-fel, hogy egy commitként visszavonható legyen. A merge commit üzenetét az integrátor agent generálja (csak olvasó hívás: `Read`, `Grep`, `Glob`, `Bash` csak `git log`/`git diff`-re): `title` (≤ 72 karakter, conventional commit) + törzs (*Összefoglaló*, *Változások*, *Tesztelés*, *Kockázatok*, *Feladat*). A kimenetet Zod validálja.
5. `auto_merge_push` esetén push. Elutasított push esetén (pl. a remote közben előrébb jár) egyszer újrakezdi az 1. lépéstől, utána `paused`.
6. A feladat branchét és a worktree-t a runner törli, a run `integration` mezője és egy `status_change` event rögzíti az eredményt.

**Visszavonás:** `revert` job: `git revert -m 1 <merge_commit>` a `default_branch`-en (és push, ha a policy ezt írja elő); a run `integration.status` értéke `reverted` lesz, a feladat visszakerül `backlog`-ba.

**Biztonsági korlátok:**
- Force push, `reset --hard` a `default_branch`-en vagy history-átírás soha nincs.
- Az integrátor lépést nem az LLM vezérli: a git műveleteket a runner kódja hajtja végre, az LLM csak a commit üzenetet írja és a konfliktust oldja fel (utóbbit a fejlesztő agent, review-val).
- Egy projekten egyszerre csak egy integráció futhat (Postgres advisory lock projektenként).
- **[ADR 0011]** Az integráció git- és check-parancsai (1., 3., 4., 5. lépés és a visszavonás) a 7.5-ös bázis-allowlistet kapják env-ként; a git-parancsok ezen felül az `SSH_AUTH_SOCK`-ot. Az integrátor agent SDK-hívása a projekt módja szerinti env-et kapja, mint bármely stage.

A beépített integrátor agent promptja: `packages/shared/builtin-agents/integrator.md` (a UI-ban nem szerkeszthető, MVP).

---

## 8. Nem-funkcionális követelmények

### 8.1 Biztonság
- API kulcsok titkosítva tárolva (AES-256-GCM); a `MASTER_KEY` csak env változóban él.
- Redakció a RunEventekben: API kulcs minták (`sk-ant-…`), `.env` tartalom, tokenek, jelszó-mezők → `[REDACTED]`. **[ADR 0011]** Az aktív credential pontos értéke, valamint annak base64, base64url és URL-kódolt alakja is redaktálandó, mert a DeepInfra-kulcsnak nincs ismert előtagja. Ez a RunEventekre, a logra, a `jobs.last_error`-ra és a run állapotüzeneteire is vonatkozik; az SDK stderr-je nem kerül nyersen logba.
- A Bash eszköz csak azoknál az agenteknél engedélyezett, akiknél ez kifejezetten be van állítva; a reviewer jellegű agentek alapból nem kapnak `Edit`/`Write` jogot.
- A runner nem fér hozzá éles titkokhoz; a projekt munkaterületén lévő `.env` fájlokat a dokumentáció szerint ki kell zárni (a `CLAUDE.md` sablon tartalmazza ezt a szabályt).
- Minden állapotváltozás és jóváhagyás auditálva (RunEvent `status_change`).

### 8.2 Megbízhatóság
- Minden állapot a DB-ben él; a runner állapotmentes, és újraindítható.
- Idempotens job-feldolgozás (`attempts`, `last_error`).

### 8.3 Teljesítmény
- Az event stream késleltetése < 1 s a runner és a böngésző között.
- A futás nézet 5000 event felett virtualizált listát használ.

### 8.4 Megfigyelhetőség
- Strukturált JSON log (pino vagy hasonló) mindhárom szolgáltatásban, `run_id`/`stage_execution_id` korrelációval.

### 8.5 Minőség
- TypeScript strict, ESLint + Prettier.
- Unit tesztek: agent-md parser/serializer (oda-vissza konverzió), állapotgép, redakció, verdict-parser.
- Integrációs tesztek: API végpontok tesztadatbázissal; a runner egy **mockolt SDK adapterrel** (az SDK-t egy `AgentEngine` interfész mögé kell tenni, hogy tesztelhető legyen).

---

## 9. Az `.md` agent-formátum (export/import)

```markdown
---
name: reviewer
description: Kódellenőrzés minden befejezett feladat után, merge előtt.
tools: Read, Grep, Glob, Bash
model: inherit
---
<system_prompt tartalma>
```
- `name` = `slug`; `tools` vesszővel elválasztott lista; ha `model` üres vagy `inherit`, akkor kimarad.
- **[ADR 0011]** A `model` mindig stringként olvasandó. Ha az értéket egy YAML-parser nem stringként értelmezné (pl. `null`, `true`, `no`, `123`), a serializer idézőjelbe teszi; más értéket nem idéz.
- Az AgentStudio-specifikus mezők (`max_turns`, `tags`) a frontmatterben `x-agent-studio-` előtaggal szerepelnek, hogy a Claude Code figyelmen kívül hagyja őket.
- Követelmény: `parse(serialize(agent)) == agent` minden mezőre (unit teszt).
- **[ADR 0012]** Kulcsnevek: `x-agent-studio-name` (a megjelenített név; kimarad, ha egyenlő a sluggal), `x-agent-studio-max-turns` (kimarad, ha 30) és `x-agent-studio-tags` (kimarad, ha üres). Minden más `x-agent-studio-*` kulcs hiba. Az ismert mezők `failsafe` YAML-sémával, stringként olvasódnak; az `inherit` `null`-ként tárolódik.
- **[ADR 0012]** Idézés: a serializer minden olyan string értéket idéz (`JSON.stringify`), amelyet egy YAML 1.2 (core) vagy YAML 1.1 parser nem ugyanazon stringként olvasna vissza (pl. `yes`, `no`, `on`, `off`, `null`, `~`, `123`, `1:30`); minden más értéket plainként ír.
- **[ADR 0012]** Nyers megőrzés: az egyéb (nem ismert) frontmatter-kulcsok és a változatlan ismert mezők eredeti szövege megmarad (`agents.md_source`). Egy importált YAML-listás `tools` listaként, egy `model: inherit` sor változatlanul megy ki az exportban; a fenti kanonikus kiírás (vesszős `tools`, kimaradó `inherit`) csak a megváltozott vagy az UI-ban létrehozott mezőkre érvényes.
- **[ADR 0012]** Normalizálás és szigor: a BOM eltávolítódik, a sorvégek LF-re, a fájlvégi záró `---` `---\n`-re alakul, és a kulcsok kanonikus sorrendbe kerülnek (ismert kulcsok, majd az egyebek eredeti sorrendben). A frontmattert a parser teljes YAML-dokumentumként is ellenőrzi; idézett vagy `?`-es kulcs, alias, anchor, tag és a `U+0000` karakter érvénytelen fájlt jelent.

---

## 10. Konfiguráció (env)

```
DATABASE_URL=postgres://...
MASTER_KEY=<32 byte base64>          # [ADR 0015] az api-ban opcionális: nélküle a kulcsmentés 503 NOT_CONFIGURED
ADMIN_PASSWORD_HASH=<argon2>
SESSION_SECRET=<random>
COOKIE_SECURE=false                  # true, ha HTTPS mögött fut (Secure cookie flag)
RUNNER_MAX_CONCURRENT=1
RUN_TIMEOUT_MINUTES=120
WORKSPACE_ROOTS=/home/user/projects   # csak ezeken belüli útvonal adható meg projektnek; [ADR 0015] több gyökér ':'-tal elválasztva
RUNNER_STATE_DIR=~/.local/state/agent-studio   # [ADR 0011] opcionális; a runner izolált CLAUDE_CONFIG_DIR-jei
APP_DB_USER=agent_studio_app          # [ADR 0015] a nem-superuser alkalmazás-szerepkör neve
APP_DB_PASSWORD=<random>              # [ADR 0015] az alkalmazás-szerepkör jelszava
MIGRATION_DATABASE_URL=postgres://... # [ADR 0015] opcionális; a tulajdonos (migráló) szerepkör URL-je
```
- `WORKSPACE_ROOTS`-on kívüli `workspace_path` mentését a backend elutasítja.
- **[ADR 0011]** `RUNNER_STATE_DIR`: abszolút útvonal, vagy `~/`-rel kezdődő útvonal, amelyet a runner maga fejt ki (a `.env`-betöltő nem teszi meg). Más relatív érték esetén a runner indításkor hibával leáll.
- **[ADR 0011]** DeepInfra-hoz nincs env-változó: a kulcs credentialként a DB-ben van (titkosítva), a base URL kódbeli konstans. `DEEPINFRA_API_KEY` vagy `DEEPINFRA_BASE_URL` nem létezik, és a runner env-jében lévő `ANTHROPIC_*` / `CLAUDE_CODE_*` változók egyetlen gyerekfolyamathoz sem jutnak el (7.5).
- **[ADR 0015]** A `DATABASE_URL` az alkalmazás-szerepkörre mutat (api, runner). A migrációt a `MIGRATION_DATABASE_URL` (ennek hiányában a `DATABASE_URL`) futtatja, és ugyanez hozza létre vagy frissíti az alkalmazás-szerepkört; compose-ban egy egyszeri `migrate` szolgáltatás. A `MASTER_KEY` szigorú base64, dekódolva pontosan 32 bájt.

---

## 11. Seed: csapat-sablonok

Minden sablon a hiányzó agenteket is létrehozza. A promptok legyenek kidolgozottak (szerep, lépések, kimeneti formátum, tiltások), ne egysoros helykitöltők.

1. **Szoftverfejlesztés (általános)** – Tervező → Fejlesztő (`run_done_checks`) → Tesztelő (`run_done_checks`) → Reviewer (`is_review`, vissza a Fejlesztőhöz, `requires_approval`).
2. **Ügyfél-integráció (külső API, pl. számlázás)** – Tervező → Fejlesztő → Tesztelő (szándékosan hibás bemenetekkel, sandbox környezetben) → Security reviewer (`is_review`) → kapu. A Tervező instrukciójában: "éles műveletet (pl. végleges számla kiállítása) a rendszer soha nem végezhet automatikusan, csak előnézetet".
3. **Többbérlős backend (Django/Paperless fork)** – Scope-őr (az igényt összeveti a `docs/scope.md`-vel, a scope-on kívüli kérésre árajánlat-vázlatot készít, `requires_approval`) → Fejlesztő → Tenant-izolációs tesztelő → DevOps → Reviewer (`is_review`).
4. **Termék: böngészőbővítmény + adatvédelem** – Fejlesztő → Red-team tesztelő (PII-szivárgás keresése tesztkorpuszon) → Privacy reviewer (`is_review`, `requires_approval`).
5. **Marketing tartalomgyár** (`folder` munkaterület) – Stratéga → Szövegíró → Vizuális prompter → Brand reviewer (`is_review`, vissza a Szövegíróhoz, `requires_approval`). Kimenet: `outputs/<task>/post.md`.
6. **Dokumentum-elemzés (jogi előszűrés)** (`folder`) – Előszűrő → Idézet-ellenőrző (minden állításhoz szó szerinti idézet kell, és ellenőrzi, hogy az idézet szerepel a forrásban) → kapu (jogász dönt).

Újrahasznosítható közös agentek: `reviewer`, `security-reviewer`, `scope-guard`, `red-team-tester` – ezeket több sablon is használja.

---

## 12. Mérföldkövek és elfogadási feltételek

Minden mérföldkő végén: zöld tesztek, zöld lint, frissített `PROGRESS.md`, és (ahol releváns) rövid demó-leírás.

**M0 – Váz**
- Monorepo, Docker Compose (db, api, web, caddy), runner a hoston (`bun run runner`), Drizzle séma + első migráció, `/health`, bejelentkezés, Tailwind alap layout.
- ✅ `docker compose up` + `bun run runner` után a login működik, és a `/health` zöld (runner heartbeat és a `claude` CLI bejelentkezési állapota is látszik).

**M1 – Agent-könyvtár**
- CRUD, verziózás, `.md` export/import, előnézet.
- **[ADR 0013]** A projekt-munkaterületre szóló export és import (5.1 „Exportálás projektbe”, beolvasás a projekt mappájából; `/projects/:id/agents/*`) az M2-be kerül.
- **[ADR 0011]** Modell-szolgáltatók alapja:
  - migráció: `auth_mode` + `deepinfra`, `credentials.provider`, `projects.model_map`, `runs.engine_config`, `runner_heartbeat.provider_checks`;
  - credentialök API-ja (AES-256-GCM helperrel) és a `/settings` UI providerrel, két külön feladatban;
  - `GET /providers/deepinfra/models`;
  - az agent modellmezője aliaslistával és DeepInfra-listával, YAML-biztos `model` szerializálással.
- **[ADR 0015]** Üzemeltetési keményítés: nem-superuser DB-szerepkör és egyszeri `migrate` szolgáltatás, compose-hálózatok, digestek, a `/health` bejelentkezés nélkül csak összefoglalót ad.
- ✅ Egy importált `.md` agent módosítás nélküli exportja bájtra azonos (a frontmatter-sorrend normalizálása után).
  - **[ADR 0012]** A normalizálás része a BOM eltávolítása, a CRLF/CR → LF és a fájlvégi záró `---` sorvége is.
- ✅ **[ADR 0011]** Credentialök és modellmező:
  - egy `deepinfra` credential menthető, és csak a `last4` látszik;
  - `sk-ant-` (bármilyen kis- és nagybetűs írással) tartalmú kulcs `deepinfra` providerrel nem menthető;
  - az agent-szerkesztő a DeepInfra modell-listából választott ID-t elmenti, és az exportált `.md` `model` mezőjében változatlanul megjelenik;
  - a `model: "null"`-szerű értékek oda-vissza konverziója is azonos.

**M2 – Projektek, workflow, sablonok**
- Projekt CRUD, validációk, `CLAUDE.md` pull/push, workflow szerkesztő, a 11. fejezet sablonjai seedként.
- **[ADR 0011]** A projekt-szerkesztőben a `deepinfra` mód: provider szerint szűrt credential-választó, `model_map`-szerkesztő, az 5.2-es figyelmeztetések; modell-eltérés figyelmeztetése a projekt és a workflow mentésekor.
- **[ADR 0013]** Agentek exportja a projekt munkaterületére és importja onnan (`/projects/:id/agents/export|import`), az importált egyéb frontmatter-mezők kiemelt jelzésével.
- ✅ Sablonból létrehozott projekt workflow-ja helyes sorrendben, a megfelelő kapcsolókkal jön létre.
- ✅ **[ADR 0011]** `deepinfra` projekt nem menthető `deepinfra` credential vagy `model_map.default` nélkül, és nem menthető `anthropic` credentiallel. Az 5.2-es host-fájl figyelmeztetés a `deepinfra` mód kiválasztásakor megjelenik.

**M3 – Runner: egy lépés**
- Job queue, worktree előkészítés, `AgentEngine` interfész + Claude Agent SDK implementáció, event stream WS-en, mindkét hitelesítési mód.
- **[ADR 0011]**
  - Az SDK-motor előtt DeepInfra-spike: az ember futtatja valódi kulccsal (ADR 0011, M3-MP0).
  - Allowlist-alapú env a runner **minden** gyerekfolyamatának; izolált, minden hívás előtt ellenőrzött `CLAUDE_CONFIG_DIR`-ek; `settingSources: []`; run-szintű `engine_config`.
  - A `deepinfra` mód mint harmadik hitelesítési mód, a modell-feloldással.
  - `/health` `deepinfra` check, DeepInfra-hibák → `paused`.
- ✅ Egy egylépéses workflow egy teszt-repón lefut, az eventek élőben látszanak, a commit létrejön a feladat branchén.
- ✅ **[ADR 0011]** Unit tesztek igazolják:
  - sem az SDK-nak, sem a done-check, sem az integrációs parancsoknak átadott env-ben nincs `DATABASE_URL`, `MASTER_KEY` és `SESSION_SECRET`;
  - `ANTHROPIC_BASE_URL` csak `deepinfra` módban, csak a konstans értékkel és csak `ANTHROPIC_AUTH_TOKEN`-nel együtt szerepel, akkor is, ha a runner env-jében más érték van;
  - a `settingSources` minden módban `[]`;
  - symlinkes, idegen tulajdonú, nem `0700` jogú vagy tiltott fájlt tartalmazó config könyvtár mellett nincs SDK-hívás.
- ✅ **[ADR 0011]** Ha a spike sikeres, és az ember a valódi env-builderrel is megismételte a kulcsellenőrzéseket: ugyanaz az egylépéses workflow `deepinfra` projektben is lefut (kézi ellenőrzés valódi kulccsal, CI-n kívül). Addig, illetve sikertelen spike esetén a `deepinfra` mód futtatása le van tiltva egyértelmű UI-üzenettel, és sikertelen spike esetén új ADR dönt a továbbiakról.

**M4 – Pipeline, kapuk, review-hurok**
- Teljes állapotgép, done-checkek, verdict parser, jóváhagyás/visszaküldés, max_loops, újraindítás-tűrés.
- ✅ Fejlesztő → Reviewer workflow: a reviewer `CHANGES_REQUESTED`-del visszaküld, a fejlesztő javít, a második körben `APPROVE` → kapu → jóváhagyás után `done`. A runner leállítása futás közben → újraindulás után `paused` állapot magyarázattal.

**M5 – Feladat- és futásnézetek csiszolása**
- Diff nézet, átadó fájlok megjelenítése, költség/usage kijelzés, hibakezelés a UI-ban, **automatikus integráció** (7.7), integrációs napló, visszavonás.
- ✅ Böngésző-újratöltés után a futás nézet adatvesztés nélkül visszaáll.
- ✅ `auto_merge` policyval egy jóváhagyott run után a `default_branch`-en megjelenik egy `--no-ff` merge commit generált üzenettel, a feladat branche és worktree-je törlődik.
- ✅ Védett fájlt érintő vagy rebase után piros tesztű branch nem merge-elődik: `blocked` állapotba kerül, indokkal.
- ✅ Konfliktusos teszt-szcenárióban a fejlesztő agent feloldja a konfliktust, a reviewer jóváhagyja, és a merge lefut. Ha a feloldás nem sikerül, a run `paused`.
- ✅ A "Visszavonás" gomb revert commitot hoz létre, és a feladat visszakerül `backlog`-ba.

---

## 13. Meghozott döntések
1. **UI:** Nuxt 3 + Tailwind CSS, saját komponensekkel → `docs/decisions/0001-ui-tailwind.md`
2. **Futtatás:** előfizetéses mód az alapértelmezett; a runner a hoston fut, a többi szolgáltatás Dockerben → `docs/decisions/0002-runner-on-host.md`
3. **Automatikus integráció:** a merge-et a beépített integrátor végzi a kapuk után, alapértelmezés szerint lokálisan (`auto_merge`); az ember utólag ellenőriz és visszavonhat, lásd 7.7 → `docs/decisions/0004-auto-integration.md` (felváltja a 0003-at)
4. **[ADR 0011] Modell-szolgáltatók:** harmadik hitelesítési mód, a `deepinfra`, spike-kapuval.
   - Ugyanazzal az SDK-motorral fut, a DeepInfra Anthropic-kompatibilis végpontján; a modellt a projekt `model_map`-je oldja fel.
   - A runner minden gyerekfolyamata allowlist-env-et kap; rögzített base URL; `settingSources: []` minden módban.
   - A host-fájlok DeepInfrához kerülésének kockázatát az ember figyelmeztetéssel, technikai korlátozás nélkül fogadta el.

   → `docs/decisions/0011-model-providers-deepinfra.md`
5. **[ADR 0012] Az agent `.md` formátum:** bejegyzésenkénti nyers megőrzés a bájtazonos exporthoz, teljes YAML-ellenőrzéssel, YAML 1.1/1.2-biztos idézéssel → `docs/decisions/0012-agent-md-format-and-round-trip.md`
6. **[ADR 0013] Agent-verziózás és import/export:** optimista zár, a visszaállítás új verzió, próbafuttatásos import → `docs/decisions/0013-agent-versioning-and-import-export.md`
7. **[ADR 0014] API-hibakódok és -hibakezelés (az ADR 0009 bővítése)** → `docs/decisions/0014-error-codes-m1.md`
8. **[ADR 0015] Üzemeltetési keményítés:** nem-superuser DB-szerepkör, compose-hálózatok, digestek, `/health` összefoglaló, `MASTER_KEY` szabályai → `docs/decisions/0015-m1-operations-hardening.md`
9. **[ADR 0016] Vue DOM-komponenstesztek a `bun test` alatt**, a web `utils`-szabálya és az XSS elleni szabályok → `docs/decisions/0016-web-dom-component-tests.md`

Új nyitott kérdés esetén a Tervező agent ADR-t ír, vagy jelzi az embernek.

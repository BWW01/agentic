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
6. Hitelesítési módok: **előfizetés** (bejelentkezett `claude` CLI) vagy **API kulcs** – projektenként.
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
- Saját LLM-hívó réteg (minden a Claude Agent SDK-n megy).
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
| Konténer | Docker Compose | `db`, `api`, `web`, `caddy` konténerben; a **runner a hoston fut** (ADR 0002) |
| Reverse proxy | Caddy | |
| Tesztek | `bun test` (unit/integration), Playwright (E2E, MVP+) | |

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
| model | text, nullable | `inherit` / `sonnet` / `opus` / `haiku` vagy teljes modell-ID |
| max_turns | int, default 30 | biztonsági limit lépésenként |
| tags | text[] | pl. `dev`, `marketing`, `review` |
| version | int | minden mentés új verziót ad |
| created_at, updated_at | timestamptz | |

**AgentVersion** – az Agent mezőinek pillanatképe (`agent_id`, `version`, `snapshot jsonb`). Egy futás mindig egy konkrét verzióra hivatkozik, hogy reprodukálható legyen.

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
| auth_mode | enum `subscription` \| `api_key`, **default: `subscription`** | lásd 7.5 |
| credential_id | uuid, nullable | API kulcs módban kötelező |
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
| total_cost_usd | numeric, nullable (csak API módban értelmes) |
| input_tokens, output_tokens | bigint |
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
- **Előnézet:** a generált `.md` fájl élőben (frontmatter + törzs).
- **Export:** egy agent vagy az összes letöltése `.md` fájlként (zip); "Exportálás projektbe" gomb, ami a kiválasztott projekt munkaterületén a `.claude/agents/<slug>.md` fájlba ír.
- **Import:** `.md` fájl(ok) feltöltése, vagy beolvasás egy projekt `.claude/agents/` mappájából. Ütközésnél választás: felülírás új verzióként / kihagyás.
- Verziótörténet: korábbi verziók listája, diff nézet, visszaállítás.
- Törlés csak akkor engedélyezett, ha egyik aktív workflow sem használja (különben hibaüzenet a hivatkozó projektekkel).

### 5.2 Projektek (`/projects`, `/projects/:id`)
- Lista: név, munkaterület típusa, hitelesítési mód, nyitott feladatok száma, utolsó futás.
- Létrehozás/szerkesztés: minden Project mező. Mentéskor validáció: az útvonal létezik és írható; gitnél érvényes repo; API módban kötelező a credential.
- `CLAUDE.md` szerkesztő; "Beolvasás a munkaterületről" és "Kiírás a munkaterületre" gombok.
- Done-definition: parancslista szerkesztése; "Próbafuttatás" gomb (lefuttatja a parancsokat és megmutatja a kimenetet).

### 5.3 Csapat és munkafolyamat (`/projects/:id/workflow`)
- Lépések függőleges listája; sorrend drag & droppal vagy fel/le gombokkal.
- Lépésenként: agent kiválasztása a könyvtárból, név, kiegészítő instrukció, kapcsolók (`requires_approval`, `is_review`, `run_done_checks`), review lépésnél a visszaküldés célja és a `max_loops`.
- "Sablonból" gomb: a 11. fejezet sablonjai közül választva létrehozza a lépéseket (és a hiányzó agenteket).
- Validáció: legalább 1 lépés; review lépésnél kötelező a visszaküldési cél, és az csak egy korábbi lépés lehet.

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
- Credentialök kezelése (név, kulcs; mentés után csak az utolsó 4 karakter látszik).
- Előfizetéses mód állapota: a runner gépén be van-e jelentkezve a `claude` CLI (egészség-ellenőrzés endpoint).
- Globális limitek: alapértelmezett `max_turns`, max párhuzamos futás (MVP: 1).

### 5.7 Hitelesítés
- Egyfelhasználós: admin jelszó (`ADMIN_PASSWORD_HASH` env, argon2) + HTTP-only session cookie.
- Alapértelmezésként csak localhost/VPN mögül érhető el; a Caddy konfig ezt dokumentálja.

---

## 6. API (REST + WebSocket)

Minden válasz JSON; minden bemenetet Zod validál; hibaformátum: `{ error: { code, message, details? } }`.

```
POST   /auth/login | POST /auth/logout | GET /auth/me

GET    /agents                 ?tag=&q=
POST   /agents
GET    /agents/:id
PUT    /agents/:id             # új verziót hoz létre
DELETE /agents/:id
GET    /agents/:id/versions
POST   /agents/:id/versions/:v/restore
GET    /agents/:id/export      # text/markdown
POST   /agents/export          # zip, body: { ids?: [] }
POST   /agents/import          # multipart .md fájlok
POST   /projects/:id/agents/export   # kiírás a munkaterületre
POST   /projects/:id/agents/import   # beolvasás a munkaterületről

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

GET    /credentials | POST /credentials | DELETE /credentials/:id
GET    /health                 # db, runner heartbeat, claude CLI login állapot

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
- Futás előtt kiírja: `CLAUDE.md` (a projektből), `.claude/agents/*.md` (a workflow összes agentje az aktuális verzióval), `.agent-studio/task.md` (a feladat specje).
- Merge-et és pusht **kizárólag az integrációs lépés** (7.7) végez, a projekt `merge_policy`-ja szerint. A pipeline többi agentje nem merge-elhet és nem pusholhat. Force push semmilyen esetben nincs.

### 7.3 Egy stage végrehajtása
- Az Agent SDK `query()` hívása (a pontos szignatúrát a hivatalos dokumentációból ellenőrizni kell), a következő beállításokkal:
  - `cwd`: a worktree / munkaterület,
  - system prompt: az agent `system_prompt`-ja + a 7.4-es **stage-keret**,
  - engedélyezett eszközök: az agent `tools` listája (whitelist),
  - modell: az agent `model` mezője (ha `inherit`, akkor nem adjuk meg),
  - `maxTurns`: az agent `max_turns` értéke,
  - permission mód: nem interaktív, a whitelisten kívüli eszközt elutasítja.
- Az SDK minden üzenetét RunEventté alakítja, redaktálja (8.1), menti, és publikálja a WebSocket-feliratkozóknak (Postgres `LISTEN/NOTIFY` az api felé).
- Az SDK result üzenetéből menti a usage-et és a költséget (ha elérhető), valamint a session ID-t.
- Ha `run_done_checks` aktív: lefuttatja a `done_definition` parancsokat a munkaterületen (timeout parancsonként 10 perc), és az eredményt `check_result` eventként menti. Hiba esetén a stage egyszer automatikusan újrafut a check kimenetével kiegészítve; második hiba után a run `failed` (vagy `paused`, ha a stage-en be van kapcsolva a kapu).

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
- **subscription (alapértelmezett):** a runner process környezetéből **eltávolítjuk** az `ANTHROPIC_API_KEY`-t, így az SDK a runner gépén bejelentkezett `claude` CLI hitelesítését használja. Ezért a runner a hoston fut, a felhasználó saját fiókjával (ADR 0002). Csak a felhasználó saját munkájára használható; a UI ezt a projekt-szerkesztőben egy figyelmeztető szöveggel jelzi.
  - Ha a bejelentkezés hiányzik vagy lejárt, a `/health` és a futás nézet egyértelmű hibát mutat ("Futtasd a `claude` parancsot a runner gépén, és jelentkezz be"), a run pedig `paused` állapotba kerül, nem `failed`-be.
  - Előfizetési limit elérésekor (rate limit / usage limit hiba az SDK-tól) a run `paused` állapotba kerül "Elérted az előfizetési limitet" üzenettel, és ember indítja újra. Automatikus újrapróbálkozás nincs.
- **api_key:** a credential visszafejtve, kizárólag az adott SDK hívás környezetében kerül átadásra `ANTHROPIC_API_KEY`-ként; soha nem kerül logba, eventbe vagy fájlba.
- A `/health` endpoint jelzi, hogy előfizetéses módban elérhető-e a bejelentkezés.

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

A beépített integrátor agent promptja: `packages/shared/builtin-agents/integrator.md` (a UI-ban nem szerkeszthető, MVP).

---

## 8. Nem-funkcionális követelmények

### 8.1 Biztonság
- API kulcsok titkosítva tárolva (AES-256-GCM); a `MASTER_KEY` csak env változóban él.
- Redakció a RunEventekben: API kulcs minták (`sk-ant-…`), `.env` tartalom, tokenek, jelszó-mezők → `[REDACTED]`.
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
- Az AgentStudio-specifikus mezők (`max_turns`, `tags`) a frontmatterben `x-agent-studio-` előtaggal szerepelnek, hogy a Claude Code figyelmen kívül hagyja őket.
- Követelmény: `parse(serialize(agent)) == agent` minden mezőre (unit teszt).

---

## 10. Konfiguráció (env)

```
DATABASE_URL=postgres://...
MASTER_KEY=<32 byte base64>
ADMIN_PASSWORD_HASH=<argon2>
SESSION_SECRET=<random>
COOKIE_SECURE=false                  # true, ha HTTPS mögött fut (Secure cookie flag)
RUNNER_MAX_CONCURRENT=1
RUN_TIMEOUT_MINUTES=120
WORKSPACE_ROOTS=/home/user/projects   # csak ezeken belüli útvonal adható meg projektnek
```
- `WORKSPACE_ROOTS`-on kívüli `workspace_path` mentését a backend elutasítja.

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
- ✅ Egy importált `.md` agent módosítás nélküli exportja bájtra azonos (a frontmatter-sorrend normalizálása után).

**M2 – Projektek, workflow, sablonok**
- Projekt CRUD, validációk, `CLAUDE.md` pull/push, workflow szerkesztő, a 11. fejezet sablonjai seedként.
- ✅ Sablonból létrehozott projekt workflow-ja helyes sorrendben, a megfelelő kapcsolókkal jön létre.

**M3 – Runner: egy lépés**
- Job queue, worktree előkészítés, `AgentEngine` interfész + Claude Agent SDK implementáció, event stream WS-en, mindkét hitelesítési mód.
- ✅ Egy egylépéses workflow egy teszt-repón lefut, az eventek élőben látszanak, a commit létrejön a feladat branchén.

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

Új nyitott kérdés esetén a Tervező agent ADR-t ír, vagy jelzi az embernek.

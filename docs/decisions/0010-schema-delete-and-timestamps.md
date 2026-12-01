# 0010 – ON DELETE viselkedés és `created_at` mezők az első migrációban

**Státusz:** elfogadva (2026-12-01, orchestrator, az ember delegálásával; rögzítette: M0-T3 developer)

## Kontextus
A T2-ben elkészült séma minden idegen kulcsa `NO ACTION` volt (`docs/handoff/M0-T2-developer.md`, nyitott kérdések 1., 2. és 4.). A SPEC 6. fejezete tartalmaz `DELETE /projects/:id`, `/agents/:id` és `/credentials/:id` végpontot, de nem mondja meg, mi legyen a hivatkozó sorokkal. Emellett a `runs`, a `jobs` és az `agent_versions` táblának nincs létrehozási időbélyege, pedig a run lista rendezéséhez (SPEC 5.4/5.5), a sor diagnosztikájához és a verziók időrendjéhez kellene. A migrációs fájlok védettek, ezért ezeket érdemes még az első migráció előtt eldönteni: később minden változás új, emberi jóváhagyású migrációt igényel.

## Döntés
### 1. ON DELETE

| Idegen kulcs | Viselkedés | Indok |
|---|---|---|
| `workflows.project_id` → `projects` | CASCADE | projekt törlése a teljes láncot viszi |
| `workflow_stages.workflow_id` → `workflows` | CASCADE | lánc |
| `tasks.project_id` → `projects` | CASCADE | lánc |
| `runs.task_id` → `tasks` | CASCADE | lánc |
| `stage_executions.run_id` → `runs` | CASCADE | lánc |
| `stage_executions.stage_id` → `workflow_stages` | CASCADE | lánc (lásd lent) |
| `run_events.run_id` → `runs` | CASCADE | lánc |
| `run_events.stage_execution_id` → `stage_executions` | CASCADE | lánc |
| `approvals.run_id` → `runs` | CASCADE | lánc |
| `approvals.stage_execution_id` → `stage_executions` | CASCADE | lánc |
| `workflow_stages.agent_id` → `agents` | RESTRICT | használt agent nem törölhető |
| `stage_executions.agent_version_id` → `agent_versions` | RESTRICT | a futási előzmény agentje (és verziója) megmarad |
| `agent_versions.agent_id` → `agents` | CASCADE | gyakorlatilag csak használatlan agentnél fut le |
| `projects.credential_id` → `credentials` | SET NULL | a projekt megmarad, a credential újra megadandó |
| `runs.current_stage_id` → `workflow_stages` | SET NULL | a run megmarad, nincs aktuális stage |
| `workflow_stages.on_reject_goto_stage_id` → `workflow_stages` | SET NULL | **saját döntés**, lásd lent |

**A nem megadott kulcsok indoklása:**
- `stage_executions.stage_id`: CASCADE, mert a projekt → workflow → stage lánc része. RESTRICT vagy NO ACTION mellett a projekt törlése a triggerek sorrendjétől függően elbukhatna, mert a stage törlése előbb futhat, mint a run → stage_execution kaszkád. A következmény: egyetlen stage törlése a hozzá tartozó végrehajtásokat (és azok eseményeit, jóváhagyásait) is törli. Ezért az API-nak (M1) tiltania kell az olyan stage törlését, amelynek már van végrehajtása; a workflow-szerkesztésnek ilyenkor új stage-et kell létrehoznia, nem a régit törölni.
- `stage_executions.agent_version_id`: RESTRICT. Ez kell ahhoz, hogy az "agent, amelyre a `stage_executions` hivatkozik" szabály valóban érvényesüljön. Az agent törlése az `agent_versions` kaszkádján keresztül futna, és ezt a RESTRICT megállítja. A projekt törlése nem érinti az `agent_versions` táblát, így ezt nem akadályozza.
- `run_events.stage_execution_id` és `approvals.stage_execution_id`: CASCADE (lánc). A run törlésekor úgyis törlődnének.
- `workflow_stages.on_reject_goto_stage_id`: SET NULL. A visszaugrási cél törlése se tiltsa le, se ne vigye magával a hivatkozó stage-et. A workflow törlésekor minden stage törlődik, ezért a SET NULL ott nem okoz gondot. A `null` cél kezelése (pl. a review-stage elutasításkor az előző stage-re lép vissza, vagy a mentéskor hibát ad) M1-es API-szabály.
- `jobs`: a táblának nincs idegen kulcsa (a `payload` JSON), ezért a projekt törlése a `jobs` sorait nem éri el. A futó vagy várakozó jobokat a törlő API-nak kell kezelnie (M1/M2), a runnernek pedig a hiányzó run-t no-opként kell kezelnie. Idegen kulcs felvétele a `jobs`-ra a SPEC 4.1 módosítása lenne, ezért nem része ennek a döntésnek.
- Soft delete nincs.

### 2. Időbélyegek
`created_at timestamptz not null default now()` került a `runs`, a `jobs` és az `agent_versions` táblába (a meglévő `createdAt()` oszlopsegéddel, mint a többi táblán).

## Következmények
- A `DELETE /projects/:id` egyetlen utasítással törli a projekt workflow-it, stage-eit, feladatait, run-jait, végrehajtásait, eseményeit és jóváhagyásait. Az agentek és a credentialök megmaradnak. A törlés visszafordíthatatlan; a megerősítést a UI-nak kell kérnie.
- `DELETE /agents/:id` használt agentnél `foreign_key_violation` (23503) hibát kap a DB-től. Az API-nak (M1) ezt `409 CONFLICT`-ra kell leképeznie, vagy előre ellenőriznie.
- `DELETE /credentials/:id` után az `api_key` módú projekt credential nélkül marad. Az API-nak és a runnernek ezt "hiányzó credential" állapotként kell kezelnie.
- Az integrációs tesztek (`packages/db/test/integration.test.ts`) valódi PG16-on rögzítik a kaszkádot, a RESTRICT-et és a SET NULL-t.
- A SPEC 4.1 a `created_at` mezőkkel bővül. A SPEC szövegét nem írtam át; ez az ADR a forrása.

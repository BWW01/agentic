Átnézett commit: 7d6adfa193a4942ffa92cb0a4bfd3075884fd1f3

# agent-effort – reviewer

## Összefoglaló
A `feat/agent-effort` csak szabályfájlokat érint: hat `.claude/agents/*.md` frontmatterét (`model`/`effort`) és a `docs/plan/M0.md` 13–14. döntését. Az értékek pontosan megegyeznek a 13. döntéssel. Az `effort` kulcsot a hivatalos dokumentáció támogatja. A 14. döntés nem ütközik a védettfájl-szabállyal. Blokkoló probléma nincs.

## Mit csináltam
- Átnéztem a `git diff main...feat/agent-effort` kimenetét (1 commit, 7 fájl, csak hozzáadott sorok, a developernél `inherit` -> `opus`). A `name`, a `description` és a `tools` mind a hat fájlban változatlan.
- Ellenőriztem az értékeket: architect opus/high, developer opus/medium, tester sonnet/medium, reviewer opus/high, security-reviewer opus/high, integrator sonnet/medium. Mindegyik egyezik a 13. döntéssel.
- Ellenőriztem az `effort` kulcsot a hivatalos Claude Code subagent dokumentációban (docs.claude.com/en/docs/claude-code/sub-agents, „Supported frontmatter fields”). Az `effort` opcionális mező, értékei `low`, `medium`, `high`, `xhigh` és `max`; a session effortot felülírja, a `CLAUDE_CODE_EFFORT_LEVEL` env változót nem. Hívásonkénti `effort` paraméter is létezik, ez felülírja a frontmattert. Ez alátámasztja, hogy a 13. pontban leírt orchestrator-felülírás működik.
- YAML-ellenőrzés (`yaml.safe_load`): a developer, az integrator, a reviewer és a security-reviewer frontmattere szabályos YAML. Az architect és a tester frontmatterét a szigorú YAML-parser elutasítja, mert a `description` idézőjel nélkül tartalmaz `: ` karaktersort. Ez már a `main`-en is így volt, ez a branch nem érinti, és a Claude Code eddig gond nélkül betöltötte ezeket az agenteket. Lásd a kockázatoknál.
- A 14. döntést összevetettem a CLAUDE.md-vel. Nincs ellentmondás: a védett fájlt érintő merge továbbra is emberi OK-hoz kötött, és ez egyezik a CLAUDE.md „Védett fájlok” szabályával. A push- és merge-jogokat a döntés nem módosítja.
- A magyar szöveg érthető, egyértelmű.
- Tesztet, lintet és typechecket nem futtattam: a diffben nincs kód.

## Nyitott kérdések / kockázatok
- Nem blokkoló: a CLAUDE.md 27. sora szerint nem egyértelmű kérdésben „kérdezd meg az embert”. A 14. döntés után ennek a gyakorlati címzettje az orchestrator. Érdemes egy későbbi szabályfrissítésben a CLAUDE.md-ben is jelezni (pl. „… vagy kérdezd meg az orchestratort/embert, lásd M0.md 14.”), különben az agentek a CLAUDE.md alapján az embert keresik.
- Nem blokkoló: a 14. pont szerint a döntést „ADR-ben vagy itt” kell rögzíteni. Spec-eltérésnél a CLAUDE.md továbbra is ADR-t ír elő. Javaslat: „spec-eltérésnél ADR-ben, egyéb esetben ADR-ben vagy itt”.
- Nem blokkoló, már a `main`-en is meglévő hiba: az architect és a tester `description` mezője szigorú YAML-ként érvénytelen (idézőjel nélküli `: `). Ha a Claude Code parsere egyszer szigorúbb lesz, a két agent nem töltődik be, vagy a többi mezője elvész. Egy külön kis feladatban érdemes idézőjelbe tenni a leírásokat.
- Az `xhigh`/`max` szintek modellfüggők. A használt `medium` és `high` mindkét modellnél elérhető, ezért itt nincs kockázat.

## Következő lépésnek
- Integrator: merge-elhető. Védett fájlt nem érint (`.claude/agents/**` és `docs/plan/**` nem szerepel a védett listában), security-review nem szükséges.
- Orchestrator: a fenti két szövegpontosítást (CLAUDE.md 27. sor, ADR-kötelezettség) és a description-idézést külön kis szabályfeladatban érdemes elvégezni.

VERDICT: APPROVE

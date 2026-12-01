# agent-effort – integrator

Státusz: MERGED

## Összefoglaló
A feat/agent-effort (szabály-only: agent model/effort frontmatter, M0.md 13–14. döntés) integrálva a main-be.

## Mit csináltam
- Előfeltételek: reviewer APPROVE (7d6adfa), nincs védett fájl, diff 7 sor, WT/MAIN tiszta, origin/main nem járt előre.
- Rebase main-re: már naprakész. bun test / lint / typecheck zöld.
- Merge-kapu: nincs új kód a jóváhagyás óta (range-diff `=`): OK; tesztgyengítés nincs: OK; titok nincs: OK; nem odavaló fájl nincs: OK; scope (szabályfeladat, .claude/agents + docs): OK.

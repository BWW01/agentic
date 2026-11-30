# 0002 – Előfizetéses mód az alapértelmezett, a runner a hoston fut

**Státusz:** elfogadva (2026-11-30)

## Kontextus
Az elsődleges használati mód a tulajdonos Claude-előfizetése (saját fejlesztési munka). Az Agent SDK ilyenkor a gépen bejelentkezett `claude` CLI hitelesítését használja. Konténerben ehhez fel kellene csatolni a hitelesítési mappát, ami törékenyebb, és biztonsági szempontból is kényesebb.

## Döntés
- A `projects.auth_mode` alapértéke `subscription`.
- A runner natív Bun processként fut a hoston (`bun run runner`), a felhasználó fiókjával. A `db`, az `api`, a `web` és a `caddy` Docker Compose-ban fut.
- Az `api_key` mód továbbra is támogatott (ügyfélprojektek, éles agentek).

## Következmények
- A runner közvetlenül hozzáfér a hoston lévő repókhoz, ezért a `WORKSPACE_ROOTS` korlátozás és a path-ellenőrzés kritikus (security-reviewer fókusz).
- A runnernek el kell érnie a Postgrest a hostról (a compose a `5432`-es portot a `127.0.0.1`-re publikálja).
- Hiányzó vagy lejárt bejelentkezés és elért előfizetési limit esetén a run `paused` állapotba kerül, nem `failed`-be.
- Később (MVP+) opcionálisan konténeres runner is készülhet API kulcsos módhoz.

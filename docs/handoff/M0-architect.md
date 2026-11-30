# M0 – architect handoff

## Összefoglaló
Az M0 (Váz) mérföldkövet 9 feladatra bontottam: `docs/plan/M0.md`. A nyitott technikai kérdéseket négy ADR-ben döntöttem el (0005–0008). Az emberi döntést igénylő kérdések a terv végén vannak.

## Mit csináltam
- Átnéztem a SPEC.md M0-hoz tartozó részeit, a CLAUDE.md-t, a PROGRESS.md-t és a meglévő ADR-eket. Kód még nincs a repóban.
- A hivatalos dokumentációból ellenőriztem:
  - `claude auth status`: JSON kimenet, exit 0/1, `authMethod`, `loginExpiresAt` (https://code.claude.com/docs/en/cli-reference);
  - Agent SDK `Query.accountInfo()` és az `env` opció (https://code.claude.com/docs/en/agent-sdk/typescript);
  - `Bun.password` argon2 (https://bun.com/docs/runtime/hashing);
  - `describe.skipIf` (https://bun.com/docs/test/writing-tests);
  - Drizzle `bun-sql` (https://orm.drizzle.team/docs/connect-bun-sql).
- ADR-ek:
  - 0005: a health-adatok a runner heartbeatjéből jönnek, a CLI-állapotot a runner írja a DB-be;
  - 0006: a DB-s tesztek `TEST_DATABASE_URL` nélkül kimaradnak, `_test` védelemmel;
  - 0007: DB-alapú session, cookie-attribútumok, same-origin `/api` útvonal;
  - 0008: postgres.js driver, teljes domain séma az első migrációban, a migráció az api indulásakor fut.
- A védett fájlok két feladatba kerültek: T3 (migráció, compose db, `.env.example`) és T9 (compose stack, `Caddyfile`).

## Nyitott kérdések / kockázatok
- A `bun.lock` diffje beleszámít az integrator 1500 soros limitjébe. A T7-nél ez szinte biztos `BLOCKED`. Emberi döntés kell (integrator.md módosítása vagy egyedi jóváhagyás).
- Docker nélkül a T3 DB-s ellenőrzése és a T9 end-to-end tesztje nem zárható le.
- Login rate limit, `COOKIE_SECURE` env, `projects.slug` és a globális beállítások tárolása: lásd `docs/plan/M0.md` "Nyitott kérdések az embernek".
- Node.js nélkül a Node-shebangű CLI-ket `bunx --bun`-nal kell futtatni. A Nuxt/vue-tsc Bun alatti működése a T7 kockázata.
- A `PROGRESS.md`-t nem frissítettem, mert a szerepem csak a `docs/` alá írhat. Az orchestrator vagy a T1 fejlesztője frissítse (következő feladat: T1).

## Következő lépésnek
- Az ember döntsön a nyitott kérdésekről, különösen a lockfile-ról és a `projects.slug`-ról, mert ez a T2-t érinti.
- Utána: developer → T1 `feat/monorepo-scaffold`.

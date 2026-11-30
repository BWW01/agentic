# M0 T1 – Monorepo váz – reviewer handoff

Branch: `feat/monorepo-scaffold` (5 commit, `git diff main...HEAD`: 29 fájl; a `bun.lock` nélkül 1425 sor, a limit alatt)

## Összefoglaló
A T1 minden elfogadási feltétele teljesül: a Bun workspace, a TS strict + `noUncheckedIndexedAccess`, az ESLint (`no-explicit-any: error`) és a lint részeként futó Prettier `--check` rendben van, és a `packages/shared` hibasémája és loggere megfelel a SPEC 6.-nak és a 8.4-nek. A `bun test` (102 pass), a `bun run lint` és a `bun run typecheck` zöld egy olyan gépen, ahol nincs `node`. Blokkoló problémát nem találtam, csak néhány kisebb, nem blokkoló javaslatom van.

## Mit csináltam
- Átnéztem a diffet a `docs/plan/M0.md` (T1, Közös technikai keretek, Emberi döntések), a SPEC.md, a CLAUDE.md és a developer/tester handoff alapján.
- Lefuttattam: `bun test`: 102 pass, 0 fail. `bun run lint`: exit 0. `bun run typecheck`: exit 0. A `which node` üres, vagyis minden Node nélkül fut.
- Megnéztem a diff-limitet: `git diff --shortstat main...HEAD -- . ':!bun.lock'` = 1425 beszúrás.
- A workspace-ből való importot külön is kipróbáltam, a repón kívül: a `git archive HEAD` kimenetét kicsomagoltam a scratchpadbe, és felvettem egy `packages/probe` csomagot `"@agent-studio/shared": "workspace:*"` függőséggel. Ott a `bun test` és a `bun run typecheck` is zöld lett, a próbát utána töröltem. A repóban nem módosítottam semmit.
- Megnéztem a pino 10.4 forrását: a `hooks.streamWrite` létezik, és a teljes szerializált sorra fut le (`lib/proto.js:243`).
- Az első commit (terv, ADR-ek, emberi döntések) konzisztens. A `.claude/agents/integrator.md:18` lockfile-kizárása az 1. emberi döntésnek felel meg. A `SPEC.md` `slug` sora (4.1) a 4. döntésnek, a `COOKIE_SECURE` sor (10.) a 3. döntésnek felel meg. A `PROGRESS.md` frissítve van.

### Az elfogadási feltételek ellenőrzése
- [x] Install/test/lint/typecheck Node nélkül: a `package.json:11-13` mindenhol `bunx --bun`-t használ.
- [x] `tsconfig.base.json:14-15` `strict` + `noUncheckedIndexedAccess`; `eslint.config.js:19` `no-explicit-any: error`; `package.json:11` a lint része a `prettier --check`.
- [x] `.gitignore`: minden kötelező bejegyzés megvan (`node_modules`, `.env`, `.env.*`, `!.env.example`, `.nuxt`, `.output`, `dist`, `coverage`).
- [x] `packages/shared/src/errors.ts:12-30`: `errorResponseSchema` és `apiError`. `packages/shared/src/logger.ts:110-125`: `createLogger` a teljes redakciós listával (`:7-15`). A tesztek lefedik a redakciót és a séma elfogadási/elutasítási eseteit is.
- [x] Az `@agent-studio/shared` importálható: a csomagon belül self-reference-szel (`test/package-import.test.ts`), és a fenti próba szerint egy másik workspace-ből is.
- [x] A developer handoff indoklással felsorolja az új függőségeket. A `@types/bun` a tervben nem szerepelt, de a tesztek typecheckjéhez szükséges, ezért indokolt. A `@eslint/js` szintén indokolt. A `typescript ~6.0.3` rögzítése a `typescript-eslint` peer-tartománya miatt helyes.
- [x] A „Nem cél” pontokat a branch betartja: nincs `apps/*`, és nincs még nem működő `dev`/`runner`/`db:*` script.
- [x] A kódban nincs `any`, az egyetlen cast (`logger.ts:82`) egy halmaz-ellenőrzés után történik.

### Nem blokkoló javaslatok
1. `packages/shared/test/package-import.test.ts:2-4`: a teszt a csomag saját nevét importálja a csomagon belülről, ez a Bun és a TS self-reference feloldása az `exports` alapján. Egy másik workspace-ből való feloldást így nem igazol (a `node_modules/@agent-studio` jelenleg nem is létezik). A terv szerint ez most elég, és a próbám szerint a valódi eset is működik. Javaslom, hogy a komment ezt pontosan írja le, és hogy a T2 (`packages/db`) vegyen fel egy saját import-tesztet.
2. `packages/shared/src/logger.ts:53-55`: ha a bemenetben `__proto__` kulcs van, az `out[key] = ...` értékadás a prototípust állítja be, ezért a mező csendben eltűnik a kimenetből. Ezt ellenőriztem: `redactLogLine('{"__proto__":{"x":1},"a":1}')` → `{"a":1}`. Nem szivárog és nem szennyez, de adat vész el. Az `Object.create(null)` vagy az `Object.defineProperty` ezt kiküszöböli. Kis jelentőségű.
3. `packages/shared/src/logger.ts:85-88`: a fail-closed hibasorban nincs `time` és `name`, és a `level` szöveges, de nem pino-kompatibilis numerikus érték. Logaggregátorban így nehezebb kereshető. Javaslom legalább a `name` és a `time` hozzáadását.
4. `packages/shared/src/logger.ts:6-15`: a camelCase kulcsok (`apiKey`, `tokenHash`, `sessionSecret`) nincsenek redaktálva. Ez megfelel a tervnek, és karakterizációs teszt rögzíti (`logger-edge.test.ts:210-218`). A T5/T6-ban viszont valószínűleg előkerülnek ilyen nevek (pl. `tokenHash` a sessionöknél). Javaslom, hogy a security-reviewer döntsön a lista bővítéséről (pl. `token`, `*Key`, `*Secret`, `*Hash`) még a T5 előtt.
5. `tsconfig.base.json:21`: a `types: ["bun"]` a bázisban van. A T7-ben a Nuxt saját tsconfigot generál, ott ezt felül kell írni. Ez csak egy emlékeztető a T7-hez.
6. `eslint.config.js:17`: nincs típusalapú lint (`recommendedTypeChecked`), így például a `no-floating-promises` sem fut. A runnernél és az api-nál (T4/T6) hasznos lenne, ezért érdemes a T4 előtt mérlegelni. Ízlés kérdése, nem blokkol.

### Ami jó
- Egyetlen, fail-closed redakciós pont a kész soron. Lefedi a child bindingokat és az Error mezőit, a választás okát a handoff leírja.
- A tesztek alaposak: körkörös hivatkozás, null prototípusú objektum, kis- és nagybetűk, hibás JSON sor. A fixture-ekben csak szintetikus értékek vannak.
- A `errorResponseSchema` strict, így a `stack` mező eleve kiszűrődik (ez a T4-nél hasznos lesz). Az `apiError` nem írja ki a `"details": undefined` mezőt.
- A scriptek minimálisak és bővíthetők (`--workspaces --if-present typecheck`).

## Nyitott kérdések / kockázatok
- A redakciós kulcslista szűk (lásd a 4. javaslatot). Ez a T5/T6 előtt eldöntendő.
- A Bun izolált telepítése (`node_modules/.bun`) a T7-ben (Nuxt) okozhat feloldási gondot. A developer handoff is jelzi.

## Következő lépésnek
- Integrator: merge-elhető. Security-review a terv szerint nem kötelező; ha párhuzamosan fut egy, annak a verdiktjét is figyelembe kell venni. Védett fájlt a branch nem érint.
- T2 `feat/db-schema`: vegyen fel egy workspace-ből importáló tesztet a `@agent-studio/shared`-re (1. javaslat).

VERDICT: APPROVE

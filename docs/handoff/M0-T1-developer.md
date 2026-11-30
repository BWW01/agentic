# M0 T1 – Monorepo váz – developer handoff

Branch: `feat/monorepo-scaffold`

## Összefoglaló
Elkészült a Bun workspace: TS strict, ESLint (flat config, typescript-eslint) és Prettier, valamint a `test`/`lint`/`typecheck` scriptek. A `packages/shared` csomagban van a SPEC 6. szerinti hibaformátum (Zod séma + `apiError`) és a pino alapú `createLogger` redakcióval. A `bun test`, a `bun run lint` és a `bun run typecheck` zöld, Node.js nélkül (`bunx --bun`).

## Mit csináltam
- Első commit: az orchestrator által jóváhagyott, addig nem commitolt dokumentumok (M0 terv, ADR 0005–0008, architect handoff, SPEC/PROGRESS/integrator.md változások) külön, változtatás nélkül.
- Gyökér:
  - `package.json`: workspaces `apps/*`, `packages/*`. Scriptek:
    - `test`: `bun test`;
    - `lint`: `bunx --bun eslint . && bunx --bun prettier --check .`;
    - `format`: `bunx --bun prettier --write .`;
    - `typecheck`: `bunx --bun tsc -p tsconfig.json && bun run --workspaces --if-present typecheck`. Minden workspace saját `typecheck` scriptet ad (a T7-ben a web `nuxi typecheck`-kel csatlakozhat ugyanígy).
  - `tsconfig.base.json`: `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `moduleResolution: bundler`, `verbatimModuleSyntax`, `noEmit`, `types: ["bun"]`.
  - `tsconfig.json`: a gyökérszintű fájlokat ellenőrzi (most az `eslint.config.js`-t `checkJs`-szel). Ide vehető fel később a `scripts/` (T5 `hash-password`).
  - `eslint.config.js`: `@eslint/js` recommended + `typescript-eslint` recommended, `no-explicit-any: error`, `consistent-type-imports`, `no-unused-vars` (a `_` prefix kivétel). Ignorálva: `node_modules`, `dist`, `coverage`, `.nuxt`, `.output`, `migrations`.
  - `.prettierrc`, `.prettierignore`, `.gitignore` (a terv összes kötelező bejegyzésével), `.editorconfig`. `bunfig.toml` nem kellett.
- `packages/shared` (`@agent-studio/shared`, az `exports` közvetlenül a `src/index.ts`-re mutat, build nincs):
  - `src/errors.ts`:
    - `errorResponseSchema`: strict objektum, a `code` UPPER_SNAKE_CASE, a `message` nem üres, a `details` opcionális `unknown`;
    - `errorCodeSchema`;
    - `apiError(code, message, details?)`: a `details` kulcsot kihagyja, ha nincs megadva.
  - `src/logger.ts`:
    - `createLogger(name, { level?, destination? })`: pino JSON, ISO idő, szöveges `level`, a szint alapértéke `LOG_LEVEL` vagy `info`;
    - `isSensitiveKey`, `redactSecrets`, `redactLogLine`, `REDACTED`.
  - Tesztek (48 db):
    - `test/errors.test.ts`: elfogadott és elutasított alakok;
    - `test/logger.test.ts`: redakció beágyazott objektumban, tömbben, child bindingban, Error saját mezőiben, körkörös hivatkozásnál; a `LOG_LEVEL` kezelése;
    - `test/package-import.test.ts`: import a `@agent-studio/shared` csomagnévvel, futásidőben és a typecheckben is.

### Új függőségek és indoklásuk
| Csomag | Hol | Indok |
|---|---|---|
| `typescript` `~6.0.3` | gyökér dev | Típusellenőrzés (`tsc`). Szándékosan nem a 7.x (natív port): a `typescript-eslint` 8.74 peer-függősége `>=4.8.4 <6.1.0`. |
| `eslint` `^10.16.0` | gyökér dev | Lint (SPEC 8.5). |
| `@eslint/js` `^10.0.1` | gyökér dev | Az ESLint `recommended` szabálykészlete. A typescript-eslint hivatalos telepítési leírása is ezt kéri. |
| `typescript-eslint` `^8.74.0` | gyökér dev | TS parser és szabályok, `no-explicit-any`. |
| `prettier` `^3.10.1` | gyökér dev | Formázás, a `--check` a lint része. |
| `@types/bun` `^1.4.5` | gyökér dev | A `bun:test` és a Bun globálisok típusai a `tsc`-hez. A tervben nem szerepelt, de nélküle nem typecheckelhetők a tesztek. |
| `zod` `^4.6.7` | shared | Validációs sémák (SPEC 3.). |
| `pino` `^10.4.0` | shared | Strukturált JSON log (SPEC 8.4). |

## Amit a reviewer nézzen meg külön
- **Redakció módja:** a pino `redact.paths` nem tud kulcs-utótagra illeszteni (`*_KEY`), a `formatters.log` pedig a child bindingokat nem látja (ezt egy teszt igazolta, mielőtt átírtam). Ezért a redakció a `hooks.streamWrite`-ban fut, a kész JSON soron: parse → rekurzív kulcsalapú redakció → stringify. Ez az egyetlen redakciós pont, így lefedi a log objektumot, a child bindingot és a szerializált Error saját mezőit is.
  - Ára soronként egy extra `JSON.parse`/`stringify`. Az alkalmazás logvolumenéhez ez elhanyagolható.
  - Fail-closed: ha egy sor nem parse-olható, egy fix hibasor kerül a kimenetre helyette.
- A kulcsillesztés kis- és nagybetűtől független: a `password`, `authorization`, `cookie` és `set-cookie` pontos egyezéssel, a `_key`, `_secret` és `_hash` utótaggal. Szándékosan **nem** redaktálja a camelCase alakokat (`apiKey`, `tokenHash`), mert a terv listája ezeket nem tartalmazza. Ha kell, könnyen bővíthető.
- A `.prettierignore` kizárja a `*.md` fájlokat. A SPEC, az ADR-ek és az agent-definíciók kézzel gondozott szövegek, a Prettier átformázná őket.
- A `errorResponseSchema` strict: az ismeretlen mezőt (pl. `stack`) elutasítja. Ez szándékos, a válaszban nem lehet stack trace (T4).

## Nyitott kérdések / kockázatok
- Az üzenetszöveget (`msg`) a redakció nem vizsgálja, ezt a JSDoc dokumentálja. A SPEC 8.1 szerinti tartalomalapú redakció (`sk-ant-…` minták) a RunEventekre vonatkozik, és egy későbbi mérföldkő feladata.
- A Bun izolált telepítést használ (`node_modules/.bun`). Minden működik vele, de a T7-nél (Nuxt) érdemes figyelni rá.
- A `bun.lock` 260 soros. Az emberi döntés szerint nem számít bele a diff-limitbe.

## Következő lépésnek
- Reviewer: T1 review (security-review nem szükséges a terv szerint).
- Utána T2 `feat/db-schema`: a `packages/db` a `@agent-studio/shared`-et a `"@agent-studio/shared": "workspace:*"` függőséggel veheti fel, és saját `typecheck` scriptet ad (minta: `packages/shared/package.json`).

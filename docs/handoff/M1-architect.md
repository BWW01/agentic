# M1 – Agent-könyvtár – architect

Branch: `feat/m1-plan` (worktree: `/home/richrd/projects/agent-studio-wt/m1-plan`). Bázis: `main` = `b324eaf` (a `pre-m1-hardening` már benne van). Az első változat commitja `ed112b4`, a review-handoffoké `0b82ffa`. Ez a handoff a review utáni átdolgozást is leírja. Csak dokumentáció és `SPEC.md`-jelölések, kód nincs. A commitot az orchestrator végzi (nincs shellem).

## Összefoglaló
Az M1 17 kis feladatra bontva: `docs/plan/M1.md`.
- **Tartalom:**
  - a SPEC 12 M1 agent-könyvtára (CRUD, verziók, `.md` export/import, előnézet);
  - az ADR 0011 négy kötelező feladata (MP1 = T2, MP2a = T11, MP2b = T12, MP3 = T13 + T14);
  - az M0-ból és a pre-M1 körből halasztott infra-, keményítési és UI-tételek (T1, T7, T15, T16). Minden `PROGRESS.md`-tétel név szerint egy feladathoz vagy az átvitt listához van rendelve.
- **Védett feladatok (emberi jóváhagyás):** T2 (migráció), T15 (compose-keményítés), T16 (DB-szerepkör).
- **Öt új ADR (0012–0016)** és egy kiegészítés az ADR 0011-hez. A `SPEC.md` `[ADR 0012]`–`[ADR 0016]` jelöléseket kapott.
- **A review-k:** a reviewer CHANGES_REQUESTED (1–6. blokkoló) és a security APPROVE (K1–K3, L1–L8, I1–I2) minden pontja be van építve, lásd lent.

## Mit csináltam
### Első kör (ed112b4)
- **Elolvastam:**
  - `CLAUDE.md`, a teljes `SPEC.md`, `PROGRESS.md`, `docs/plan/M0.md`;
  - ADR 0001–0011;
  - `M0-T3-reviewer.md`, `M0-T9-security.md`, a `model-providers-*` és a `pre-m1-hardening-*` handoffok;
  - a releváns kód (db-séma, konstansok, `migrate.ts`, api `app.ts`/`error.ts`/`host.ts`/auth, shared `errors`/`health`, web Modal/api-kliens/settings, compose, `.env.example`, `.dockerignore`, Dockerfile-ok).
- **Hivatalos források** (hivatkozással az ADR-ekben): Claude Code subagent-frontmatter, `yaml` (eemeli), Hono `parseBody`/`bodyLimit`, Bun DOM-tesztelés. Az M1 nem használja az Agent SDK-t.
- **ADR 0012–0016** és a terv első változata.

### Második kör (ez a változat), a review-k alapján
- **Reviewer 1. blokkoló (idézés):** a kanonikus skalár plain csak akkor, ha a `core` **és** a `yaml-1.1` sémával visszaolvasva is ugyanaz a string. Így a `yes`/`no`/`on`/`off`/`y`/`~`/`012`/`1_000`/`1:30` is idézve megy ki (ADR 0012 5.3, T4 tesztlista).
- **Reviewer 2. blokkoló + security K1 (rejtett kulcsok):** ADR 0012 2. pont, és a T4 feltételei.
  - Teljes dokumentum-parse (`failsafe`, `uniqueKeys`, `maxAliasCount: 0`); a kulcslistának egyeznie kell a felbontóéval.
  - Minden bejegyzés külön is parse-olva.
  - A 0. oszlopban csak kulcs, üres sor, komment vagy `- ` állhat; a preambulumban csak üres és komment sor.
  - Az engedékeny tartalék nem vonatkozik az idézett vagy flow-értékekre, és ellenőrző dokumentumon fut.
  - Alias, anchor és tag tiltva (AST-ellenőrzéssel); kivételkezelés; `Map` a kulcsokhoz.
- **Reviewer 3. blokkoló (NUL):** ADR 0014 7. pont, gazdája a T1.
  - `hasForbiddenChars`/`safeText()` a `packages/shared/src/text.ts`-ben.
  - A `parseJsonBody` és a `parseQuery` 400-at ad.
  - Új issue-kód: `INVALID_CHARACTER`; az import csak az adott fájlt jelöli `invalid`-nak.
- **Reviewer 4. blokkoló (SPEC-eltérések):** az ADR 0012 „Következmények” része kimondja a BOM/CRLF-, az `inherit`- és a listás `tools`-eltérést. A `---<EOF>` definiálva: elfogadott, és a normalizálás `---\n`-re alakítja. A T4 mindkét alakot teszteli.
- **Reviewer 5. blokkoló (`utils`-szabály):** ADR 0016 5. pont.
  - Rögzített import-allowlist (böngészőbiztos shared modulok, a T10a-tól `diff`); a kliensoldali validáció a shared sémákkal megy.
  - A `pure-utils.test.ts` gazdája a T3; a `diff`-et a T10a veszi fel.
- **Reviewer 6. blokkoló (`PROGRESS`-tételek):** új „A `PROGRESS.md` tételeinek hozzárendelése” táblázat a tervben.
  - T15: caddy restart, `db:migrate` connect timeout, 20/25 s, szigorú `loginExpiresAt`.
  - T16: DB-URL vezérlőkarakterek.
  - T1: lint-bővítés, ADR 0007-kiegészítés.
  - T7: login JSON-503.
  - A többi az átvitt listán.
- **Security K2 (XSS):**
  - T7: `vue/no-v-html` és az `innerHTML`-féle API-k tiltása;
  - T8, T9, T10a, T10b: csak szöveges megjelenítés, `<img onerror>` DOM-tesztekkel; a CSP nem lazul.
- **Security K3 (DB-hiba a logban):** T1, ADR 0014 8. pont. A logba csak a `name`, a SQLSTATE és a constraint kerül, kanári-teszttel; a T5 és a T11 saját log-tesztje erre épül.
- **Security L1–L8:**
  - **L1** (T11, T15 dokumentáció): szigorú base64 `MASTER_KEY`, üres/szóközös érték, kulcs-ellenőrző a blobban, rotációs dokumentáció;
  - **L2** (T11): `authTagLength: 16`, minimális blobhossz, kisbetűs UUID az AAD-ban;
  - **L3** (T15, T1): fail-closed `/health` session-ellenőrzés, nincs `Set-Cookie`, `no-store` + `Vary: Cookie`; globális `no-store` a T1-ben;
  - **L4** (T4): a `yaml` kivételei, alias-tiltás, prototípus-kulcsok, mély beágyazás, `yaml` ≥ 2.2.2;
  - **L5** (T6, T1): multipart mező-allowlist, `\p{Cc}`/`\p{Cf}` a fájlnévben, CSRF-tesztek; a lint-bővítés a T1-ben;
  - **L6** (T16): SCRAM-verifier, idézett azonosítók, `as_test_role_` előtag, `${APP_DB_*:?}`, superuser-figyelmeztetés, a host `.env` kockázatának dokumentálása, a pre-M1 L1;
  - **L7** (T15): `max: 1` pool marad, `connect_timeout`;
  - **L8** (T7 és a függőséget felvevő feladatok): `happy-dom` ≥ 20, pontos verziók, advisory-ellenőrzés.
- **Security I1, I2:** a T11 tesztje szerint az api nem importálhatja a `decryptCredential`-t, és a handoffja nyitott kérdésként rögzíti az aszimmetrikus titkosítást. Az I2 pontjai az átvitt követelmények között vannak.
- **Reviewer nem blokkoló pontjai:**
  1. a `DomainError` a `NOT_FOUND`-ot is ismeri (`details`-szel, T6);
  2. trimelési paritás az API-séma és a parser között; az üres `systemPrompt` engedett;
  3. a T3 importszabálya: csak a `@agent-studio/db/constants`;
  4. query-validáció: 400, `parseQuery`;
  5. az `md_source` méretmértéke: UTF-8 bájtösszeg;
  6. a 100 bejegyzés fölött `FRONTMATTER_TOO_LARGE`; a max-turns plain egész;
  7. az `AGENT_IN_USE` `details`-e 23503 esetén újra-lekérdezésből jön;
  8. az előnézet érvénytelen űrlapnál az utolsó érvényes állapotot mutatja;
  9. ADR 0016: `~/` alias, `#imports` nem támogatott, API csak a page-en át;
  10. a szivárgás-ellenőrzés a `withDom()` `afterAll`-jában;
  11. teljesítmény: 1 s-os tág határ, a mért érték a handoffba;
  12. a `migrate.test.ts`-t csak a T15 és a T16 módosítja, a T2 új fájlba ír;
  13. a T2 snapshot diff-limit-kivétele a nyitott kérdések között;
  14. a T8 a T3-tól és a T7-től függ (merge csak a T5 után);
  15. a T10 kettébontva: T10a (verziók, diff) és T10b (export, import);
  16. a T6 SPEC 12-es tesztje valódi DB-vel is fut;
  17. a lezárási demó kanonikus mintafájllal készül;
  18. ADR 0011 „Kiegészítés (2026-12-02)”;
  19. ez a handoff frissítve.
- **Közös fájlok:** a táblázat új sorai: `migrate.test.ts`, `pure-utils.test.ts`, `eslint.config.js` + `scripts/eslint-rules.test.ts`, `useAgentsApi.ts` (a T10a és a T10b saját composable-t kap), az `index.ts` T16-tal, valamint a wildcard exportot a T1 és a T3 azonos sorral veszi fel.
- **`SPEC.md`:** a reviewer listája szerinti `[ADR 0012]`–`[ADR 0016]` jelölések, bekezdésenként egy tag, ahogy az ADR 0011-nél (3., 4.1, 5.1, 5.6, 6., 9., 10., 12., 13.). Más szöveg nem változott.

## Nyitott kérdések / kockázatok
**Csak az ember dönthet:**
1. **Előzetes jóváhagyás a védett merge-ekhez** (T2 migráció; T15 és T16 compose / `.env.example` / `Caddyfile`), ugyanúgy, mint az M0 15. döntésénél: „mehet a merge, ha a tester, a reviewer és a security APPROVE”.
   - **Ebben a T2 diff-limit-kivétele is benne legyen:** a generált `meta/0001_snapshot.json` kb. 1450 sor, így a T2 a limit fölé kerül. Alternatíva: az integrator szabálya zárja ki a `packages/db/migrations/meta/`-t.
   - A T2 a kritikus út elején áll (T2 → T5 → T6 → T10b). Jóváhagyás nélkül az API-ág vár.

**Kockázatok (döntés nem kell, figyelni kell):**
- **A `SPEC.md`-t teljes újraírással frissítettem** (nincs szerkesztő eszközöm). Csak jelöléseket és rövid `[ADR …]` bekezdéseket adtam hozzá. Commit előtt érdemes a `git diff SPEC.md`-n ellenőrizni, hogy csak hozzáadott sorok és kiegészített sorok vannak. Ugyanez vonatkozik az ADR 0011-re, ahol csak a státuszsor és a végi „Kiegészítés” változott.
- **A bájtazonosság határai (ADR 0012):** az egzotikus YAML (idézett kulcs, anchor, több soron átnyúló flow) `INVALID_YAML`. A nem kebab-case `name` elutasított. Az engedékeny tartalék eltérhet attól, ahogy a Claude Code ugyanazt a sort értelmezi.
- **A becsült méretek becslések.** Ha egy feladat fejlesztői diffje 900 sor fölé nő, a developer álljon meg, és az orchestrator bontsa tovább. A T4 (~900) és a T5 (~900) a határon van.
- **Az `app.ts`/`index.ts` ütközései** a párhuzamos api-feladatok (T1, T5, T6, T11, T13, T15, T16) között várhatók. Triviálisak, de minden rebase után újra kell futtatni a teszteket.
- **A T1 és a T3 azonos `package.json`-sora:** azonos módosításként git-merge-nél nem ütközik. Ha mégis eltérne (pl. formázás), a később merge-elő rebase-el.
- **A T7 `.vue` betöltője saját kód** (ADR 0016). Ha a Bun-plugin nem működik megbízhatóan, a T7 developere álljon meg és jelezze. Tartalék: a Modal-logika tiszta TS-be emelése és DOM-teszt SFC nélkül.
- **A T15/T16 kézi Docker-ellenőrzései** (hálózat, digest, caddy-újraindulás reprodukálása) hálózatot és Dockert igényelnek.
- **A T16 SCRAM-verifiere** kb. 20–40 sor `node:crypto`-kód. Ha nem fér bele, a developer jelezze; a maradék kockázat (jelszó a Postgres-logban hibás `ALTER ROLE` esetén) dokumentálható.

## Következő lépésnek
- **Orchestrator:**
  1. commitolja a módosított fájlokat a `feat/m1-plan` branchen:
     - `SPEC.md`;
     - `docs/plan/M1.md`;
     - `docs/decisions/0011-model-providers-deepinfra.md` (kiegészítés);
     - `docs/decisions/0012-agent-md-format-and-round-trip.md`;
     - `docs/decisions/0013-agent-versioning-and-import-export.md`;
     - `docs/decisions/0014-error-codes-m1.md`;
     - `docs/decisions/0015-m1-operations-hardening.md`;
     - `docs/decisions/0016-web-dom-component-tests.md`;
     - `docs/handoff/M1-architect.md`.
  2. **Reviewer újra-review** (a 1–6. blokkoló lezárásának ellenőrzése); a security-reviewer ránézhet a K1–K3 megfogalmazására az ADR 0012/0014-ben.
  3. kérje meg az embert az 1. nyitott kérdésre (előzetes jóváhagyás a T2, T15 és T16 merge-éhez, a T2 diff-limit-kivételével);
  4. a docs-branch merge-e után indítsa az 1. hullámot: **T1, T2, T3, T7, T15**, saját worktree-kben.
- **Integrator (merge-kor):** a `PROGRESS.md`-be:
  - „Aktuális mérföldkő: M1”, a 17 feladat listája;
  - a lezárt tételek: kliensenkénti rate limit (ADR 0015 9.), `WORKSPACE_ROOTS` elválasztó (döntve), ADR 0009 frissítése (ADR 0014), a runner-kiesés becslése egységesen kb. 25 s;
  - a `docs/plan/M1.md` „A `PROGRESS.md` tételeinek hozzárendelése” táblázata szerint a tételek áthelyezése;
  - az átvitt M2/M3-követelmények a `docs/plan/M1.md` végéről.
- **Developerek:** a feladatukhoz a `docs/plan/M1.md` megfelelő szakasza és a hivatkozott ADR-ek a mérvadók. A külső API-kat (`yaml`, `fflate`, `diff`, happy-dom, `@vue/test-utils`, Hono `parseBody`/`formData`/`bodyLimit`, `vue/compiler-sfc`, postgres.js `sql(identifier)`) kód előtt a hivatalos dokumentációból ellenőrizzék.

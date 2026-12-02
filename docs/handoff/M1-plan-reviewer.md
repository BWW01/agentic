Átnézett commit: ed112b40969d6665425997b5da0bf78f4c0234f3

# M1 terv (`feat/m1-plan`) – reviewer

## Összefoglaló
A terv alapos, a bontás és a hullámok nagyrészt jók. Az ADR 0012 bejegyzésenkénti nyers megőrzése alkalmas a SPEC 12 bájtazonossági feltételére. Hat ponton viszont javítani kell, mielőtt a fejlesztők elindulnak:
- a YAML-biztos idézési szabály ellentmond a SPEC 9-nek és a T4 saját feltételének;
- a parser szerkezeti szabálya elrejthet kulcsokat;
- a NUL karakter 500-at és teljes importhibát okoz;
- az ADR 0012 a normalizálással a SPEC-től úgy tér el, hogy ezt nem mondja ki;
- a `utils/` tisztasági szabálya négy feladatnál ütközik a meglévő teszttel;
- a `PROGRESS.md` M1-es tételei közül több kimaradt.

Mindegyik javítása csak dokumentáció-módosítás.

A branch csak a `docs/` alatti fájlokat érinti (`git diff --stat main...feat/m1-plan`: 7 fájl). Az ága a `main` mostani csúcsáról (`b324eaf`) indul, így a `pre-m1-hardening` már a bázis része. A `bun test`, a `lint` és a `typecheck` futtatását kihagytam: a kód azonos a `main`-nel, a worktree-ben nincs `node_modules`, és a `*.md` a `.prettierignore` alapján nem esik a Prettier ellenőrzése alá (a Prettier ellenőrzése is zöld).

## Blokkoló problémák

1. **A YAML-biztos idézés szabálya nem idézi a `no`/`yes`/`on`/`off` értéket, pedig a SPEC 9 kifejezetten ezt kéri.**
   - `docs/decisions/0012-agent-md-format-and-round-trip.md:104`: a visszaolvasási próba a `yaml` **core** (YAML 1.2) sémájával fut. Ebben a `no`, `yes`, `on` és `off` string, ezért plainként kerül ki (az architect handoffja, `M1-architect.md:28`, ezt maga is rögzíti).
   - Ellentmond ennek:
     - `SPEC.md:516` (példaként a `no`-t sorolja fel);
     - `docs/decisions/0011-model-providers-deepinfra.md:163` (`yes`/`no`/`on`/`off`);
     - `docs/plan/M1.md:273`: a T4 elfogadási feltétele szerint a `"no"` idézve kerül ki. Az ADR szerint megírt kód ezen a feltételen elbukik.
   - Ugyanez érinti a `name` (slug) és a `tags` mezőt is (`yes` slug vagy tag). Egy YAML 1.1-es parser (amilyet a Claude Code is használhat, és ez nem ismert) booleanként olvasná őket.
   - **Javasolt irány:** a visszaolvasási próba fusson a `core` és a `yaml-1.1` sémával is, és csak akkor maradjon plain az érték, ha mindkettő ugyanazt a stringet adja. Így a YAML 1.1 bool-, null- és számalakjai is kiszűrődnek (például `y`, `n`, `~`, `0o12`, `012`, `1_000`, `1:30`). A T4 tesztlistája egészüljön ki a `yes`, `on` és `1:30` értékkel.

2. **A bejegyzésekre bontás szabálya miatt a 0. oszlopban álló, nem kulcs alakú YAML-sor nem kerül ellenőrzésre, és elrejthet egy kulcsot.**
   - `0012…md:50`: folytatósor „minden más sor”. A `:71` szerint az egyéb bejegyzéseket a parser nem értelmezi, a preambulumot sem.
   - Ezért egy `color: red` alatti 0. oszlopos `"hooks": …`, `"tools": Bash`, `? permissionMode` vagy pontot tartalmazó kulcs (`a.b:`) csendben a `color` nyers szövegébe kerül.
     - Az AgentStudio szerint az agentnek nincs `tools`-a (`NO_TOOLS`), a terminálos Claude Code viszont `Bash`-t lát.
     - Az `IGNORED_AT_RUNTIME` kiemelése (`0012…md:137-138`) megkerülhető idézett kulcsnévvel (`"hooks":`), pedig a Következmények (`:153`) erre építenek mérséklésként.
   - Hasonló a többsoros idézett skalár esete: egy `description: "első sor` + `második: sor"` párosnál az engedékeny tartalék (`:76`) a nyitó idézőjellel együtt fogadja el az első sort, a második sor pedig „egyéb” bejegyzés lesz.
   - **Javasolt irány:**
     - a 0. oszlopban csak bejegyzés-kezdő sor, üres sor, `#`-komment vagy `- ` elem állhat, minden más `INVALID_YAML`;
     - a preambulum csak üres és komment sorokból állhat;
     - az egyéb bejegyzéseket is parse-olni kell (failsafe), és pontosan egy kulcsot kell adniuk, a kezdősor kulcsával. Az eredmény itt csak ellenőrzés, nem tárolódik;
     - az engedékeny tartalék ne vonatkozzon arra az értékre, amely `"`, `'`, `[`, `{`, `|`, `>`, `&`, `*` vagy `!` karakterrel kezdődik.
   - A T4 hibakezelési tesztlistája (`M1.md:274-281`) ezekkel bővüljön.

3. **A `U+0000` (NUL) karaktert a Postgres `text` és `jsonb` típusa nem fogadja el. Az ADR-ek és a sémák erről nem rendelkeznek.**
   - A NUL érvényes UTF-8, így az import szigorú dekódolásán (`NOT_UTF8`) átmegy. Egy NUL-t tartalmazó törzsű vagy frontmatteres fájl az insertnél DB-hibát ad, és az import-tranzakció (`0013…md:100`) miatt **az összes fájl** 500-zal bukik el. Ez ellentmond a következő mondatnak: „Az `invalid` fájlok nem akadályozzák a többit”.
   - Ugyanígy egy `"\u0000"`-t tartalmazó `POST /agents` vagy `POST /credentials` törzs (`name`) 400 helyett 500-at ad.
   - Az issue-kódok listája zárt (`0014…md:57-61`), és a T1, T3 és T4 párhuzamosan indul. Ezért ezt most kell eldönteni.
   - **Javasolt irány:**
     - az ADR 0012 1. pontja mondja ki, hogy a `U+0000` (és ajánlottan a magányos surrogate is) a fájlban `invalid`. Kódnak megfelel a `NOT_UTF8`, vagy egy új `INVALID_CHARACTER`, amelyet az ADR 0014 5. pontja is felvesz;
     - a T3 sémái (`M1.md:220`) minden string mezőben utasítsák el a `U+0000`-t, egy közös helperrel. Ugyanezt használja a T11 `name` mezője is;
     - kapjon tesztet az API-n (400) és az importon (csak az adott fájl `invalid`).

4. **Az ADR 0012 a SPEC 9-től és a SPEC 12-től kimondatlanul tér el, és a garancia egy ponton nincs definiálva.**
   - **(a)** A `SPEC.md:571` csak „a frontmatter-sorrend normalizálását” engedi. A `normalizeAgentMd` (`0012…md:110-116`, `:40-41`) ezen felül a BOM-ot is eltávolítja, és a CRLF-et LF-re alakítja. Egy CRLF-es fájl exportja tehát még sorrend-normalizálás után sem bájtazonos. Ez vállalható döntés, de az ADR-nek eltérésként kell kimondania (Következmények), és a SPEC 12-ben jelölni kell.
   - **(b)** A `0012…md:89` szerint a SPEC 9 „`inherit` → kimarad” szabálya „ütközés nélkül teljesül”. Ez nem igaz: egy importált `model: inherit` sor a 5.2(a) szabály miatt nyersen kimegy, és nem marad ki. Ugyanígy a YAML-listás `tools` is listaként marad meg, pedig a SPEC 9 vesszős listát ír. Mindkettő a bájtazonosság javára tér el, ezt is ki kell mondani.
   - **(c)** Nincs definiálva a fájlvégi záró `---` újsor nélkül (`---<EOF>`). A `:44` szerint ez lezárja a frontmattert, a `:46` viszont a „záró `---\n` utáni” szöveget tekinti törzsnek. Ha ez elfogadott, a serializer `---\n`-t ír, így a „kanonikus ⇒ `=== F`” garancia (`:119`) erre a fájlra nem teljesül. Dönteni kell: vagy `UNTERMINATED_FRONTMATTER` legyen, vagy a normalizálás része legyen a záró újsor. Utóbbi esetben ez is a fenti eltérés-listába kerül. A T4 „üres törzs” mintafájlja mindkét alakra kapjon tesztet.

5. **Az `apps/web/utils/` tisztasági szabálya ütközik négy feladat fájljaival, ezért a meglévő teszt elbukik.**
   - Az `apps/web/test/pure-utils.test.ts:5-18` minden `utils/*.ts` importjára (az `import type`-ra is) `./` előtagot vár. Az `M1.md:109` ezt meg is erősíti. A terv mégis ide tesz olyan fájlokat, amelyeknek külső import kell:
     - T9 `utils/agent-form.ts`, „kliensoldali validáció” (`M1.md:467`, `:492`): csak a shared sémákkal, vagy azok duplikálásával valósítható meg;
     - T10 `utils/line-diff.ts`, a `diff` csomaggal (`:507`, `:534`);
     - T10 `utils/import-view.ts`: a `Record<Code, string>` fordítási idejű teljessége (`:528`) a shared `AGENT_MD_*_CODES` importját igényli;
     - T14 `utils/model-hints.ts` (`:659`, `:667`): a `classifyModelId` és a `FULL_MODEL_ID_PATTERN` a shared `model-id`-ből jön;
     - T12 `utils/credential-form.ts` (`:600`, `:609`): a T11 szabályainak másolata lenne.
   - A négy-öt feladat így különböző megoldásokat találna ki, vagy mindegyik a `pure-utils.test.ts`-hez nyúlna. Ez a fájl nincs a közös fájlok táblájában.
   - **Javasolt irány:** egy döntés a „Közös technikai keretek” alatt, és egy gazda a táblában. Például: a T3 (vagy a T7) bővíti a `pure-utils.test.ts`-t egy allowlisttel, amely a böngészőbiztos shared modulokat (`@agent-studio/shared/{model-id,agents,agent-md,credentials,providers}`) és a T10-től a `diff`-et engedi. Alternatíva: ezek a fájlok a `composables/` vagy egy új `apps/web/lib/` alá kerülnek. A döntés legyen egyértelmű arról is, hogy a kliensoldali validáció a shared sémákat használja, nem másolatot.

6. **A `PROGRESS.md` több M1-re címkézett vagy M1 előtti tétele sem a feladatokban, sem az „Átvitt követelmények” között nem szerepel.**
   - `PROGRESS.md:45`: „**M1 infra feladat (védett fájlok)**: a caddy konténer 127-es kóddal leállt … restart policy és `depends_on`”. A compose-t a T15 és a T16 szerkeszti (`M1.md:683-786`), de ez a tétel egyikben sincs benne.
   - `PROGRESS.md:38-43`, és a terv `Források` sora (`M1.md:8`) a `pre-m1-hardening-*` handoffokra hivatkozik. Ezek közül hiányzik:
     - a `db:migrate` csatlakozási timeoutja (security I3). Ugyanazt a `migrate.ts`-t érinti, amelyet a T15 és a T16 szerkeszt;
     - a teszt-DB URL vezérlőkarakter-szűrése (L1);
     - a lint-szabály bővítése (L2). Ez a T6 `middleware/multipart.ts`-ével is összefügg, ha a `files` kiterjed az `apps/api/src/**`-ra;
     - a login JSON 503 üzenete;
     - a 20 s / 25 s egységesítése.
   - Hiányzik továbbá a `PROGRESS.md` „NYITOTT” sorai közül az ADR 0007 CSRF-kiegészítése és a szigorú `loginExpiresAt`. Az M0-T1c redakciós 1. és 3. találatának határideje is „legkésőbb M3 előtt”.
   - **Javasolt irány:** a caddy restart és a `db:migrate` connect timeout kerüljön a T15-be (vagy a T16-ba). A többi tétel kerüljön név szerint vagy az „Átvitt követelmények” közé (`M1.md:815-831`), vagy egy kis M1-követő feladatba, hogy az integrator `PROGRESS`-frissítésekor ne vesszen el.

## Nem blokkoló javaslatok

**Ellentmondások és találgatási pontok (érdemes most eldönteni):**
1. **`DomainError` vs. `404` `details`-szel.** A `0014…md:44` az öt új kódra szűkíti a `DomainError`-t, a T6 viszont `404 NOT_FOUND` `details.missingIds`-t kér (`0013…md:69`, `M1.md:357`). Az `error.ts` csak a T1-é (`M1.md:79`), a közös keret pedig azt mondja, hogy „a hibák `DomainError`-ral mennek ki” (`:104`). Javaslat: a T1 vegye fel a `NOT_FOUND`-ot is a `DomainError`-térképbe (404, a meglévő üzenettel), vagy a terv mondja ki, hogy a route `apiError(…)`-t ad vissza közvetlenül.
2. **A trimelés és a szóközök szabálya legyen azonos az API-sémában és a parserben, különben a `parse(serialize(a)) == a` generált tesztje elbukik.**
   - A parser trimeli az `x-agent-studio-name`-et és a vesszős `tools` elemeit (`0012…md:83-85`). Ha a T3 `agentInputSchema`-ja elfogad egy `" Foo"` nevet vagy egy `" Read"` eszközt, a kanonikus kiírás után a visszaolvasott érték eltér.
   - A T3 mondja ki: a `name` trimelt (vagy nem lehet szóköz az elején és a végén), és a `tools` elemeinek sem lehet szóköz az elején és a végén. Mivel a T3 a T4 előtt merge-el, utólag már csak a shared fájl módosításával lehetne javítani.
   - Ugyanitt rögzítendő, hogy a `systemPrompt` lehet-e üres. A T4 „üres törzs” mintája ezt feltételezi.
3. **A T3 importszabálya** (`M1.md:233`): a „`@agent-studio/db`-n kívüli” megengedné a `@agent-studio/db` gyökerét, amely a `postgres`-t és a drizzle-t is behúzza. Helyesen: csak a `@agent-studio/db/constants` importálható.
4. **Query-paraméterek validációja:** a `q` ≤ 200 (`0013…md:57`), az ismételt `tag`, az üres `tag`. 400 (ADR 0009: csak a törzs ad 400-at?), 404 vagy figyelmen kívül hagyás? Az ADR 0014 4. pontja csak az útvonal-paramétert rendezi.
5. **Az `md_source` ≤ 64 KiB méretének mértékegysége** (`0012…md:124`): JSON-bájt, UTF-8 bájt vagy karakter? Egy éppen 64 KiB-os frontmatter JSON-ban (`\n` → `\\n`, `"` → `\"`) a határ fölé nőhet, így egy érvényes fájl `mdSourceSchema`-hibát adna. Javaslat: a nyers szövegek UTF-8 bájtösszege számít, ugyanaz, mint a frontmatter-limitnél.
6. **A „legfeljebb 100 bejegyzés”** (`0012…md:56`) issue-kódja nincs megadva. Az `x-agent-studio-max-turns` kanonikus alakja (plain szám vagy idézett) sincs, mert az 5.3 „minden string mezőre” szól.
7. **`AGENT_IN_USE` 23503-ból** (`0013…md:51`): mi kerül ilyenkor a `details`-be? Új lekérdezés, vagy `{ projects: [], runHistory: false }`?
8. **A T9 előnézete érvénytelen űrlapállapotnál** (gépelés közben hibás slug, üres `max_turns`): a `serializeAgentMd` dob, vagy a legutóbbi érvényes kimenetet mutatja? A „gépelésre frissül” DOM-teszthez ez kell.
9. **ADR 0016:**
   - a komponensek `~/utils/...` importot használnak (pl. `apps/web/components/ui/Button.vue:3`), a composable-ok `#imports`-ot. A `bun test` `.vue`-betöltőjének kell egy `~/` → `apps/web/` feloldás. Az ADR erről nem szól, a `tsconfig.test.json`-ban nincs `paths`;
   - azt sem rögzíti, hogyan kapja meg egy komponens az API-t DOM-tesztben: propokon és emiteken át (a hívást a page végzi), vagy `provide`/`inject` útján. A T8 teremti meg a mintát, ezt érdemes előre kimondani.
10. **T7 szivárgásteszt** (`M1.md:405`): a `globalThis.document === undefined` egy api-tesztben a fájlsorrendtől függ. Ha előbb fut, mint a DOM-tesztek, akkor is zöld, amikor nem kellene. Erősebb megoldás, ha a `withDom()` `afterAll`-ja maga ellenőrzi az `unregister` utáni állapotot.
11. **T4 teljesítmény** (`M1.md:283`): a „100 ms alatt” gépfüggő, és flaky lehet. Javaslat: tág határ (pl. 1 s) a tesztben, a mért értéket pedig a handoff rögzíti.

**Függőségek, hullámok, méret:**

12. **A `packages/db/test/migrate.test.ts`-t a T2 és a T15 is módosítja**, mindkettő az 1. hullámban (`M1.md:162`, `:690`), és a fájl nincs a közös táblában. A T2 inkább új tesztfájlba írjon (pl. `migration-0001.test.ts`), vagy a tábla rendelje sorrendbe őket.
13. **T2 és a diff-limit:**
    - a terv a „generált migrációt” kihagyja a méretből (`M1.md:29`), az integrator szabálya viszont csak a `bun.lock`-ot és a `docs/`-t hagyja ki (`.claude/agents/integrator.md:25`);
    - a drizzle `meta/0001_snapshot.json` a `0000`-s alapján kb. 1450 sor lesz (`packages/db/migrations/meta/0000_snapshot.json`: 1441 sor), így a T2 a limit fölé kerül.
    - Az ember előzetes jóváhagyásába (`M1-architect.md` 1. nyitott kérdés) kerüljön bele a T2 diff-limit-kivétele is, vagy a szabály módosítása (`packages/db/migrations/meta/` kizárása).
14. **A T8 a T5-től függ** (`M1.md:40`), pedig csak a T3 sémáira és hamis kliensre van szüksége. Ha a T8 csak a T3-tól és a T7-től függ, a T2 emberi jóváhagyása kikerül a T8 → T9 útról. Így a kritikus úton csak a T6 → T10 várna a T2-re.
15. **A T10 a legzsúfoltabb feladat** (verziók, diff, visszaállítás, egy- és zip-export, import-párbeszéd, api-kliens bővítés, új függőség, ~850 sor). Érdemes előre ketté bontani: verziók + diff, illetve export + import.
16. **A T6 SPEC 12-es API-tesztje** (`M1.md:374-377`) fusson valódi DB-vel is (`skipIf`). A `jsonb`/`text` tárolás is az út része, egy fake repository ezt nem fedi le.
17. **A mérföldkő-lezárási demó** (`M1.md:809`) a „normalizált eredeti” fájlt egy kézi lépésben várja, de ehhez nincs eszköz. Javaslat: egy kis `scripts/normalize-agent-md.ts`, vagy a demó kanonikus sorrendű, LF-es mintafájlt használjon, amelyre `diff eredeti export.md` közvetlenül üres.

**Dokumentáció:**

18. **Az ADR 0011 12. pontjától való eltéréseket érdemes magában az ADR 0011-ben is jelezni** egy rövid „Kiegészítés (2026-12-02)” bekezdéssel. Érintett: az MP1 Zod-sémáinak áthelyezése, a `CLAUDE_MODEL_ALIASES` helye, az MP3 kettébontása és a `claude-` ID-k szűrése. Most csak a tervben és a handoffban szerepelnek (`M1.md:189-191`, `:212`), így aki az ADR 0011-et olvassa, félrevezető képet kap.
19. **`M1-architect.md:3`**: az ág bázisa `15ae1eb`-et ír. A `:75` sor a `pre-m1-hardening` merge-ét nyitott kockázatként kezeli, pedig az már a bázis része (`b324eaf`). Elavult, javítandó.

## A `SPEC.md`-ben `[ADR 00xx]` jelölést igénylő eltérések
- **4.1 Agent:**
  - új `md_source jsonb NULL` oszlop **[ADR 0012]**;
  - a `model` `inherit` értéke `null`-ként tárolódik **[ADR 0012]**;
  - a `version` optimista zárral (`expectedVersion`) nő **[ADR 0013]**.
- **4.1 AgentVersion:** a `snapshot` alakja `schemaVersion`-nel és `mdSource`-szal **[ADR 0013]**.
- **3.1 / 3. Konténer:** új, egyszeri `migrate` szolgáltatás, `edge`/`backend` hálózat **[ADR 0015]**.
- **5.1:**
  - az „Exportálás projektbe” és a „beolvasás egy projekt `.claude/agents/` mappájából” az M2-be kerül **[ADR 0013]**;
  - a törlést a futási előzmény is tiltja, nem csak az „aktív workflow” **[ADR 0013]**;
  - az import próbafuttatásos folyamata **[ADR 0013]**.
- **5.6:** `MASTER_KEY` nélkül a kulcsmentés 503 `NOT_CONFIGURED` **[ADR 0015]**.
- **6.:**
  - új végpont: `GET /agents/:id/versions/:v`;
  - a `PUT /agents/:id` és a `restore` törzsében `expectedVersion`;
  - az import mezői: `dryRun`, `overwrite`;
  - az export `ids` korlátai **[ADR 0013]**;
  - az érvénytelen útvonal-paraméter 404, és a hibakód-lista bővül **[ADR 0014]**;
  - a `/health` bejelentkezés nélkül csak `{ status, time }` **[ADR 0015]**;
  - a `/projects/:id/agents/export|import` az M2-be kerül **[ADR 0013]**.
- **9.:**
  - az `x-agent-studio-name`, az `x-agent-studio-max-turns` és az `x-agent-studio-tags` kulcsnév;
  - a fenntartott `x-agent-studio-*` előtag;
  - a failsafe olvasás;
  - az egyéb kulcsok és az ismert kulcsok eredeti stílusának nyers megőrzése, köztük a YAML-listás `tools` és a változatlan `model: inherit`;
  - a normalizálás definíciója **[ADR 0012]**.
- **10.:**
  - új env: `APP_DB_USER`, `APP_DB_PASSWORD`, `MIGRATION_DATABASE_URL`;
  - a `MASTER_KEY` az api-ban opcionális;
  - a `WORKSPACE_ROOTS` elválasztója `:` **[ADR 0015]**.
- **12. M1:**
  - a bájtazonosság a BOM-eltávolítás és a CRLF → LF után értendő (és a záró újsor, ha az ADR így dönt, lásd a 4. blokkolót) **[ADR 0012]**;
  - a projekt-munkaterületre szóló export/import az M2-be kerül **[ADR 0013]**;
  - az M1 része az üzemeltetési keményítés (T15, T16) **[ADR 0015]**.
- **3. Tesztek (opcionális):** DOM-komponenstesztek happy-dommal a `bun test` alatt **[ADR 0016]**.

## Ami jó
- **Az ADR 0012 bejegyzésenkénti nyers megőrzése** jó választás. A `serialize(parse(F)) === normalize(F)` szimmetria a változatlan exportra helyes: az (a) nyers → (b) kihagyás → (c) kanonikus sorrend a hiányzó és az alapértékű kulcsokra is bájtazonos kimenetet ad. A `failsafe` olvasás egyszerűen teljesíti a SPEC 9 „mindig string” szabályát.
- **A verziózás pontos:** optimista zár, a visszaállítás új verziót ad, az előzmény nem íródik át, a 23505 és a 23503 leképezése a constraint neve nélkül történik. A törlési szabály az ADR 0010 FK-viselkedésére épül.
- **A védett fájlok elkülönítése:** a T2, a T15 és a T16 kicsi, és egyik feladat sem függ egy védett feladat belső részétől. Az egyetlen migráció tartalmazza az `md_source`-t is, és az enum-figyelmeztetésre teszt készül.
- **A credential-AAD** (`id` + `provider`) jó kiegészítés az ADR 0011-hez.
- A DeepInfra-végpont korlátai pontosan követik az ADR 0011-et.
- Az elfogadási feltételek konkrétak és tesztelhetők. A SPEC 12 → feladat megfeleltetés teljes, és a `bun.lock`-ra világos szabály van.

VERDICT: CHANGES_REQUESTED

---

## Újraellenőrzés (9e9f8b0)

Átnézett commit: 9e9f8b0526e03859dc9fc53c353be69b3dd0d8f0

### Összefoglaló
Átnéztem a `git diff 0b82ffa 9e9f8b0` változásait: a `SPEC.md`-t, az ADR 0011–0016-ot, a `docs/plan/M1.md`-t és az architect handoffját. Mind a hat korábbi blokkoló pont rendben van, és a nem blokkoló javaslatok szinte mind bekerültek. A `SPEC.md` új `[ADR 0012]`–`[ADR 0016]` jelölései pontosan a korábban felsorolt eltéréseket fedik. A diff alapján csak hozzáadott jelölések vannak, eredeti tartalom nem veszett el.

Egy új, kicsi függőségi hiba maradt (lent, 1.). A branch továbbra is csak dokumentációt érint, ezért a teszteket most sem futtattam.

### A korábbi blokkolók állapota
1. **YAML 1.1-biztos idézés:** rendben.
   - Az `0012…md:136` szerint a visszaolvasás a `core` és a `yaml-1.1` sémával is fut, a kiszűrt alakok teljes listájával.
   - A T4 tesztlistája (`M1.md:314`) ezzel összhangban van, és a SPEC 9 jelölése is rögzíti.
2. **Rejtett kulcsok:** rendben.
   - Lexikális szabály a 0. oszlopra, a preambulum csak komment lehet, teljes dokumentum-parse egyező kulcslistával, bejegyzésenkénti parse az egyéb kulcsokra is, alias/anchor/tag tiltva (`0012…md:53-79`).
   - Az engedékeny tartalék szűkítve, ellenőrző dokumentummal (`:71`, `:99-105`).
   - A T4 tesztlistája (`M1.md:296-306`) minden esetet lefed.
3. **NUL:** rendben.
   - `hasForbiddenChars`/`safeText` (ADR 0014 7.); a `parseJsonBody` és a `parseQuery` a sémavalidáció előtt bejárja a bemenetet.
   - Új `INVALID_CHARACTER` issue-kód; a fájlonkénti `invalid` nem buktatja a többit (`0013…md:108-110`).
   - A T3, T5, T6 és T11 kapott rá tesztet.
4. **Kimondott SPEC-eltérések és a `---<EOF>`:** rendben (`0012…md:48-50`, `:146`, `:152`, `:179-184`, és a SPEC 9 és 12 jelölése).
5. **A `utils/` szabálya:** rendben. Rögzített allowlist (ADR 0016 5.), gazdája a T3, a `diff`-et a T10a veszi fel. A kliensoldali validáció a shared sémákat használja, nem másolatot.
6. **A `PROGRESS.md` tételei:** rendben.
   - Hozzárendelési tábla (`M1.md:901-925`).
   - A caddy újraindulása és a `db:migrate` connect timeoutja a T15-ben, az L2 és az ADR 0007 kiegészítése a T1-ben, a login 503-üzenete a T7-ben, a DB-URL vezérlőkarakter-szűrése (L1) a T16-ban.

### Blokkoló problémák
1. **A T3 és a T10b függőségi listája hiányos, ezért az 1. hullám a jelenlegi formában nem futtatható ütközés nélkül.**
   - **T3 → T1 hiányzik.**
     - A T3 minden string mezője „a T1 `safeText()`-jével” készül (`M1.md:252`), és az allowlist is a `/text` modult sorolja fel.
     - A `packages/shared/src/text.ts` gazdája viszont **csak a T1** (`M1.md:83`), a T3 pedig függőség nélkül az 1. hullámban, a T1-gyel párhuzamosan indul (`M1.md:30`, `:64`).
     - Így a T3 developere vagy vár (ez nincs betervezve), vagy saját `text.ts`-t ír (ez sérti a gazda-szabályt, és ütközést okoz).
     - Ugyanez közvetve a T4-et is érinti: a `hasForbiddenChars` a T1-ből jön (`0012…md:44`), a T4 viszont csak a T3-tól függ.
   - **T10b → T4 hiányzik.** Az `utils/import-view.ts` `Record<Code, string>`-je a T4 `AGENT_MD_ISSUE_CODES`/`AGENT_MD_WARNING_CODES` listáira épül (`M1.md:606`), a T10b viszont csak a T8-tól függ (`:38`, `:588`). A T8 lánca (T3, T7) nem tartalmazza a T4-et. A merge-sorrend a T6 miatt rendben van, a fejlesztés indulása nem.
   - **Javasolt irány (csak `M1.md`):**
     - a T3 függjön a T1-től, és kerüljön a 2. hullámba (vagy a `text.ts` gazdája legyen a T3, és a T1 függjön a T3-tól; az előbbi egyszerűbb);
     - frissítendő a hullámtábla és a kritikus út: T1 → T3 → T4 → T9 → T10a/T14;
     - a T10b „Függ” oszlopába kerüljön be a T4.
   - Ennek a javítása után elég egy rövid újraellenőrzés, csak erre a pontra.

### Nem blokkoló javaslatok
1. **T15, újraindulás** (`M1.md:782`): a `restart: unless-stopped` mind a négy szolgáltatáson **már most** be van állítva (`docker-compose.yml:8`, `:32`, `:69`, `:83`), így ez a feltétel önmagában semmit nem igazol. A valódi elfogadási pont a reprodukció és a kézi beavatkozás nélküli helyreállás. Érdemes kimondani, hogy a javítás várhatóan a `depends_on` feltételeiben vagy a caddy healthcheckjében keresendő.
2. **A T1 elég sokat kapott** (~500 sor: kódok, `DomainError`, param/query helperek, NUL-bejárás, DB-hiba-redakció, `no-store`, lint-bővítés, ADR 0007). A határon belül van, de ha a developer diffje 900 fölé nő, a lint-bővítés és az ADR 0007 kiegészítése a legkönnyebben leválasztható.
3. **ADR 0012 2.e:** az egyéb mezőkben (pl. `hooks`) is tiltott az anchor és az alias. Ez szándékos fail-closed döntés, és a Következmények rögzítik. A T6/T10b felhasználói szövegében érdemes jelezni, hogy az `INVALID_YAML` ilyen fájlra is vonatkozhat.

### Ami jó
- A parser-szigor most már bizonyíthatóan „legalább annyit lát, mint egy YAML-parser”. A garancia, a normalizálás és a SPEC-jelölések egymással és a T4/T6 tesztlistáival is konzisztensek.
- A „Merge csak ez után” oszlop jól kezeli a UI-feladatok korai indítását.
- A közös fájlok táblája most már a teszt- és lint-fájlokra is kiterjed.
- A `PROGRESS` hozzárendelési tábla teljes.

VERDICT: CHANGES_REQUESTED

---

## Újraellenőrzés (7a1263f)

Átnézett commit: 7a1263f50533ab8a83b509b78e3a0c0b8e2fab9a

### Összefoglaló
Csak az előző kör egyetlen blokkoló pontját ellenőriztem (`git diff 9e9f8b0 7a1263f -- docs/plan/M1.md`). A `docs/plan/M1.md`-n kívül csak ez a handoff változott. Mindkét függőségi hiány javítva, új probléma nem került be.

### A blokkoló pont állapota
- **T3 → T1:** rendben.
  - A táblában a T3 függősége most a T1 (`M1.md:30`), és a T3 szakasza is kapott egy **Függ** sort (`:277`).
  - A T3 kikerült az 1. hullámból, és a 2. hullám elején, a T4 előtt áll (`:64-65`).
  - A kritikus út most: T1 → T3 → T4 → T9 → T10a/T14 (`:71`).
- **T10b → T4:** rendben. A táblában (`:38`), a hullámtáblában (`:67`) és a szakasz **Függ** sorában (`:590`) is szerepel a T4.

### Blokkoló problémák
Nincs.

### Nem blokkoló javaslatok
1. **`M1.md:81`:** a megosztott fájlok táblája szerint a T1 és a T3 „pontosan ugyanazt a sort” veszi fel a `packages/shared/package.json`-ba. Mivel a T3 most a T1 után indul, a wildcard export már a bázisában lesz. Ez a sor, és a T3 „Érintett fájlok” listájában a `package.json` (`:234`), egyszerűsíthető: a T3 csak ellenőrzi az exportot. Ártalmatlan, nem okoz ütközést.

VERDICT: APPROVE

# 0014 – Az M1 új hibakódjai és API-hibakezelési szabályai (az ADR 0009 bővítése)

**Státusz:** elfogadva (2026-12-02, architect, M1 tervezés; az ember a döntést az orchestratorra delegálta). Átdolgozva 2026-12-02-én a `docs/handoff/M1-plan-reviewer.md` (3. blokkoló, 1., 4. javaslat) és a `docs/handoff/M1-plan-security.md` (K3, L3) alapján.

## Kontextus
- **ADR 0009:** zárt hibakód-lista (`packages/shared/src/errors.ts`, `API_ERROR_CODES`); új kód csak az ADR bővítésével vehető fel.
- **Az M1 új helyzetei:**
  - slug-ütközés;
  - elavult verziójú mentés;
  - használt agent törlése (ADR 0010, ADR 0013);
  - a DeepInfra modell-lista upstream hibája (ADR 0011: `UPSTREAM_UNAVAILABLE`);
  - credential létrehozása `MASTER_KEY` nélkül.
- **A `pre-m1-hardening` reviewer 3. javaslata:** az ADR rögzítse a kódok fordítási idejű kikényszerítését, és azt, mit tesz a kliens ismeretlen kóddal.
- **A jelenlegi hibakezelés:**
  - a `409` és az `502`/`503` státuszt a `clientErrorFor` nem ismeri: a 409 `BAD_REQUEST` lenne, az 5xx `INTERNAL`;
  - a 415 üzenete („A kérés törzse csak JSON lehet”) az M1 multipart importjánál félrevezető;
  - egy `U+0000`-t tartalmazó string mező a Postgres `text`/`jsonb` típusánál DB-hibát, azaz 500-at adna 400 helyett;
  - a nem leképezett DB-hiba (Drizzle `Failed query: … params: …`) a teljes SQL-t és a paramétereket az error logba írná (system prompt, `md_source`, titkosított blob).

## Döntés

### 1. Új kódok

| HTTP | Kód | Mikor | `details` |
|---|---|---|---|
| 409 | `SLUG_TAKEN` | `POST`/`PUT /agents`, visszaállítás vagy import: a slugot másik agent használja (előzetes ellenőrzés vagy a 23505-ös `agents_slug_unique` hiba) | `{ field: 'slug' }` |
| 409 | `VERSION_CONFLICT` | `PUT /agents/:id` vagy visszaállítás elavult `expectedVersion`-nel | `{ currentVersion }` |
| 409 | `AGENT_IN_USE` | `DELETE /agents/:id`: workflow-lépés vagy futási előzmény hivatkozik rá (előzetes ellenőrzés vagy 23503) | `{ projects: [{ id, name }], runHistory: boolean }` |
| 502 | `UPSTREAM_UNAVAILABLE` | `GET /providers/deepinfra/models`: az upstream hibás vagy nem elérhető, és nincs régi cache (ADR 0011) | nincs |
| 503 | `NOT_CONFIGURED` | `POST /credentials`, ha a `MASTER_KEY` nincs beállítva (ADR 0015) | nincs |

- Az üzenetek fix magyar szövegek (ADR 0009):

| Kód | Üzenet |
|---|---|
| `SLUG_TAKEN` | „Ez az azonosító (slug) már foglalt.” |
| `VERSION_CONFLICT` | „Az agentet közben módosították. Töltsd újra az oldalt.” |
| `AGENT_IN_USE` | „Az agent nem törölhető, mert használatban van.” |
| `UPSTREAM_UNAVAILABLE` | „A DeepInfra modell-listája most nem érhető el.” |
| `NOT_CONFIGURED` | „A szerveren nincs beállítva a `MASTER_KEY`, ezért kulcs nem menthető.” |

- A DB-hibák leképezése a repository-rétegben történik. A constraint neve, az SQL és a DB üzenete nem kerül a válaszba.

### 2. Kivétel-osztály az api-ban
- Új `DomainError(code, details?)` osztály kerül az `apps/api/src/middleware/error.ts`-be. A szolgáltatásréteg ezt dobja, az error handler pedig a kódhoz tartozó státusszal és fix üzenettel képezi le.
- A kód → (HTTP-státusz, üzenet) leképezés egyetlen térképben van. A térkép az öt új kódot és a **`NOT_FOUND`**-ot (404, a meglévő „A kért erőforrás nem található” üzenettel) tartalmazza. Így a `details`-t igénylő 404 (pl. `POST /agents/export` `missingIds`) is `DomainError`.
- A `code` típusa ennek a hat kódnak a részhalmaza, így státusz nélküli kód nem dobható.
- A 4xx `DomainError` nem kerül a logba. Az 5xx `DomainError` `warn` szinten, csak a kóddal kerül a logba, upstream-törzs és üzenet nélkül.

### 3. A 415 üzenete
- Az új üzenet: „A kérés tartalomtípusa nem támogatott.” Így a JSON-os és a multipart végpontokra is igaz.
- A kód változatlan.

### 4. Útvonal- és query-paraméterek
- **Útvonal:** a nem UUID formájú `:id` és az érvénytelen `:v` (nem pozitív egész vagy 2^31 − 1 fölötti) **404 `NOT_FOUND`**, nem 400. Nem különbözteti meg a „rossz formájú” és a „nem létező” azonosítót.
- **Query:** a query-paraméter kérés-bemenet, ezért az ADR 0009 „csak a kérés-validáció ad 400-at” szabálya szerint a hibája **400 `VALIDATION_ERROR`** (`details`: `path`, `code`, `message`, a bemeneti érték nélkül).
  - A validációt a T1 `parseQuery(c, schema)` helpere végzi, a `parseJsonBody` mintájára.
  - Ismeretlen paraméter vagy ismétlődő paraméter is 400.
  - Üres értékű paraméter hiányzónak számít.

### 5. Per-fájl import-kódok (nem API-hibakódok)
Az import fájlonkénti eredménye (ADR 0013, 5. pont) saját zárt listát használ a `packages/shared`-ben (`AGENT_MD_ISSUE_CODES`, `AGENT_MD_WARNING_CODES`).
- **Issue-k:**
  - `NOT_UTF8`, `INVALID_CHARACTER`, `NOT_MD_FILENAME`, `FILE_TOO_LARGE`;
  - `NO_FRONTMATTER`, `UNTERMINATED_FRONTMATTER`, `FRONTMATTER_TOO_LARGE` (méret vagy 100 bejegyzés fölött), `BODY_TOO_LARGE`;
  - `INVALID_YAML`, `DUPLICATE_KEY`, `RESERVED_KEY`, `MISSING_FIELD`, `INVALID_FIELD`;
  - `DUPLICATE_SLUG_IN_UPLOAD`.
- **Figyelmeztetések:** `NO_TOOLS`, `IGNORED_AT_RUNTIME`, `CC_MAX_TURNS`.

Ezek nem kerülnek az `API_ERROR_CODES` listába, mert nem hibaválaszok, hanem egy 200-as válasz részei.

### 6. Kikényszerítés és a kliens viselkedése (az ADR 0009 kiegészítése)
- **Fordítási idő:** az `apiError(code: ApiErrorCode, …)` és a `DomainError` `code` paramétere `ApiErrorCode`-típusú. Listán kívüli kód nem fordul le (`pre-m1-hardening`).
- **A kliens viselkedése ismeretlen kódnál:**
  - a web api-kliense megtartja a szerver kódját és üzenetét (`ApiError`);
  - a UI csak az ismert kódokra ágazik el;
  - ismeretlen kódnál a szerver magyar `message`-ét mutatja, és az általános hibaágon megy tovább. Ismeretlen kód miatt nem dob.

### 7. Tiltott karakterek a bemenetben (`U+0000`)
- **Közös helper:** `hasForbiddenChars(s)` a `packages/shared/src/text.ts`-ben (böngészőbiztos; gazdája a T1). Igaz, ha a string `U+0000`-t vagy magányos surrogate-ot tartalmaz (`!s.isWellFormed()`).
  - Hozzá Zod-segéd: `safeText()` (egy `z.string()` finomítás `invalid_character` issue-kóddal).
- **JSON-törzs:** a `parseJsonBody` a parse után, a sémavalidáció előtt bejárja a törzset. Ha bármely string értékben vagy kulcsban tiltott karakter van: 400 `VALIDATION_ERROR`, `details`-ben a mező útvonalával és az `invalid_character` kóddal. Így egyetlen jövőbeli útvonal sem adhat ilyen bemenetre 500-at.
- **Query:** a `parseQuery` ugyanígy jár el (4. pont).
- **Import:** a fájl `INVALID_CHARACTER` issue-t kap (ADR 0012 1.).
- **Sémák:** a T3 és a T11 string mezői is a `safeText()`-et használják (második védelmi vonal, és ugyanaz a szabály a parsernek).

### 8. DB-hibák a logban (security K3)
- A `loggableError` (vagy egy `db-errors.ts` helper) a cause-láncban felismert Postgres- vagy Drizzle-hibából **csak** a hiba `name`-ét, a SQLSTATE `code`-ot és a constraint nevét adja tovább a loggernek.
- A `message`, a `query`, a `params`, a `detail` és a `where` mező nem kerül a logba. Ugyanez a minta, mint a `describeMigrationError`-nál (`pre-m1-hardening`).
- Teszt: egy szintetikus `Failed query: insert … params: <kanári>` hiba (Postgres-hibával a cause-ban) error logjában sem a kanári, sem az SQL nem jelenik meg; a SQLSTATE és a constraint neve igen.

### 9. Gyorsítótárazás
Minden api-válasz `Cache-Control: no-store` fejlécet kap egy globális middleware-ből (T1). A `/health` ezen felül `Vary: Cookie`-t is kap, mert a válasza a sessiontől függ (ADR 0015 5.).

## Következmények
- **Teljes lista:** az `API_ERROR_CODES` 15 elemű lesz. A bővítés az M1-T1 feladat (`docs/plan/M1.md`), így a T5, a T11 és a T13 nem ütközik ugyanazon a soron.
- **Párhuzamos szerkesztés és törlés:** a UI kódra ágazhat el: `VERSION_CONFLICT` → újratöltés-ajánlat, `AGENT_IN_USE` → a hivatkozó projektek listája.
- **A 415 üzenetének cseréje** a meglévő tesztek frissítését igényli. Ez nem gyengítés: a kód és a státusz változatlan.
- **A NUL-szabály** a login-jelszóra is érvényes: egy `U+0000`-t tartalmazó jelszó 400-at kap, nem 401-et. Ez nem csökkenti a biztonságot.
- **A DB-hibák diagnosztikája szegényebb** (nincs SQL és paraméter a logban). A SQLSTATE és a constraint neve a hibakereséshez elég.
- **SPEC-eltérés** (a `SPEC.md`-ben `[ADR 0014]` jelöléssel): a hibakód-lista bővül; az érvénytelen útvonal-paraméter 404; a hibás query-paraméter 400.

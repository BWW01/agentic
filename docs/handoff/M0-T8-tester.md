# M0-T8 – tester handoff

Branch: `feat/web-login-health` (HEAD a vizsgálatkor: `acf4410`). Új teszt nem készült (diff-keret: 1493/1500).

## Összefoglaló
A T8 elfogadási feltételei teljesülnek. A `bun test` (1238 pass, 7 skip, 0 fail), a `lint`, a `typecheck` és a `nuxi generate` zöld. A valódi T5 api-val (`feat/api-auth`) végzett curl-os end-to-end próba a `nuxi dev` proxyn keresztül a szerződés szerint működik. Hhibát nem találtam. Böngészős (DOM) ellenőrzés nem történt.

## Mit csináltam

### Ellenőrzőlista
- ✅ `/login`: jelszómező (`type=password`, `autocomplete=current-password`), "Bejelentkezés" gomb; 401 -> "Hibás jelszó" (`loginErrorMessage`), 429 -> `Retry-After`-es vagy "Várj egy percet" szöveg; siker után `navigateTo('/')`; a jelszó csak ref-ben él, minden próbálkozás után törlődik.
- ✅ Globális middleware (`auth.global.ts`): `/auth/me` alapján, alapértelmezett tiltás, csak `/login` szabad, végtelen átirányítás ellen `target !== to.path`; layout "Kijelentkezés" gomb: `POST /auth/logout`, majd `/login` (401 is sikernek számít).
- ✅ Api-kliens: same-origin `/api`, tipizált `ApiError` (SPEC-törzs, proxy 502/503/504 nem JSON -> `SERVICE_UNAVAILABLE`, egyéb `HTTP_ERROR`, hálózati hiba `NETWORK_ERROR`, nem JSON 2xx `INVALID_RESPONSE`); unit tesztek zöldek (`api-client.test.ts`).
- ✅ HealthCard: pontos szövegek a `HEALTH_TEXTS`-ben (runner "A runner nem fut. Indítsd el: `bun run runner`", "Futtasd a `claude` parancsot a runner gépén, és jelentkezz be"), három sor, "utoljára: X mp-e", 10 s-os poller (`HEALTH_REFRESH_MS`), a `/` és `/settings` oldalon (statikus teszt).
- ✅ `health-view` minden állapotra: `ok`/`stale`/`missing`/`unknown`, `ok`/`not_logged_in`/`unsupported_method`/`error`/`unknown`, db `ok`/`error`, összesített `ok`/`degraded`/`down`; a szabad szövegű `message` nem jelenik meg; strict `authMethod`/`loginExpiresAt`.
- ✅ Jelszó nincs kliensoldalon tárolva: `client-storage.test.ts` (nincs `localStorage`, `sessionStorage`, `indexedDB`, `document.cookie`, `console.*`), kézi kódolvasás is megerősíti.
- ✅ `nuxi generate` (`apps/web`): sikeres, `/`, `/login`, `/settings`; a kimenetben nincs `pino`.
- ✅ `@agent-studio/shared/health` alútvonal-export (`"./health": "./src/health.ts"`), a web csak ezt importálja.
- ✅ `inheritAttrs: false` + `v-bind="$attrs"` az `Input`/`Select`/`Textarea` komponenseken (diff + kódolvasás).
- ✅ `.data` a `.gitignore`-ban.
- ✅ `bun test`, `bun run lint`, `bun run typecheck` zöld a T8 worktree-ben.

### End-to-end (valódi T5 api, eldobható környezet)
Környezet: `postgres:17` (127.0.0.1:55432), séma `drizzle-kit push`-sal egy ideiglenes configgal (a scratchpadben, mert a repo configban nincs `dbCredentials`), api a T5 worktree-ből, generált jelszóhash és titok csak process env-ben, T8 `nuxi dev` a 127.0.0.1:3000-en. Minden hívás a `:3000/api/...` proxyn át ment.

| Próba | Eredmény |
|---|---|
| `GET /api/health` auth nélkül | 200, érvényes törzs (`degraded`, db ok, runner missing, claudeAuth unknown) ✅ |
| `GET /api/health`, DB leállítva | 503, érvényes health-törzs (`down`, db error) ✅ |
| login rossz jelszó | 401 `INVALID_CREDENTIALS` "Hibás jelszó" ✅ |
| login jó jelszó | 200, `Set-Cookie: as_session=...; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800` ✅ |
| `GET /auth/me` sütivel / süti nélkül | 200 `{"authenticated":true}` / 401 `UNAUTHENTICATED` ✅ |
| logout (törzs és Content-Type nélkül, same-origin Origin) | 200 `{"authenticated":false}` (a fejlesztő 6. feltételezése nem igaz kockázat: nincs 415) ✅ |
| `GET /auth/me` logout után | 401 ✅ |
| idegen Origin (login és logout) | 403 `FORBIDDEN` ✅ |
| üres jelszó | 400 `VALIDATION_ERROR` ✅ |
| 12 gyors rossz login | 5x 401, utána 429, `Retry-After: 60` ✅ (a kliens másodpercben olvassa) |
| `/`, `/login`, `/settings` a dev szerveren | 200 ✅ |

Takarítás: a konténer eltávolítva, az api és a nuxi folyamatok leállítva, a 3000/3001/55432 portok szabadok, a repóban nincs `.env` és a két worktree tiszta.

## Nyitott kérdések / kockázatok
- Nem volt böngésző: a DOM-viselkedés (fókusz, átirányítások sorrendje, 10 s-os frissítés élőben, süti a böngészőben) nem látott. A T9 kézi end-to-end lépései fedik le.
- Alacsony súlyú, hibának nem minősül: ha a `/auth/me` 503-at ad (api vagy DB leállt), a middleware `/login`-ra visz, a hiba csak a beküldés után látszik (a fejlesztő is jelezte).
- A `utils/auth.ts` `TODO(T5)` blokkja a T5 merge után cserélendő a shared sémákra.
- A `drizzle.config.ts` nem tartalmaz `dbCredentials`-t, így a `drizzle-kit push` csak ideiglenes configgal futtatható; ez csak a próba módszerét érintette.

## Következő lépésnek
Reviewer és security-reviewer; a T5 merge után az integrator futtassa újra a `bun test`-et és a `generate`-et (a `packages/shared/package.json` `exports` mezőjénél várható egysoros konfliktus).

VERDICT: APPROVE

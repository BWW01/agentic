# M0-T8 – Login és rendszerállapot a UI-ban – reviewer handoff

Átnézett commit: a41ebcb224db8d4ed929b6ffbe999eeeec317c70 (`feat/web-login-health`)

## Összefoglaló
A branch teljesíti a T8 elfogadási feltételeit és a `PROGRESS.md` T8-ra tolt T7-pontjait. A middleware, a kijelentkezés, az api-kliens hibaleképezése és a poller helyes, a tesztek a tiszta logikát jól lefedik. Blokkoló problémát nem találtam. A nem blokkoló pontok közül a login űrlap képernyőolvasós hibajelzése a legfontosabb; ez belefér a maradék diff-keretbe, vagy mehet egy követő feladatba.

## Mit csináltam
- Átnéztem a `git diff main...feat/web-login-health` teljes diffjét (5 commit) a T8 feltételei, a "Nem cél", az ADR 0001/0005/0007, a SPEC 5.6/5.7/7.5 és a `PROGRESS.md` T8-pontjai alapján.
- Futtattam a worktree-ben:
  - `bun install`: nincs változás;
  - `bun test`: 1238 pass, 7 skip, 1 todo, 0 fail;
  - `bun run lint`: exit 0;
  - `bun run typecheck`: exit 0;
  - `apps/web` `bun run generate`: sikeres, a `/`, a `/login` és a `/settings` generálódik, a kimenetben nincs `pino`.
- A T5 branch (`feat/api-auth`, 72f126b) ellen ellenőriztem a T5-szerződést:
  - a login 200-at ad `{authenticated:true}`-val, a rossz jelszó 401 `INVALID_CREDENTIALS`, a rate limit 429 `Retry-After`-rel;
  - a `/auth/me` 200-at ad `{authenticated:true}`-val;
  - a logout 200-at ad `{authenticated:false}`-val.
  
  Ez megegyezik a `utils/auth.ts` másolatával. A `git merge-tree --write-tree feat/web-login-health feat/api-auth` konfliktus nélkül lefut.

### Helyesség (fókuszpontok)
- **Middleware és átirányítások** (`middleware/auth.global.ts`, `utils/auth.ts`):
  - Alapértelmezett tiltás, csak a `/login` (és a `/login/`) szabad.
  - Végtelen átirányítás ellen véd a `target !== to.path` feltétel, a `navigateTo` eredményét visszaadja.
  - A `refresh()` nem dob, minden nem-200 válasz `anonymous` állapotot ad.
  - A `useAuth` kikapcsolja a `useApi` 401-es átirányítását, így a middleware nem irányít át kétszer.
  - Bejelentkezés után az állapot `authenticated`, kijelentkezés után `anonymous`. A layout gombja `loading` alatt le van tiltva, így dupla kattintás nincs.
  - `ssr: false` mellett a middleware csak kliensen fut, ezért a `generate` nem hívja az api-t.
- **Poller** (`utils/poller.ts`, `composables/useHealth.ts`):
  - A `running` jelző miatt a kérések nem fedik át egymást, ezt teszt is ellenőrzi.
  - A `start` idempotens, a `stop` törli az intervallumot.
  - `onMounted`/`onBeforeUnmount` párban; a hibák nem állítják le a pollert.
  - A `/` → `/settings` váltásnál a régi kártya leáll, az új elindul.
- **Api-kliens**:
  - `credentials: 'same-origin'`, `/api` prefix (ADR 0007).
  - A SPEC 6 hibák a saját kódjukkal mennek tovább; a proxy 502/503/504 `SERVICE_UNAVAILABLE` lesz; a hálózati hiba `cause` nélkül `NETWORK_ERROR`.
  - A 401-es `onUnauthorized` a login útvonalon nem fut le.
  - Az 503-as, érvényes health-törzs adatnak számít (ADR 0005), teszttel.
- **Típusok**:
  - Nincs `any`.
  - A `HealthSnapshot` a shared `HealthResponse` strukturális másolata; a hozzárendelhetőséget a `test/health-view.test.ts` fordítási időben ellenőrzi, a válaszokat pedig a shared Zod séma validálja.
- **Duplikáció**: három helyen van:
  - `HealthSnapshot`;
  - `readSpecError` (az `errorResponseSchema` Zod nélküli tükre);
  - a `TODO(T5)` auth-blokk.

  Mindhárom a `utils/` csomagimport-tilalma (`test/pure-utils.test.ts`) miatt kell, és mindegyik dokumentált. A health-másolatot fordítási idejű teszt védi, az auth-másolat cseréje követő feladatként szerepel. Elfogadható.
- **Login akadálymentesség**:
  - a címke a `for`/`id` párral kapcsolódik a mezőhöz;
  - `type=password`, `autocomplete="current-password"`, `maxlength=1024` (egyezik a T5 `LOGIN_PASSWORD_MAX_LENGTH`-szel);
  - a hiba `aria-invalid` és `aria-describedby` attribútummal kapcsolódik a mezőhöz, a gombon `aria-busy` van, és van `h1`.

  A hiányosságokat lásd a nem blokkoló javaslatoknál.
- **Biztonság (alapszint)**:
  - a jelszó csak `ref`-ben él, és minden próbálkozás után törlődik;
  - nincs storage és nincs `console`, ezt statikus teszt ellenőrzi;
  - a szerver szabad szöveges `message` mezői nem jelennek meg;
  - az `authMethod`/`loginExpiresAt` csak szigorú mintára illeszkedve látszik;
  - titok nincs a diffben.
- **Scope**: minden változás a T8-hoz vagy a T8-ra tolt T7-pontokhoz tartozik. Ide számít a "Beállítások" menüpont és a navigációs teszt elvárt listájának bővítése; ez nem tesztgyengítés.

### Döntések a fejlesztő nyitott kérdéseiben
1. **Az api kiesése a `/login`-ra visz: elfogadom.** Ez megfelel a tiltó alapértelmezésnek, és az api amúgy is véd. Újratöltéskor a middleware újra kérdez, így a kiesés nem okoz tartós kijelentkezést. A javasolt követő lépés a 2. nem blokkoló pontban van.
2. **A badge-színek: elfogadom.**
   - `stale` piros, mert a T8 szövege szerint "A runner nem fut", és a futás ilyenkor nem indulna.
   - `unsupported_method` sárga.
   - `unknown` szürke, mert csak DB-kiesésnél fordul elő, és ott a DB sor piros.
   - Összesített: `degraded` sárga, `down` piros.
   
   Ez következetes.
3. **Konfliktus a `packages/shared/package.json` `exports` mezőjében: a mostani T5 branchen nincs.** A `feat/api-auth` (72f126b) nem módosítja a `packages/shared/package.json`-t, és a `git merge-tree` tisztán lefut. Ha a T5 később `./auth` exportot vesz fel, a feloldás egyszerű: mindkét sor megmarad.
4. **A szigorú `loginExpiresAt` ellenőrzés csak a UI-ban: a T8-ra elfogadom.**
   - Az `authMethod`-ot az api már most is regexszel szűri (`apps/api/src/health/evaluate.ts:60-62`).
   - A `loginExpiresAt` az api-ban továbbra is `shortText`.
   - A `PROGRESS.md` "T8 vagy api feladat" pontja a UI-oldalon teljesült. Az api-oldali rész nyitott marad, ezt egy api feladatra kell átírni, nem lezárni.

## Blokkoló problémák
Nincs.

## Nem blokkoló javaslatok
1. **A login hibaüzenetét a képernyőolvasó nem olvassa fel**:
   - Hol: `apps/web/pages/login.vue:41-49`, `apps/web/components/ui/Input.vue:55-61`.
   - Mi a baj: beküldéskor a mező (`:disabled="submitting"`) és a gomb (`loading`) is letiltódik, így a fókusz a `body`-ra esik. A hibaszöveg (`<p :id="message.id">`) nem élő régió, ezért a "Hibás jelszó" vagy a 429-es üzenet a képernyőolvasót használóhoz nem jut el, és a fókusz sem tér vissza a mezőre.
   - Javasolt irány (1-2 sor, belefér a keretbe):
     - az `Input.vue` hibaüzenetére `:role="message.isError ? 'alert' : undefined"`; vagy
     - a mező ne legyen letiltva a beküldés alatt, és hiba után kapjon fókuszt.
   - Ha a keret nem engedi, kerüljön a `PROGRESS.md`-be az M1-es Modal-fókusz pont mellé.
2. **Az api kiesése után a login oldal nem mondja meg, mi történt**:
   - Hol: `apps/web/composables/useAuth.ts:184-191`.
   - Mi a baj: ha a `/auth/me` 503-at vagy hálózati hibát ad, a felhasználó csak beküldés után látja, hogy a szerver nem érhető el.
   - Javasolt irány (követő feladat): külön `unreachable` állapot vagy üzenet a `/login`-on, és újrapróbálás.
3. **A sessionnek csak a kezdeti ellenőrzése van**:
   - Hol: `apps/web/middleware/auth.global.ts`.
   - Mi a baj: a `/auth/me` oldalbetöltésenként egyszer fut. Ha a session közben lejár, és ma csak a publikus `/health` hívódik, a UI a következő védett hívásig "bejelentkezett" marad.
   - Ez elfogadható, mert a `useApi` minden 401-re a `/login`-ra visz. Az M1 első védett végpontjánál érdemes kézzel kipróbálni.
4. **Lecsatolás után még fut a kérés**:
   - Hol: `apps/web/composables/useHealth.ts`.
   - Mi a baj: a `fetchHealth` fogad `signal`-t, de a composable nem ad át `AbortController`-t, így a lecsatolás után a folyamatban lévő kérés még visszaírja a ref-eket.
   - Ez ártalmatlan; később érdemes `stop()`-kor abortálni.
5. **A "Betöltés…" szöveg nem élő régió**:
   - Hol: `apps/web/components/HealthCard.vue:40`.
   - Javasolt irány: `aria-live="polite"` vagy `aria-busy` a kártyán. Apróság.
6. **A `TODO(T5)` csere**:
   - Hol: `apps/web/utils/auth.ts:634-650`.
   - Mi a teendő: a T5 merge után a T5 `authStatusSchema`-ja (`{authenticated: boolean}`, strict) és az `API_ERROR_CODES` váltsa fel a másolatot. Ugyanígy érdemes lehet a `readSpecError` helyett az `errorResponseSchema`-t injektálni, a health-parser mintájára.

## Ami jó
- A tiszta logika (`utils/`) jól el van választva a Nuxt rétegtől, és injektált fetch-csel, illetve időzítőkkel tesztelhető.
- A hibakódok tipizáltak, és a hálózati hiba nem adja tovább az eredeti hibát.
- A health-megjelenítés rögzített magyar szövegeket használ, a szerver szövegét nem visszhangozza.
- A T7-ből örökölt pontok mind teljesültek, és a `./health` alútvonal miatt a pino nem kerül a bundle-be.
- A fejlesztő és a tesztelő handoffja pontos. A tesztelő a valódi T5 api-val végpontig ellenőrzött.

## Nyitott kérdések / kockázatok
- Böngészős (DOM) ellenőrzés nem történt: a fókuszt, a süti viselkedését és az élő frissítést senki nem látta. Ezt a T9 kézi end-to-end lépése fedi le.
- A diff 1493/1500 sor, ezért a fenti javaslatok közül legfeljebb az 1. fér bele.

## Következő lépésnek
- Security-reviewer: az auth flow átnézése (a feladat érintett).
- Integrator:
  - a T5 merge után futtassa újra a `bun test`-et és az `apps/web` `generate`-et;
  - a `PROGRESS.md`-ben a T7 T8-ra tolt pontjai lezárhatók;
  - a "szigorú `loginExpiresAt` validáció az api-ban" pontot írja át api feladatra;
  - vegye fel a nem blokkoló 1., 2. és 6. pontot követő feladatként.

VERDICT: APPROVE

# 0005 – A `/health` a runner által a DB-be írt heartbeatből és CLI-állapotból dolgozik

**Státusz:** elfogadva (2026-11-30, architect, M0 tervezés)

## Kontextus
A `/health` endpointnak (SPEC 6., 5.6, 7.5) mutatnia kell a DB állapotát, a runner heartbeatjét és azt, hogy a runner gépén be van-e jelentkezve a `claude` CLI. Az `api` Dockerben fut, a runner a hoston (ADR 0002), ezért az api nem tudja közvetlenül futtatni a `claude` parancsot, és nem látja a host `~/.claude` mappáját.

A `claude` CLI 2.1.x-ben létezik a `claude auth status` parancs: alapból JSON-t ír ki, **0-s exit code-dal lép ki, ha be van jelentkezve, 1-gyel, ha nem**. A JSON `authMethod` mezője: `none`, `claude.ai`, `oauth_token`, `api_key`, `api_key_helper` vagy `third_party`; a `loginExpiresAt` a v2.1.318-tól létezik (vagy `null`). Forrás: https://code.claude.com/docs/en/cli-reference (`claude auth status` sor).
Alternatíva lett volna az Agent SDK `Query.accountInfo()` metódusa (https://code.claude.com/docs/en/agent-sdk/typescript), de ehhez egy valódi SDK-sessiont kellene indítani, és az SDK csak az M3-ban kerül be az `AgentEngine` mögé.

## Opciók
1. Az api HTTP-n kérdezi a runnert (a runner saját portot nyit). Új hálózati felület, a konténerből a hostra kell látni.
2. A `~/.claude` mappát felcsatoljuk az api konténerbe, és ott vizsgáljuk. Ezt az ADR 0002 éppen kerülni akarja.
3. **A runner periodikusan lefuttatja a `claude auth status` parancsot, és az eredményt a heartbeattel együtt a DB-be írja; az api csak a DB-t olvassa.**

## Döntés
A 3. opció.
- Tábla: `runner_heartbeat`, MVP-ben egyetlen sorral (`id = 'default'`, upsert). Mezők: `id`, `pid`, `version`, `started_at`, `last_seen_at`, `claude_auth jsonb null`.
- A `last_seen_at` értékét a DB `now()` adja (nem a runner órája), és az api is a DB `now()`-jához hasonlít, így nincs óraeltérés-probléma.
- A runner 5 másodpercenként ír heartbeatet. Az api 15 másodpercnél régebbi heartbeatet `stale`-nek tekint.
- A runner induláskor és utána 60 másodpercenként futtatja a `claude auth status` parancsot (10 s timeouttal), **`ANTHROPIC_API_KEY` nélküli környezettel**, ugyanazzal a segédfüggvénnyel, amelyet az M3 subscription módja is használni fog (SPEC 7.5).
- Értelmezés: exit 0 és `authMethod` ∈ {`claude.ai`, `oauth_token`} → `ok`. Exit 0, de más `authMethod` → `unsupported_method`. Exit 1 → `not_logged_in`. A bináris nem található, timeout vagy parse-hiba → `error`.
- A DB-be és a `/health` válaszba **csak whitelistelt mezők** kerülnek (`status`, `authMethod`, `loginExpiresAt`, `checkedAt`, `message`). E-mail, szervezet és útvonal (`configDirectory`) nem kerül tárolásra.
- A `/health` hitelesítés nélkül elérhető (Docker healthcheck, login előtti hibakeresés), mert csak állapotkódokat ad vissza. HTTP 200, ha az api és a DB él (az összesített `status` lehet `degraded`), és 503, ha a DB nem érhető el.

## Következmények
- Nincs új hálózati felület a runneren, és a konténernek nem kell látnia a host hitelesítési mappáját.
- A `/health` CLI-állapota legfeljebb kb. 60 másodperccel késhet. Ez elfogadható.
- Az M3 SDK-ja a saját, bundled `claude` binárisát használja. Alapértelmezetten ugyanazt a konfigurációs mappát (`~/.claude`) olvassa, mint a telepített CLI, így a két állapot egyezik. Ha valaki `CLAUDE_CONFIG_DIR`-t állít, eltérhetnek. Ezt az M3-ban kell újra ellenőrizni.
- MVP+ többrunneres üzemhez a táblát `runner_id` kulcsra kell bővíteni (additív migráció).

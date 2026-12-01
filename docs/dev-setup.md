# Indítás és fejlesztői környezet (M0)

Ez a leírás a teljes M0 demó: a `db`, `api`, `web` és `caddy` Docker Compose-ban fut, a runner a hoston (ADR 0002). A böngésző csak a `http://localhost:8080`-at éri el; a többi szolgáltatásnak nincs hostra publikált portja, kivéve a Postgrest a `127.0.0.1:5432`-n (a hoston futó runnernek és a teszteknek).

## 0. Előfeltételek
- Bun (a `package.json` szerinti verzió), Docker Engine Compose v2-vel (WSL alatt a Docker Desktop WSL-integrációja).
- A `claude` CLI telepítve a hoston (előfizetéses mód).
- `bun install` a repó gyökerében.
- A `127.0.0.1:8080` és a `127.0.0.1:5432` legyen szabad (`ss -ltn`).

## 1. A `.env` létrehozása
```sh
cp .env.example .env
chmod 600 .env
```
Töltsd ki (a `.env` soha nem kerül commitba és az image-be sem, lásd `.dockerignore`):
- `POSTGRES_PASSWORD`: csak URL-biztos karakterek, pl. `openssl rand -hex 24`. Ugyanezt írd a `DATABASE_URL` és a `TEST_DATABASE_URL` jelszó-részébe is: a három értéknek mindig egyeznie kell.

  **Figyelem:** a Postgres image a jelszót csak a volume **első létrehozásakor** állítja be. Ha később átírod a `POSTGRES_PASSWORD`-öt, a meglévő adatbázis a régi jelszót várja, és a `bun run db:migrate` ezt írja: `db:migrate failed: authentication failed … (28P01)`. Ilyenkor:
  - ha nincs megőrzendő adat: `docker compose down -v`, majd újraindítás (a volume törlődik, az új jelszóval jön létre);
  - különben állítsd át a jelszót a konténerben (a `\password` kétszer rejtetten kéri, nem kerül a shell historyba), utána a három érték egyezzen:
    ```sh
    docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "\password $POSTGRES_USER"'
    ```
- `SESSION_SECRET` (legalább 32 karakter):
  ```sh
  openssl rand -hex 32
  ```
- `ALLOWED_HOSTS="localhost 127.0.0.1"` (szóközzel elválasztva, idézőjelben). Az api és a Caddy is ezt ellenőrzi (DNS rebinding elleni védelem); más `Host` fejlécre 403 a válasz. Az api a literális loopback IP-ket (`127.0.0.1`, `[::1]`) a listától függetlenül mindig elfogadja (DNS rebinding IP-literált nem tud előállítani), így a compose healthcheck egy csak VPN-es listával is működik. A Caddy viszont csak a listát fogadja el: ha a böngészőben a `http://127.0.0.1:8080` címet is használod, a `127.0.0.1` maradjon a listában.
- `COOKIE_SECURE=false`, amíg nincs HTTPS.

## 2. Az admin jelszó hash-e
Az ajánlott mód a rejtett prompt (a jelszó nem kerül a shell historyba és nem látszik):
```sh
bun run hash-password
```
Kétszer kéri a jelszót, és egy kész sort ír ki: `ADMIN_PASSWORD_HASH="\$argon2id\$…"`. Ezt a sort **változtatás nélkül** másold a `.env`-be (a régi `ADMIN_PASSWORD_HASH=` sor helyére).

A pipe-os forma (`echo jelszo | bun run hash-password`) a shell historyba írhatja a jelszót, ezért kerülendő. Ha mégis pipe kell (pl. szkriptben), így olvasd be:
```sh
read -rs PW && printf '%s' "$PW" | bun run hash-password; unset PW
```

**A `$` karakterek kezelése.** Az argon2 hash `$`-okat tartalmaz, amelyeket a Bun `.env` betöltője és a Compose is változóként fejtene ki. A kiírt `"\$…"` forma mindkettőnél változatlanul adja vissza a hash-t: a Bun-oldalt teszt igazolja (`scripts/hash-password.test.ts`), a Compose-oldalt az M0-T9-ben kézzel ellenőriztük (a konténerben a `process.env.ADMIN_PASSWORD_HASH` ujjlenyomata megegyezett a Bun által betöltött értékével). Figyelem: a `docker compose config` kimenete a `$`-t `$$`-ként írja ki; ez csak a megjelenítés, a konténer a helyes értéket kapja.

Indításkor az api ellenőrzi a hash szerkezetét. Hibás vagy csonka hash esetén nem indul el, és a log csak a változó nevét írja ki: `invalid environment: ADMIN_PASSWORD_HASH`.

## 3. A stack indítása
```sh
docker compose up -d --build --wait
docker compose ps
```
- Az `api` induláskor lefuttatja a migrációt (`pg_advisory_lock`-kal, így a hostról egyszerre futtatott `bun run db:migrate`-tel sem ütközik), majd elindul. Healthy, ha a `/health` 200-at ad.
- A `caddy` a `127.0.0.1:8080`-on figyel: `/api/*` → `api:3001` (az `/api` előtag levágva), minden más → `web`.
- Nyisd meg: `http://localhost:8080`.

## 4. Claude bejelentkezés (a hoston)
```sh
claude auth login      # vagy: claude, majd /login
claude auth status     # 0-s exit code: be vagy jelentkezve
```
A runner előfizetéses módban a hoston bejelentkezett CLI-t használja (`claude.ai` vagy `oauth_token` módszer); az `ANTHROPIC_API_KEY`-t a runner a gyerekfolyamatból eltávolítja.

## 5. A runner indítása (a hoston)
```sh
bun run runner
```
A gyökér `.env`-et használja. 5 másodpercenként heartbeatet ír, 60 másodpercenként lefuttatja a `claude auth status`-t. Leállítás: Ctrl-C vagy `kill <pid>` (a SIGTERM közvetlenül a runnerhez jut).

## 6. Ellenőrzés
- `http://localhost:8080`: bejelentkezés az admin jelszóval, a rendszerállapot-kártya mutatja a DB, a runner és a Claude állapotát.
- `curl -s http://localhost:8080/api/health`: `status: ok`, ha a DB, a runner és a `claudeAuth` is `ok`.
- A runner leállítása után kb. 15 s múlva a heartbeat `stale` lesz, a UI a következő frissítéskor (5 s-onként, így legrosszabb esetben kb. 20 s alatt) „A runner nem fut” állapotot mutat.

## 7. Tesztek valódi DB-vel
```sh
bun run test:db
```
**Figyelem:** a sima `bun test` is lefuttatja a DB-teszteket, ha a `TEST_DATABASE_URL` be van állítva. A Bun a gyökér `.env`-et automatikusan betölti, így kitöltött `.env` mellett ez mindig így van. A DB-tesztek a teszt-adatbázist migrálják és **minden táblát kiürítenek** (`TRUNCATE`). A guard csak `_test` végű, a `DATABASE_URL`-étől eltérő adatbázist fogad el, `database`/`db`/`user`/`options` query paraméter nélkül, és a `DATABASE_URL` adatbázisneve nem végződhet `_test`-re. DB nélküli futtatás: `bun --no-env-file test` (ha a `TEST_DATABASE_URL` a shellben sincs exportálva).
Az `agent_studio_test` adatbázist az init script csak **üres volume** első indításakor hozza létre. Meglévő volume-nál egyszer hozd létre kézzel (az egyszeres idézőjel miatt a változókat a konténer fejti ki):
```sh
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "CREATE DATABASE agent_studio_test"'
```

## 8. Jelszócsere és a sessionök visszavonása
Az új `ADMIN_PASSWORD_HASH` **nem** vonja vissza a meglévő sessionöket (7 napig érvényesek). Jelszócserénél vagy gyanús session esetén:
1. írd át a `.env`-ben a hash-t (és kompromittálódásnál a `SESSION_SECRET`-et is, az minden cookie-t érvénytelenít);
2. töröld a sessionöket:
   ```sh
   docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "DELETE FROM sessions"'
   ```
3. hozd létre újra az api konténert, hogy az új env-et kapja (a `docker compose restart` ezt **nem** teszi meg):
   ```sh
   docker compose up -d api
   ```

## 9. Elérés VPN-ről
Alapértelmezésben csak a `localhost` (SPEC 5.7). VPN-hez a `docker-compose.yml`-ben a caddy portját a VPN-interfész címére kösd (pl. `'10.8.0.2:8080:8080'`, soha ne `0.0.0.0`-ra), és a VPN-es hostnevet vedd fel az `ALLOWED_HOSTS`-ba. Részletek a `Caddyfile` fejlécében. HTTPS mögött `COOKIE_SECURE=true`.

## 10. Leállítás
```sh
docker compose down       # a db volume megmarad
docker compose down -v    # a db volume is törlődik (minden adat elvész)
```

## Fejlesztői mód (hot reload)
```sh
docker compose up -d db
bun run db:migrate
bun run dev               # api: 127.0.0.1:3001, web: 127.0.0.1:3000 (a /api-t proxyzza)
bun run runner            # külön terminálban
```

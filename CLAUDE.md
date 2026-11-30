# AgentStudio – projekt szabályok

Ez a fájl minden agentre vonatkozik. A teljes specifikáció: `SPEC.md` (ez az igazság forrása).

## Stack és parancsok
- Runtime: Bun, TypeScript strict, monorepo (`apps/api`, `apps/runner`, `apps/web`, `packages/db`, `packages/shared`)
- Backend: Hono · DB: PostgreSQL + Drizzle · Frontend: Nuxt 3 + Tailwind CSS (saját komponensek, nincs UI-kit) · Validáció: Zod
- A runner a **hoston** fut (nem konténerben), mert előfizetéses módban a bejelentkezett `claude` CLI-t használja (ADR 0002)
- Telepítés: `bun install`
- Tesztek: `bun test`
- Lint + típusellenőrzés: `bun run lint` és `bun run typecheck`
- Fejlesztői környezet: `docker compose up -d db`, majd `bun run dev` (api + web), külön terminálban `bun run runner`
- Migráció: `bun run db:generate` és `bun run db:migrate`

## "Kész" definíció (minden feladatra)
1. `bun test`, `bun run lint` és `bun run typecheck` hiba nélkül lefut.
2. Az új logikához van teszt.
3. A változás megfelel a feladat elfogadási feltételeinek és a `SPEC.md`-nek.
4. Az állapot a handoffban rögzítve van; a `PROGRESS.md`-t merge-kor az integrator frissíti.

## Munkaszabályok
- Egy feladat = egy branch (`feat/<rövid-név>`) = egy kis, áttekinthető változás. Main-re soha ne commitolj közvetlenül.
- A fő checkout (`/home/richrd/projects/agent-studio`) mindig a `main`-en áll; minden feladat a saját worktree-jében készül: `/home/richrd/projects/agent-studio-wt/<rövid-név>`. A `PROGRESS.md`-t a developer nem szerkeszti, azt az integrator frissíti merge-kor.
- Merge-et a `main`-be **kizárólag az `integrator` agent** végez, és csak akkor, ha a reviewer (és ha érintett, a security-reviewer) `APPROVE`-ot adott, a tesztek pedig zöldek. Remote: `origin` (GitHub). Pusht az integrator végez, és csak a `main`-t, sikeres merge és zöld tesztek után; a feature branchek helyben maradnak. Ha az integrator nem pushol, a `main`-t az orchestrator (fő session) is pusholhatja (emberi döntés, 2026-11-30, `docs/plan/M0.md` 11.), de csak egy sikeres merge után, amelynél az integrator a `main`-en zöld teszteket jelentett, és csak ugyanezekkel a feltételekkel: `git -C /home/richrd/projects/agent-studio fetch origin`, `git -C ... merge-base --is-ancestor origin/main main`, `git -C ... log --oneline origin/main..main` átnézése (csak a jóváhagyott merge-ek), majd `git -C ... push origin main` force nélkül; ha bármelyik nem sikerül, nem pullol és nem rebase-el, hanem szól az embernek. Merge előtt az integrator utolsó review-t végez a végleges diffen (merge-kapu: nincs jóváhagyás utáni kód, nincs tesztgyengítés, titok vagy scope-on kívüli fájl); ez nem helyettesíti a független reviewert. A többi agent nem merge-el és nem pusholhat. Force push és history-átírás senkinek nem megengedett.
- Védett fájlok (`.env*`, `**/migrations/**`, `.github/workflows/**`, `docker-compose*.yml`, `Caddyfile`) változásánál az integrator nem merge-el automatikusan: megáll és szól az embernek.
- A spectől eltérni csak indokolt esetben szabad, és akkor ADR-t kell írni a `docs/decisions/NNNN-cim.md` alá (Kontextus / Döntés / Következmények).
- Ha valami nem egyértelmű, ne találgass: írd a kérdést a handoff fájl "Nyitott kérdések" részébe, vagy kérdezd meg az embert.
- Külső könyvtár API-ját (különösen a `@anthropic-ai/claude-agent-sdk`-t) a hivatalos dokumentációból ellenőrizd, mielőtt kódot írsz rá. Ne memóriából dolgozz.
- Új függőséget csak indoklással vegyél fel (a handoffban jelezd).

## Kódstílus
- Kód, azonosítók, commitok: angolul. UI szövegek: magyarul.
- Commit formátum: `type(scope): leírás` (pl. `feat(runner): add worktree setup`).
- Az SDK-t mindig az `AgentEngine` interfész mögött használd (tesztelhetőség).
- Minden API-bemenetet Zod-dal validálj; a sémák a `packages/shared`-ben vannak.
- Nincs `any`, kivéve indokolt, kommentezett esetben.

## Biztonság
- Titkot (API kulcs, jelszó, `.env` tartalom) soha ne írj logba, tesztbe, fixture-be vagy commitba.
- A `.env*` fájlokat ne olvasd és ne módosítsd, kivéve a `.env.example`-t.
- Ne futtass destruktív parancsot (`rm -rf`, `git reset --hard`, DB drop) a saját worktree-den kívül. Kivétel: az integrator merge után eltávolíthatja a merge-elt branch tiszta worktree-jét (`git worktree remove`, `--force` nélkül).

## Átadás (handoff) agentek között
- Minden agent a munkája végén rövid átadót ír ide: `docs/handoff/<feladat>-<szerep>.md`
  - `## Összefoglaló` · `## Mit csináltam` · `## Nyitott kérdések / kockázatok` · `## Következő lépésnek`
- A reviewer és a security-reviewer handoffja az elején rögzíti az `Átnézett commit: <hash>` sort, az utolsó sora pedig: `VERDICT: APPROVE` vagy `VERDICT: CHANGES_REQUESTED`.
- Az állapot nyilvántartása a `PROGRESS.md`-ben van (mérföldkő, kész feladatok, következő feladat, blokkolók).

# 0003 – "Merge előkészítése" az MVP-ben

**Státusz:** felváltva a 0004-es döntéssel (automatikus integráció)

## Döntés
Az M5 része egy "Merge előkészítése" funkció (SPEC 7.7). Egy csak olvasó beépített agent PR-leírást generál (cím + markdown törzs) a feladat specjéből, a handoffokból és a git logból. A backend determinisztikusan generálja mellé a másolható git / `gh` parancsokat.

## Következmények
- A rendszer továbbra sem pushol és nem merge-el: a végső lépés mindig emberi.
- Új job típus (`merge_prep`) és új mező (`runs.merge_prep`).

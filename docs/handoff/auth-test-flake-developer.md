# auth-test-flake – developer (orchestrator)

## Összefoglaló
Az `apps/api/test/auth.test.ts` „a forged or modified cookie is 401” tesztje időnként 200-at kapott (M0-T3 tester találata). Ok: a teszt a base64 HMAC utolsó adatkarakterét (`length - 2`) cserélte `A`↔`B`-re; ennek a karakternek az alsó bitjei kitöltő bitek, így a dekódolt aláírás néha nem változott.

## Mit csináltam
- A „signature changed” eset most az aláírás közepén (`lastIndexOf('.') + 10`) cserél karaktert, ami mindig valódi bájtot változtat. Kommenttel indokolva.
- Alkalmazáskód nem változott. A teszt 8 egymás utáni futásban 0 hibával ment; lint és typecheck zöld.

## Nyitott kérdések / kockázatok
- Nincs.

## Következő lépésnek
- Rövid review, majd merge a T3-mal egy körben.

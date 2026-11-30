# 0001 – UI: Nuxt 3 + Tailwind CSS

**Státusz:** elfogadva (2026-11-30, a projekt tulajdonosa döntött)

## Kontextus
Két lehetőség volt: Nuxt UI komponenskönyvtár, vagy Tailwind CSS saját komponensekkel.

## Döntés
Nuxt 3 + Tailwind CSS (`@nuxtjs/tailwindcss`), saját, kisméretű komponensekkel az `apps/web/components/ui/` alatt (Button, Input, Textarea, Select, Badge, Card, Modal, Tabs).

## Következmények
- Teljes kontroll a kinézet felett, kevesebb függőség.
- Az alap komponenseket nekünk kell megírni; ezek az M0-ban készülnek el.
- Ikonokhoz egy könnyű csomag (pl. `@nuxt/icon`) használható.

// https://nuxt.com/docs/3.x/api/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2026-11-30',
  // SPA mode (SPEC 3.): the app is served as static files by `nuxi generate`.
  ssr: false,
  telemetry: false,
  // Picks up ./assets/css/tailwind.css and ./tailwind.config.ts by default.
  modules: ['@nuxtjs/tailwindcss'],
  // Loopback only (SPEC 5.7, same as the api's default). Under WSL, nuxi would otherwise bind
  // to all interfaces, exposing the /api dev proxy. Override locally (`--host`) if needed.
  devServer: { host: '127.0.0.1' },
  app: {
    head: {
      htmlAttrs: { lang: 'hu' },
      title: 'AgentStudio',
    },
  },
  typescript: {
    // Extends the generated .nuxt/tsconfig.json (paths are relative to .nuxt).
    tsConfig: {
      compilerOptions: { noUncheckedIndexedAccess: true },
      // `bun test` files are checked by tsconfig.test.json with Bun types instead.
      exclude: ['../test'],
    },
  },
  nitro: {
    // Dev-only proxy (ADR 0007): `/api/**` -> `http://localhost:3001/**`.
    // Nitro matches by prefix and strips it, so `/api/health` reaches `/health`.
    // The Host header is kept, so the api sees the browser's origin (same-origin CSRF check).
    // In production Caddy does the same routing.
    devProxy: {
      '/api': { target: 'http://localhost:3001' },
    },
  },
});

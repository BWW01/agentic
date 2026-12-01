<script setup lang="ts">
import { useRoute } from '#imports';
import { cn } from '~/utils/cn';
import { isNavItemActive, navItems } from '~/utils/navigation';

const route = useRoute();
</script>

<template>
  <div class="flex min-h-screen flex-col bg-slate-50 text-slate-900">
    <header class="flex h-14 items-center border-b border-slate-200 bg-white px-6">
      <NuxtLink to="/" class="text-lg font-semibold tracking-tight text-slate-900">
        AgentStudio
      </NuxtLink>
    </header>
    <div class="flex flex-1">
      <aside class="w-56 shrink-0 border-r border-slate-200 bg-white">
        <nav aria-label="Fő navigáció" class="p-3">
          <ul class="space-y-1">
            <li v-for="item in navItems" :key="item.to">
              <NuxtLink
                :to="item.to"
                :aria-current="isNavItemActive(item.to, route.path) ? 'page' : undefined"
                :class="
                  cn(
                    'block rounded-md px-3 py-2 text-sm font-medium',
                    isNavItemActive(item.to, route.path)
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-700 hover:bg-slate-100',
                  )
                "
              >
                {{ item.label }}
              </NuxtLink>
            </li>
          </ul>
        </nav>
      </aside>
      <main class="min-w-0 flex-1 p-6">
        <slot />
      </main>
    </div>
  </div>
</template>

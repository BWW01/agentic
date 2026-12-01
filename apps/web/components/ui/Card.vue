<script setup lang="ts">
defineProps<{ title?: string; description?: string }>();

defineSlots<{
  default?: () => unknown;
  header?: () => unknown;
  footer?: () => unknown;
}>();
</script>

<template>
  <section class="rounded-lg border border-slate-200 bg-white shadow-sm">
    <header v-if="$slots.header || title" class="border-b border-slate-200 px-5 py-4">
      <slot name="header">
        <h2 class="text-base font-semibold text-slate-900">{{ title }}</h2>
        <p v-if="description" class="mt-1 text-sm text-slate-500">{{ description }}</p>
      </slot>
    </header>
    <div class="px-5 py-4">
      <slot />
    </div>
    <footer v-if="$slots.footer" class="border-t border-slate-200 px-5 py-3">
      <slot name="footer" />
    </footer>
  </section>
</template>

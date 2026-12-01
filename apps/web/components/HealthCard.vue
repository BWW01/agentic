<script setup lang="ts">
import { computed } from 'vue';
import { useHealth } from '~/composables/useHealth';
import { healthErrorView, splitCodeSpans, toHealthView } from '~/utils/health-view';

const { data, error, loading } = useHealth();

const view = computed(() => (data.value ? toHealthView(data.value) : null));
const failure = computed(() => (error.value ? healthErrorView(error.value) : null));
const overall = computed(() => failure.value?.overall ?? view.value?.overall ?? null);
</script>

<template>
  <UiCard>
    <template #header>
      <div class="flex items-center justify-between gap-3">
        <h2 class="text-base font-semibold text-slate-900">Rendszerállapot</h2>
        <UiBadge v-if="overall" :tone="overall.tone">{{ overall.text }}</UiBadge>
      </div>
    </template>
    <p v-if="loading && !view" class="text-sm text-slate-500">Betöltés…</p>
    <p v-if="failure" role="alert" class="mb-3 text-sm text-red-700">
      <template v-for="(segment, i) in splitCodeSpans(failure.message)" :key="i">
        <code v-if="segment.code" class="rounded bg-red-50 px-1 font-mono">{{ segment.text }}</code>
        <template v-else>{{ segment.text }}</template>
      </template>
    </p>
    <ul v-if="view" class="divide-y divide-slate-100">
      <li v-for="row in view.rows" :key="row.key" class="py-3 first:pt-0 last:pb-0">
        <div class="flex items-center justify-between gap-3">
          <span class="text-sm font-medium text-slate-700">{{ row.label }}</span>
          <UiBadge :tone="row.badge.tone">{{ row.badge.text }}</UiBadge>
        </div>
        <p v-if="row.detail" class="mt-1 text-xs text-slate-500">{{ row.detail }}</p>
        <p v-if="row.hint" class="mt-1 text-sm text-slate-700">
          <template v-for="(segment, i) in splitCodeSpans(row.hint)" :key="i">
            <code v-if="segment.code" class="rounded bg-slate-100 px-1 font-mono text-xs">{{
              segment.text
            }}</code>
            <template v-else>{{ segment.text }}</template>
          </template>
        </p>
      </li>
    </ul>
  </UiCard>
</template>

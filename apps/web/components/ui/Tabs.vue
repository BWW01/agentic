<script setup lang="ts">
import { computed, nextTick, useId } from 'vue';
import { cn } from '~/utils/cn';
import { nextTabIndex, resolveActiveTabId, type TabItem } from '~/utils/tabs';

const props = defineProps<{
  tabs: TabItem[];
  /** Accessible name of the tab list. */
  label: string;
}>();

const model = defineModel<string>();

defineSlots<{ default?: (props: { tab: TabItem }) => unknown }>();

const baseId = useId();

const activeId = computed(() => resolveActiveTabId(props.tabs, model.value));
const activeTab = computed(() => props.tabs.find((tab) => tab.id === activeId.value) ?? null);

const tabId = (tab: TabItem) => `${baseId}-tab-${tab.id}`;
const panelId = (tab: TabItem) => `${baseId}-panel-${tab.id}`;

function select(tab: TabItem) {
  if (!tab.disabled) model.value = tab.id;
}

async function onKeydown(event: KeyboardEvent, index: number) {
  const next = nextTabIndex(props.tabs, index, event.key);
  const tab = next === null ? undefined : props.tabs[next];
  if (next === null || tab === undefined) return;
  event.preventDefault();
  select(tab);
  await nextTick();
  document.getElementById(tabId(tab))?.focus();
}
</script>

<template>
  <div>
    <div role="tablist" :aria-label="label" class="flex gap-1 border-b border-slate-200">
      <button
        v-for="(tab, index) in tabs"
        :id="tabId(tab)"
        :key="tab.id"
        type="button"
        role="tab"
        :aria-selected="tab.id === activeId"
        :aria-controls="panelId(tab)"
        :tabindex="tab.id === activeId ? 0 : -1"
        :disabled="tab.disabled"
        :class="
          cn(
            '-mb-px border-b-2 px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
            'disabled:cursor-not-allowed disabled:opacity-50',
            tab.id === activeId
              ? 'border-indigo-600 text-indigo-700'
              : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-800',
          )
        "
        @click="select(tab)"
        @keydown="onKeydown($event, index)"
      >
        {{ tab.label }}
      </button>
    </div>
    <div
      v-if="activeTab"
      :id="panelId(activeTab)"
      role="tabpanel"
      :aria-labelledby="tabId(activeTab)"
      tabindex="0"
      class="pt-4 focus-visible:outline-none"
    >
      <slot :tab="activeTab" />
    </div>
  </div>
</template>

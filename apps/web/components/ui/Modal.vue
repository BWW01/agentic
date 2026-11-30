<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';

defineProps<{ title: string }>();

const open = defineModel<boolean>('open', { required: true });

const emit = defineEmits<{ close: [] }>();

defineSlots<{ default?: () => unknown; footer?: () => unknown }>();

const titleId = useId();
const panel = ref<HTMLElement | null>(null);
let returnFocusTo: HTMLElement | null = null;
// The backdrop closes the modal only when the press also started on it,
// so dragging a text selection out of the panel does not close it.
let pressStartedOnBackdrop = false;

function close() {
  if (!open.value) return;
  open.value = false;
  emit('close');
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault();
    close();
  }
}

function onBackdropPointerdown(event: PointerEvent) {
  pressStartedOnBackdrop = event.target === event.currentTarget;
}

function onBackdropClick(event: MouseEvent) {
  if (pressStartedOnBackdrop && event.target === event.currentTarget) close();
  pressStartedOnBackdrop = false;
}

watch(
  open,
  async (isOpen) => {
    if (isOpen) {
      returnFocusTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      document.addEventListener('keydown', onKeydown);
      await nextTick();
      panel.value?.focus();
    } else {
      document.removeEventListener('keydown', onKeydown);
      returnFocusTo?.focus();
      returnFocusTo = null;
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown));
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      @pointerdown="onBackdropPointerdown"
      @click="onBackdropClick"
    >
      <div
        ref="panel"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="titleId"
        tabindex="-1"
        class="w-full max-w-lg rounded-lg bg-white shadow-xl focus:outline-none"
      >
        <header class="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <h2 :id="titleId" class="text-base font-semibold text-slate-900">{{ title }}</h2>
          <button
            type="button"
            class="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            aria-label="Bezárás"
            @click="close"
          >
            <span aria-hidden="true">&times;</span>
          </button>
        </header>
        <div class="px-5 py-4">
          <slot />
        </div>
        <footer
          v-if="$slots.footer"
          class="flex justify-end gap-2 border-t border-slate-200 px-5 py-3"
        >
          <slot name="footer" />
        </footer>
      </div>
    </div>
  </Teleport>
</template>

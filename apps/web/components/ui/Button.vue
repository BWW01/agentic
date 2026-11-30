<script setup lang="ts">
import { computed } from 'vue';
import { buttonClasses, type ButtonSize, type ButtonVariant } from '~/utils/variants';

const props = withDefaults(
  defineProps<{
    variant?: ButtonVariant;
    size?: ButtonSize;
    type?: 'button' | 'submit' | 'reset';
    disabled?: boolean;
    loading?: boolean;
    block?: boolean;
  }>(),
  { variant: 'primary', size: 'md', type: 'button', disabled: false, loading: false, block: false },
);

const emit = defineEmits<{ click: [event: MouseEvent] }>();

const inactive = computed(() => props.disabled || props.loading);
const classes = computed(() =>
  buttonClasses({ variant: props.variant, size: props.size, block: props.block }),
);

function onClick(event: MouseEvent) {
  if (!inactive.value) emit('click', event);
}
</script>

<template>
  <button
    :type="type"
    :class="classes"
    :disabled="inactive"
    :aria-busy="loading || undefined"
    @click="onClick"
  >
    <span
      v-if="loading"
      class="size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
      aria-hidden="true"
    />
    <slot />
  </button>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';
import { cn } from '~/utils/cn';
import { fieldMessage } from '~/utils/field';
import { fieldClasses } from '~/utils/variants';

const props = withDefaults(
  defineProps<{
    label?: string;
    id?: string;
    name?: string;
    placeholder?: string;
    rows?: number;
    monospace?: boolean;
    disabled?: boolean;
    required?: boolean;
    error?: string | null;
    hint?: string | null;
  }>(),
  { rows: 4, monospace: false, disabled: false, required: false, error: null, hint: null },
);

// Undeclared attributes and listeners (aria-label, maxlength, @blur, ...) belong on the control,
// not on the wrapper div.
defineOptions({ inheritAttrs: false });

const model = defineModel<string>({ default: '' });

const autoId = useId();
const controlId = computed(() => props.id ?? autoId);
const message = computed(() =>
  fieldMessage(controlId.value, { error: props.error, hint: props.hint }),
);
</script>

<template>
  <div class="space-y-1">
    <label v-if="label" :for="controlId" class="block text-sm font-medium text-slate-700">
      {{ label }}
    </label>
    <textarea
      v-bind="$attrs"
      :id="controlId"
      v-model="model"
      :name="name"
      :rows="rows"
      :placeholder="placeholder"
      :disabled="disabled"
      :required="required"
      :aria-invalid="error ? true : undefined"
      :aria-describedby="message?.id"
      :class="cn(fieldClasses(Boolean(error)), monospace && 'font-mono')"
    />
    <p
      v-if="message"
      :id="message.id"
      :class="message.isError ? 'text-sm text-red-600' : 'text-sm text-slate-500'"
    >
      {{ message.text }}
    </p>
  </div>
</template>

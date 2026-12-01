<script setup lang="ts">
import { computed, useId, useTemplateRef } from 'vue';
import { fieldMessage } from '~/utils/field';
import { fieldClasses } from '~/utils/variants';

const props = withDefaults(
  defineProps<{
    label?: string;
    type?: 'text' | 'password' | 'email' | 'search' | 'url' | 'number';
    id?: string;
    name?: string;
    placeholder?: string;
    autocomplete?: string;
    disabled?: boolean;
    required?: boolean;
    error?: string | null;
    hint?: string | null;
  }>(),
  { type: 'text', disabled: false, required: false, error: null, hint: null },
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

const inputEl = useTemplateRef<HTMLInputElement>('control');
defineExpose({ focus: () => inputEl.value?.focus() });
</script>

<template>
  <div class="space-y-1">
    <label v-if="label" :for="controlId" class="block text-sm font-medium text-slate-700">
      {{ label }}
    </label>
    <input
      v-bind="$attrs"
      :id="controlId"
      ref="control"
      v-model="model"
      :type="type"
      :name="name"
      :placeholder="placeholder"
      :autocomplete="autocomplete"
      :disabled="disabled"
      :required="required"
      :aria-invalid="error ? true : undefined"
      :aria-describedby="message?.id"
      :class="fieldClasses(Boolean(error))"
    />
    <!-- An error is announced as it appears (inserted with role="alert"); a hint is not. -->
    <p
      v-if="message"
      :id="message.id"
      :role="message.isError ? 'alert' : undefined"
      :class="message.isError ? 'text-sm text-red-600' : 'text-sm text-slate-500'"
    >
      {{ message.text }}
    </p>
  </div>
</template>

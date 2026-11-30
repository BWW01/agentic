<script setup lang="ts">
import { computed, useId } from 'vue';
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
    <input
      :id="controlId"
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
    <p
      v-if="message"
      :id="message.id"
      :class="message.isError ? 'text-sm text-red-600' : 'text-sm text-slate-500'"
    >
      {{ message.text }}
    </p>
  </div>
</template>

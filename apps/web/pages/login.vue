<script setup lang="ts">
import { definePageMeta } from '#imports';
import { nextTick, ref, useTemplateRef } from 'vue';
import { useAuth } from '~/composables/useAuth';
import { SERVER_UNREACHABLE_MESSAGE } from '~/utils/auth';
import { createLoginSubmit } from '~/utils/login-form';

definePageMeta({ layout: false });

const { login, unreachable } = useAuth();

// Kept only in this ref while the form is open: never stored, logged or put in the URL.
const password = ref('');
const error = ref<string | null>(null);
const submitting = ref(false);
const passwordField = useTemplateRef<{ focus: () => void }>('password-field');

const onSubmit = createLoginSubmit(
  { password, error, submitting },
  { login, afterRender: nextTick, focusPassword: () => passwordField.value?.focus() },
);
</script>

<template>
  <div class="flex min-h-screen items-center justify-center bg-slate-50 px-4">
    <UiCard class="w-full max-w-sm">
      <template #header>
        <h1 class="text-lg font-semibold text-slate-900">AgentStudio</h1>
        <p class="mt-1 text-sm text-slate-500">Jelentkezz be az admin jelszóval.</p>
      </template>
      <p
        v-if="unreachable"
        role="alert"
        class="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800"
      >
        {{ SERVER_UNREACHABLE_MESSAGE }}
      </p>
      <form class="space-y-4" novalidate @submit.prevent="onSubmit">
        <UiInput
          id="password"
          ref="password-field"
          v-model="password"
          label="Jelszó"
          type="password"
          name="password"
          autocomplete="current-password"
          maxlength="1024"
          required
          :disabled="submitting"
          :error="error"
        />
        <UiButton type="submit" block :loading="submitting">Bejelentkezés</UiButton>
      </form>
    </UiCard>
  </div>
</template>

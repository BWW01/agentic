<script setup lang="ts">
import { definePageMeta } from '#imports';
import { ref } from 'vue';
import { useAuth } from '~/composables/useAuth';
import { loginErrorMessage } from '~/utils/auth';

definePageMeta({ layout: false });

const { login } = useAuth();

// Kept only in this ref while the form is open: never stored, logged or put in the URL.
const password = ref('');
const error = ref<string | null>(null);
const submitting = ref(false);

async function onSubmit() {
  if (submitting.value) return;
  if (password.value === '') {
    error.value = 'Add meg a jelszót.';
    return;
  }
  submitting.value = true;
  error.value = null;
  try {
    await login(password.value);
  } catch (err) {
    error.value = loginErrorMessage(err);
  } finally {
    password.value = '';
    submitting.value = false;
  }
}
</script>

<template>
  <div class="flex min-h-screen items-center justify-center bg-slate-50 px-4">
    <UiCard class="w-full max-w-sm">
      <template #header>
        <h1 class="text-lg font-semibold text-slate-900">AgentStudio</h1>
        <p class="mt-1 text-sm text-slate-500">Jelentkezz be az admin jelszóval.</p>
      </template>
      <form class="space-y-4" novalidate @submit.prevent="onSubmit">
        <UiInput
          id="password"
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

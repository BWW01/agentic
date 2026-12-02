import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ApiError, CLIENT_ERROR_CODES } from '../utils/api-client';
import { createLoginSubmit, EMPTY_PASSWORD_MESSAGE } from '../utils/login-form';

/** A form with plain `{ value }` refs; `events` records the order of renders and focus calls. */
function form(login: (password: string) => Promise<void>, password = 'fake-login-pw') {
  const events: string[] = [];
  const state = {
    password: { value: password },
    error: { value: null as string | null },
    submitting: { value: false },
  };
  const submit = createLoginSubmit(state, {
    login: async (pw) => {
      events.push(`login:${state.submitting.value ? 'disabled' : 'enabled'}`);
      await login(pw);
    },
    afterRender: async () =>
      void events.push(`render:${state.submitting.value ? 'disabled' : 'enabled'}`),
    focusPassword: () => void events.push('focus'),
  });
  return { state, submit, events };
}

const fail = (error: unknown) => async () => {
  throw error;
};

describe('createLoginSubmit', () => {
  test('a wrong password: message set, password emptied, focus back on the enabled field', async () => {
    const { state, submit, events } = form(
      fail(new ApiError({ status: 401, code: 'INVALID_CREDENTIALS', message: 'm' })),
    );
    await submit();
    expect(state.error.value).toBe('Hibás jelszó');
    expect(state.password.value).toBe('');
    expect(state.submitting.value).toBe(false);
    expect(events).toEqual(['login:disabled', 'render:enabled', 'focus']);
  });

  test('a network failure says the server is unreachable and refocuses', async () => {
    const { state, submit, events } = form(
      fail(new ApiError({ status: 0, code: CLIENT_ERROR_CODES.network, message: 'm' })),
    );
    await submit();
    expect(state.error.value).toBe('A szerver nem érhető el. Próbáld újra később.');
    expect(events.at(-1)).toBe('focus');
  });

  test('a successful login neither sets an error nor moves the focus', async () => {
    const seen: string[] = [];
    const { state, submit, events } = form(async (pw) => void seen.push(pw));
    await submit();
    expect(seen).toEqual(['fake-login-pw']);
    expect(state.error.value).toBeNull();
    expect(state.password.value).toBe('');
    expect(events).toEqual(['login:disabled']);
  });

  test('an empty password is not sent; the message is re-inserted and the field focused', async () => {
    let calls = 0;
    const { state, submit, events } = form(async () => void calls++, '');
    state.error.value = EMPTY_PASSWORD_MESSAGE;
    await submit();
    expect(calls).toBe(0);
    expect(state.error.value).toBe(EMPTY_PASSWORD_MESSAGE);
    expect(events).toEqual(['render:enabled', 'render:enabled', 'focus']);
  });

  test('a second submit while one is pending is ignored', async () => {
    let release: () => void = () => undefined;
    let calls = 0;
    const { submit } = form(() => {
      calls++;
      return new Promise<void>((resolve) => (release = resolve));
    });
    const first = submit();
    await submit();
    release();
    await first;
    expect(calls).toBe(1);
  });
});

describe('login page accessibility wiring (static: no DOM test setup yet)', () => {
  const read = (path: string) => readFileSync(join(import.meta.dir, '..', path), 'utf8');

  test('a field error is announced and the field can be focused', () => {
    const input = read('components/ui/Input.vue');
    expect(input).toContain(`:role="message.isError ? 'alert' : undefined"`);
    expect(input).toContain('defineExpose({ focus:');
  });

  test('the login page refocuses through the field and shows the unreachable notice', () => {
    const page = read('pages/login.vue');
    expect(page).toContain('ref="password-field"');
    expect(page).toContain('createLoginSubmit(');
    expect(page).toMatch(/v-if="unreachable"\s+role="alert"/);
    expect(page).toContain('SERVER_UNREACHABLE_MESSAGE');
  });
});

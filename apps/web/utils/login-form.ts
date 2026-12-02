// Pure helpers only: this directory is unit-tested with `bun test`, so no Nuxt or Vue imports.
import { loginErrorMessage } from './auth';

/** A Vue `ref` as far as this helper is concerned. */
export interface ValueRef<T> {
  value: T;
}

export interface LoginFormState {
  /** Kept only here while the form is open: never stored, logged or put in the URL. */
  password: ValueRef<string>;
  error: ValueRef<string | null>;
  submitting: ValueRef<boolean>;
}

export interface LoginFormDeps {
  /** Resolves after a successful login (and navigation); rejects with the api error. */
  login(password: string): Promise<void>;
  /** Resolves once the DOM reflects the state (Vue `nextTick`): the field is enabled again. */
  afterRender(): Promise<void>;
  /** Moves the focus to the password field. */
  focusPassword(): void;
}

export const EMPTY_PASSWORD_MESSAGE = 'Add meg a jelszót.';

/**
 * The login form's submit handler. The field is disabled while submitting, which drops the
 * focus to `<body>`; after a failed attempt the focus goes back to the (emptied) password
 * field, and the error text is announced by the field's `role="alert"` message.
 */
export function createLoginSubmit(state: LoginFormState, deps: LoginFormDeps) {
  const refocus = async () => {
    await deps.afterRender();
    deps.focusPassword();
  };
  return async function submit(): Promise<void> {
    if (state.submitting.value) return;
    if (state.password.value === '') {
      // Removed first, so a repeated empty submit inserts (and announces) the message again.
      state.error.value = null;
      await deps.afterRender();
      state.error.value = EMPTY_PASSWORD_MESSAGE;
      await refocus();
      return;
    }
    state.submitting.value = true;
    state.error.value = null;
    let failed = false;
    try {
      await deps.login(state.password.value);
    } catch (err) {
      failed = true;
      state.error.value = loginErrorMessage(err);
    } finally {
      state.password.value = '';
      state.submitting.value = false;
    }
    if (failed) await refocus();
  };
}

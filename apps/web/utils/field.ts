// Pure helpers only: this directory is unit-tested with `bun test`, so no Nuxt or Vue imports.

export interface FieldMessages {
  error?: string | null;
  hint?: string | null;
}

/**
 * The message shown under a form control: the error replaces the hint.
 * `id` is what `aria-describedby` should point to.
 */
export function fieldMessage(
  controlId: string,
  { error, hint }: FieldMessages,
): { id: string; text: string; isError: boolean } | null {
  if (error) return { id: `${controlId}-error`, text: error, isError: true };
  if (hint) return { id: `${controlId}-hint`, text: hint, isError: false };
  return null;
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

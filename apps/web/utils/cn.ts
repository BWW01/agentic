// Pure helpers only: this directory is unit-tested with `bun test`, so no Nuxt or Vue imports.

export type ClassValue = string | false | null | undefined | ClassValue[] | Record<string, unknown>;

/**
 * Joins class names: strings are kept, arrays are flattened, and object keys are kept
 * when their value is truthy. Duplicates and extra whitespace are removed, first occurrence wins.
 */
export function cn(...inputs: ClassValue[]): string {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string) => {
    for (const token of raw.split(/\s+/)) {
      if (token !== '' && !seen.has(token)) {
        seen.add(token);
        out.push(token);
      }
    }
  };
  const visit = (value: ClassValue) => {
    if (!value) return;
    if (typeof value === 'string') push(value);
    else if (Array.isArray(value)) value.forEach(visit);
    else for (const [key, on] of Object.entries(value)) if (on) push(key);
  };
  inputs.forEach(visit);
  return out.join(' ');
}

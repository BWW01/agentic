// Pure helpers only: this directory is unit-tested with `bun test`, so no Nuxt or Vue imports.

export interface TabItem {
  id: string;
  label: string;
  disabled?: boolean;
}

/** The selected tab id, or the first enabled tab when `id` is missing, unknown or disabled. */
export function resolveActiveTabId(
  tabs: readonly TabItem[],
  id: string | undefined,
): string | null {
  const match = tabs.find((tab) => tab.id === id && !tab.disabled);
  return (match ?? tabs.find((tab) => !tab.disabled))?.id ?? null;
}

/**
 * Keyboard navigation of a horizontal tablist (WAI-ARIA tabs pattern):
 * ArrowRight/ArrowLeft move to the next/previous enabled tab and wrap around,
 * Home/End jump to the first/last enabled tab. Returns the new index,
 * or null when the key is not a navigation key or there is nowhere to go.
 */
export function nextTabIndex(
  tabs: readonly Pick<TabItem, 'disabled'>[],
  current: number,
  key: string,
): number | null {
  const count = tabs.length;
  const enabled = (index: number) => {
    const tab = tabs[index];
    return tab !== undefined && !tab.disabled;
  };
  const scan = (start: number, step: 1 | -1): number | null => {
    for (let i = 0; i < count; i++) {
      const index = (((start + step * i) % count) + count) % count;
      if (enabled(index)) return index;
    }
    return null;
  };
  if (count === 0) return null;
  switch (key) {
    case 'ArrowRight':
      return scan(current + 1, 1);
    case 'ArrowLeft':
      return scan(current - 1, -1);
    case 'Home':
      return scan(0, 1);
    case 'End':
      return scan(count - 1, -1);
    default:
      return null;
  }
}

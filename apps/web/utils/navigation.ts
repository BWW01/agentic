// Pure helpers only: this directory is unit-tested with `bun test`, so no Nuxt or Vue imports.

export interface NavItem {
  to: string;
  label: string;
}

/** Sidebar entries. Only pages that exist may be listed (a unit test checks `pages/`). */
export const navItems: readonly NavItem[] = [
  { to: '/', label: 'Áttekintés' },
  { to: '/settings', label: 'Beállítások' },
];

/** Whether a nav entry is the current page: `/` only matches exactly, others also match sub-paths. */
export function isNavItemActive(itemPath: string, currentPath: string): boolean {
  if (itemPath === '/') return currentPath === '/';
  return currentPath === itemPath || currentPath.startsWith(`${itemPath}/`);
}

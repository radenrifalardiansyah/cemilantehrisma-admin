// Status lipat sidebar jendela (mode desktop) per pengguna di localStorage; kunci terpisah dari geometri jendela.
// Semua akses penyimpanan dibungkus try/catch (storage diblokir/penuh/rusak = abaikan, bawaan tidak terlipat).

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export const sidebarCollapsedKey = (username: string) => `ui-window-sidebar-collapsed:${username}`;

function defaultStorage(): StorageLike | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

export function readSidebarCollapsed(username: string, storage: StorageLike | null = defaultStorage()): boolean {
  if (!username) return false;
  try { return storage?.getItem(sidebarCollapsedKey(username)) === '1'; } catch { return false; }
}

export function writeSidebarCollapsed(username: string, collapsed: boolean, storage: StorageLike | null = defaultStorage()): void {
  if (!username) return;
  try { storage?.setItem(sidebarCollapsedKey(username), collapsed ? '1' : '0'); } catch { /* abaikan */ }
}

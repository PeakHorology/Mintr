/**
 * Keeps a locked folder open when the desktop app's page crashes and reloads itself.
 *
 * Unlocking a folder only lasts while the page runs. Heavy designs can run the page out of
 * memory; the desktop app then reloads it and every locked folder asked for its password again
 * in the middle of work. While a folder is open, its password is also held by the desktop app
 * itself (in memory, never on disk), and handed back once after a crash reload. Locking the
 * folder, or any normal start, clears it. The browser version has nothing to carry it in.
 */

type FolderUnlockBridge = {
  keepFolderUnlock?: (folderId: string, password: string) => void;
  dropFolderUnlock?: (folderId: string) => void;
  takeFolderUnlocks?: () => unknown;
};

function bridge(): FolderUnlockBridge | null {
  if (typeof window === "undefined") return null;
  return (window as Window & { peakcadWindow?: FolderUnlockBridge }).peakcadWindow ?? null;
}

export function carryFolderUnlock(folderId: string, password: string) {
  if (!folderId || !password) return;
  try {
    bridge()?.keepFolderUnlock?.(folderId, password);
  } catch {
    // Without it, a crash asks for the password again, as it always did.
  }
}

export function dropFolderUnlock(folderId: string) {
  try {
    bridge()?.dropFolderUnlock?.(folderId);
  } catch {
    // Nothing was carried.
  }
}

/** Folders that were open when the page crashed, as folder id → password. Empty otherwise. */
export function takeCarriedFolderUnlocks(): Record<string, string> {
  try {
    return carriedUnlocksFrom(bridge()?.takeFolderUnlocks?.());
  } catch {
    return {};
  }
}

export function carriedUnlocksFrom(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const carried: Record<string, string> = {};
  for (const [folderId, password] of Object.entries(value as Record<string, unknown>)) {
    if (folderId && typeof password === "string" && password) carried[folderId] = password;
  }
  return carried;
}

/** Only folders that still exist and are still locked open again. */
export function restorableFolderUnlocks(
  carried: Record<string, string>,
  folders: readonly { id: string; passwordLock?: unknown }[],
): Array<{ folderId: string; password: string }> {
  return folders
    .filter((folder) => folder.passwordLock && typeof carried[folder.id] === "string")
    .map((folder) => ({ folderId: folder.id, password: carried[folder.id] }));
}

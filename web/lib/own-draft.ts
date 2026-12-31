// The unsent form of /create/own, kept in this tab so that Back or a reload does not lose the pasted text.
// It names its teacher: on a shared computer the next one must not see it.
const KEY = "mugalim_own_questions";

export type OwnDraft = { title: string; language: string; gradeLevel: string; text: string };

/** False when the browser could not keep it (storage full or blocked). */
export function saveOwnDraft(owner: string, draft: OwnDraft): boolean {
  try { window.sessionStorage.setItem(KEY, JSON.stringify({ ...draft, owner })); return true; } catch { return false; }
}

export function readOwnDraft(owner: string): OwnDraft | null {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(KEY) || "null");
    return owner && value?.owner === owner && ["title", "language", "gradeLevel", "text"].every(key => typeof value[key] === "string") ? value : null;
  } catch { return null; }
}

export function clearOwnDraft() {
  try { window.sessionStorage.removeItem(KEY); } catch { /* blocked */ }
}

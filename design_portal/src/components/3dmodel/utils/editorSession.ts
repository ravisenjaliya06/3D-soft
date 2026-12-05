import { MeshObjectData } from '../sceneCreator/interface';
import { store } from '../store';
import { clearHistory, flushPendingHistory } from '../store/historySlice';
import { parseDesignIdsFromPathname } from './routeIds';

/**
 * Small helpers for the design editor session:
 * - knows when the saved design has finished loading,
 * - tells whether there are changes that are not saved yet (and lets the UI listen),
 * - keeps a local draft of unsaved work so a closed tab or lost connection loses nothing,
 * - tells whether a key press happened while the user is typing in a field.
 */

let sceneLoaded = false;
let savedHistoryTop: unknown = undefined;
let leavingOnPurpose = false;
let draftRestored = false;
let loadTimer: ReturnType<typeof setTimeout> | null = null;

const historyTop = () => {
  const past = store.getState().history.past;
  return past[past.length - 1];
};

/* ---------- listeners (for the "unsaved" dot) ---------- */

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function subscribeUnsaved(listener: () => void) {
  listeners.add(listener);
  const unsubscribeStore = store.subscribe(listener);
  return () => {
    listeners.delete(listener);
    unsubscribeStore();
  };
}

/* ---------- load / save ---------- */

/** Call when a design starts loading. */
export function beginSceneLoad() {
  sceneLoaded = false;
  leavingOnPurpose = false;
  draftRestored = false;
  if (loadTimer) clearTimeout(loadTimer);
  emit();
}

/**
 * Call when the design has been built in the scene.
 * Loading itself is not an edit, so the undo list starts empty and the
 * design counts as saved (unless a local draft was restored). A short wait
 * lets late texture updates finish.
 */
export function markSceneLoaded(options?: { restoredDraft?: boolean }) {
  if (loadTimer) clearTimeout(loadTimer);
  loadTimer = setTimeout(() => {
    store.dispatch(flushPendingHistory());
    store.dispatch(clearHistory());
    savedHistoryTop = undefined;
    draftRestored = !!options?.restoredDraft;
    sceneLoaded = true;
    startDraftWatch();
    emit();
  }, 800);
}

/** Call after a successful save. `oldVersionId` is the version the draft was kept under. */
export function markSaved(oldVersionId?: string) {
  store.dispatch(flushPendingHistory());
  savedHistoryTop = historyTop();
  draftRestored = false;
  const { designId } = currentIds();
  if (designId) discardDraft(designId, oldVersionId);
  emit();
}

export function hasUnsavedChanges() {
  if (!sceneLoaded || leavingOnPurpose) return false;
  return draftRestored || historyTop() !== savedHistoryTop;
}

/** Call right before a page change the app makes on purpose (no warning). */
export function allowLeaving() {
  leavingOnPurpose = true;
}

/* ---------- local draft (autosave) ---------- */

const DRAFT_PREFIX = 'phinx-draft:';
const DRAFT_DELAY_MS = 1500;

interface Draft {
  savedAt: number;
  objects: MeshObjectData[];
}

const currentIds = () =>
  typeof window === 'undefined'
    ? { designId: undefined, versionId: undefined }
    : parseDesignIdsFromPathname(window.location.pathname);

const draftKey = (designId: string, versionId?: string) =>
  `${DRAFT_PREFIX}${designId}:${versionId || 'new'}`;

/** Same order as the save request: each top item, then its parts. */
function orderedObjects(): MeshObjectData[] {
  const objects = store.getState().data.objects as MeshObjectData[];
  const ids = new Set(objects.map((o) => o.id));
  const out: MeshObjectData[] = [];
  const seen = new Set<string>();
  const addChildren = (parentId: string) => {
    if (seen.has(parentId)) return;
    seen.add(parentId);
    objects
      .filter((o) => o.parent === parentId)
      .forEach((child) => {
        out.push({ ...child, isMain: false });
        addChildren(child.id);
      });
  };
  objects
    .filter((o) => !o.parent || !ids.has(o.parent))
    .forEach((root) => {
      out.push({ ...root, isMain: root.type !== 'wall' && root.type !== 'floor' });
      addChildren(root.id);
    });
  return out;
}

export function readDraft(designId: string, versionId?: string): Draft | null {
  try {
    const raw = localStorage.getItem(draftKey(designId, versionId));
    if (!raw) return null;
    const draft = JSON.parse(raw) as Draft;
    return Array.isArray(draft?.objects) && draft.objects.length ? draft : null;
  } catch {
    return null;
  }
}

export function discardDraft(designId: string, versionId?: string) {
  try {
    localStorage.removeItem(draftKey(designId, versionId));
  } catch {
    /* storage not available */
  }
}

let draftTimer: ReturnType<typeof setTimeout> | null = null;

function writeDraftSoon() {
  if (draftTimer) clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    const { designId, versionId } = currentIds();
    if (!designId || !sceneLoaded) return;
    if (!hasUnsavedChanges()) {
      discardDraft(designId, versionId);
      return;
    }
    try {
      const draft: Draft = { savedAt: Date.now(), objects: orderedObjects() };
      localStorage.setItem(draftKey(designId, versionId), JSON.stringify(draft));
    } catch {
      /* storage full or blocked: the leave warning still protects the work */
    }
  }, DRAFT_DELAY_MS);
}

// Watch edits (undo history changes) and keep the draft up to date.
// Started lazily: the store module imports this file, so it is not ready at import time.
let draftWatchStarted = false;
function startDraftWatch() {
  if (draftWatchStarted || typeof window === 'undefined') return;
  draftWatchStarted = true;
  let lastTop: unknown = historyTop();
  store.subscribe(() => {
    const top = historyTop();
    if (top === lastTop) return;
    lastTop = top;
    writeDraftSoon();
  });
}

/* ---------- keyboard ---------- */

/** True when the key press came from a text field, so editor shortcuts must not run. */
export function isTypingTarget(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

/* ---------- copy shortcut ---------- */

/** Window event the editor's floating "Copy" button listens to (sent by Ctrl+D). */
export const COPY_SELECTED_EVENT = 'phinx:copy-selected';

/** Asks the floating item toolbar to copy the selected item. Returns false when nothing is selected. */
export function requestCopySelected() {
  const event = new Event(COPY_SELECTED_EVENT, { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

/** Asks the sidebar to open the material popup for the selected item. */
export const CHANGE_MATERIAL_EVENT = 'phinx:change-material';

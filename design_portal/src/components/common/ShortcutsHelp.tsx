import { SHOW_GUIDE_EVENT } from '@/components/3dmodel/design/Onboarding';
import { isTypingTarget } from '@/components/3dmodel/utils/editorSession';
import { useCallback, useEffect, useState } from 'react';
import { LuKeyboard, LuX } from 'react-icons/lu';
import styles from './ShortcutsHelp.module.css';
import { useExclusivePopup } from './useExclusivePopup';

const SHORTCUTS: { keys: string[]; label: string }[] = [
  { keys: ['Ctrl', 'S'], label: 'Save design' },
  { keys: ['Ctrl', 'Z'], label: 'Undo' },
  { keys: ['Ctrl', 'Y'], label: 'Redo (or Ctrl + Shift + Z)' },
  { keys: ['Delete'], label: 'Delete selected item (or Backspace)' },
  { keys: ['Esc'], label: 'Deselect / cancel' },
  { keys: ['Arrows'], label: 'Move cabinets picked with Shift+click' },
  { keys: ['Ctrl', 'G'], label: 'Move mode' },
  { keys: ['Ctrl', 'E'], label: 'Rotate mode' },
  { keys: ['Ctrl', 'Shift', 'S'], label: 'Scale mode' },
  { keys: ['Ctrl', 'D'], label: 'Copy selected item' },
  { keys: ['Ctrl', 'Shift', 'D'], label: 'Screenshot' },
  { keys: ['?'], label: 'Show / hide this list' },
];

const MOUSE: { keys: string; label: string }[] = [
  { keys: 'Double-click', label: 'Select an item' },
  { keys: 'Shift + click', label: 'Select several cabinets' },
  { keys: 'Left drag', label: 'Rotate the view' },
  { keys: 'Right drag', label: 'Move the view' },
  { keys: 'Scroll', label: 'Zoom' },
];

/** Keyboard shortcut list for the design editor: a small button, or press "?". */
export default function ShortcutsHelp() {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  useExclusivePopup('shortcuts', open, close);
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;
      if (event.key === '?') {
        event.preventDefault();
        setOpen((v) => !v);
      } else if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const keyName = (k: string) => (isMac && k === 'Ctrl' ? '⌘' : k);

  return (
    <>
      <button
        type="button"
        className={styles.trigger}
        onClick={() => setOpen((v) => !v)}
        title="Keyboard shortcuts (?)"
        aria-label="Keyboard shortcuts"
        aria-expanded={open}
      >
        <LuKeyboard aria-hidden="true" />
      </button>

      {open && (
        <div
          className={styles.panel}
          role="dialog"
          aria-label="Keyboard shortcuts"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className={styles.head}>
            <div>
              <span className={styles.eyebrow}>Quick help</span>
              <h3>Keyboard shortcuts</h3>
            </div>
            <button
              type="button"
              className={styles.close}
              onClick={() => setOpen(false)}
              aria-label="Close"
            >
              <LuX aria-hidden="true" />
            </button>
          </div>

          <ul className={styles.list}>
            {SHORTCUTS.map((s) => (
              <li key={s.label}>
                <span className={styles.keys}>
                  {s.keys.map((k) => (
                    <kbd key={k}>{keyName(k)}</kbd>
                  ))}
                </span>
                <span className={styles.label}>{s.label}</span>
              </li>
            ))}
          </ul>

          <button
            type="button"
            className={styles.guide}
            onClick={() => {
              setOpen(false);
              window.dispatchEvent(new Event(SHOW_GUIDE_EVENT));
            }}
          >
            Show getting started guide
          </button>

          <span className={styles.section}>Mouse</span>
          <ul className={styles.list}>
            {MOUSE.map((m) => (
              <li key={m.label}>
                <span className={styles.keys}>
                  <kbd>{m.keys}</kbd>
                </span>
                <span className={styles.label}>{m.label}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

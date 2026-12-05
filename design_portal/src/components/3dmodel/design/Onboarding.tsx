import { useCallback, useEffect, useState } from 'react';
import styles from './Onboarding.module.css';

const SEEN_KEY = 'phinx-onboarding-seen';
export const SHOW_GUIDE_EVENT = 'phinx:show-guide';

const STEPS = [
  {
    title: 'Add furniture',
    text: 'Open Furniture on the left. Click an item, or drag a cabinet and drop it on the floor. Use ★ to keep favourites.',
  },
  {
    title: 'Select and change',
    text: 'Double-click an item to select it, then set its size and material on the right. Right-click for more actions.',
  },
  {
    title: 'Arrange',
    text: 'Use Move to see gaps to walls and cabinets. Shift+click picks several cabinets; arrow keys move them. Ctrl+Z undoes.',
  },
  {
    title: 'Save and quote',
    text: 'Ctrl+S saves this version; the version menu can save a new one. Estimate gives the price, cut list and quotation.',
  },
];

/** A short guide shown the first time the editor is opened. */
export default function Onboarding() {
  const [step, setStep] = useState<number | null>(null);

  const close = useCallback(() => {
    setStep(null);
    try {
      localStorage.setItem(SEEN_KEY, '1');
    } catch {
      // Storage blocked: the guide will show again next time.
    }
  }, []);

  useEffect(() => {
    try {
      if (!localStorage.getItem(SEEN_KEY)) setStep(0);
    } catch {
      // Storage blocked: don't nag on every visit.
    }
    const show = () => setStep(0);
    window.addEventListener(SHOW_GUIDE_EVENT, show);
    return () => window.removeEventListener(SHOW_GUIDE_EVENT, show);
  }, []);

  useEffect(() => {
    if (step === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [step, close]);

  if (step === null) return null;
  const last = step === STEPS.length - 1;

  return (
    <div
      className={styles.card}
      role="dialog"
      aria-label="Getting started"
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <span className={styles.count}>
        Getting started · {step + 1} of {STEPS.length}
      </span>
      <h3>{STEPS[step].title}</h3>
      <p>{STEPS[step].text}</p>
      <div className={styles.actions}>
        <button type="button" className={styles.skip} onClick={close}>
          Skip
        </button>
        {step > 0 && (
          <button type="button" className={styles.skip} onClick={() => setStep(step - 1)}>
            Back
          </button>
        )}
        <button
          type="button"
          className={styles.next}
          onClick={() => (last ? close() : setStep(step + 1))}
        >
          {last ? 'Start designing' : 'Next'}
        </button>
      </div>
    </div>
  );
}

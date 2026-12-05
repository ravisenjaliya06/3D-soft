import { useEffect } from 'react';

const EVENT = 'phinx:popup-open';

/** Only one of these popups can be open: opening one closes the others. */
export function useExclusivePopup(id: string, open: boolean, close: () => void) {
  useEffect(() => {
    const onOtherOpen = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== id) close();
    };
    window.addEventListener(EVENT, onOtherOpen);
    return () => window.removeEventListener(EVENT, onOtherOpen);
  }, [id, close]);

  useEffect(() => {
    if (open) window.dispatchEvent(new CustomEvent(EVENT, { detail: id }));
  }, [id, open]);
}

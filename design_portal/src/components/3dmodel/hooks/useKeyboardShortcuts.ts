import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { UnknownAction } from 'redux';
import { redoAction, undoAction } from '../store/historySlice';
import { selectIsLatestVersion } from '../store/selectors';
import { isTypingTarget } from '../utils/editorSession';

export const useKeyboardShortcuts = () => {
  /**
   * Undo: Ctrl/⌘ + Z. Redo: Ctrl/⌘ + Y or Ctrl/⌘ + Shift + Z.
   * Skipped while typing in a field (the field keeps its own undo)
   * and on older versions, where the Undo/Redo buttons are off too.
   */

  const dispatch = useDispatch();
  const isLatestVersion = useSelector(selectIsLatestVersion);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (isTypingTarget(event.target) || !isLatestVersion) return;

      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        dispatch(undoAction() as unknown as UnknownAction);
      } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
        event.preventDefault();
        dispatch(redoAction() as unknown as UnknownAction);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [dispatch, isLatestVersion]);
};

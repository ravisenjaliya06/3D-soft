import { notify } from '@/components/common/notify';
import { useExclusivePopup } from '@/components/common/useExclusivePopup';
import { useCallback, useEffect, useState } from 'react';
import { LuCopy, LuEye, LuEyeOff, LuPalette, LuRotateCw, LuTrash2 } from 'react-icons/lu';
import * as THREE from 'three';
import { FLOOR_PLAN_TYPES, OBJECT_TYPES, PART_TYPES } from '../sceneCreator/interface';
import { deleteObject } from '../sceneCreator/utils';
import { store } from '../store';
import { updateObject } from '../store/dataSlice';
import { CHANGE_MATERIAL_EVENT, requestCopySelected } from '../utils/editorSession';
import { setHidden } from '../utils/hiddenItems';
import styles from './ContextMenu.module.css';

const MENU_WIDTH = 210;
const MENU_HEIGHT = 240;
const CLICK_TOLERANCE = 5; // px; a longer right-drag moves the view instead

interface MenuState {
  x: number;
  y: number;
  object: THREE.Mesh;
  isPart: boolean;
}

/** Right-click menu on an item in the 3D view. */
export default function ContextMenu({ design3D, canEdit }: { design3D: any; canEdit: boolean }) {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [hidden, setHiddenItems] = useState<THREE.Object3D[]>([]);

  // Undo and reload rebuild the scene, which brings hidden items back.
  useEffect(
    () =>
      store.subscribe(() =>
        setHiddenItems((list) => {
          const left = list.filter((o) => o.parent && o.userData.userHidden);
          return left.length === list.length ? list : left;
        })
      ),
    []
  );

  const showAll = () => {
    hidden.forEach((object) => setHidden(object, false));
    setHiddenItems([]);
  };
  const close = useCallback(() => setMenu(null), []);
  useExclusivePopup('context', menu !== null, close);

  useEffect(() => {
    const canvas: HTMLCanvasElement | undefined = design3D?.renderer?.domElement;
    if (!canvas) return;
    let start: { x: number; y: number } | null = null;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 2) start = { x: e.clientX, y: e.clientY };
    };
    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      const dragged =
        !!start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > CLICK_TOLERANCE;
      start = null;
      // Controls are off while an item is being moved or placed.
      if (dragged || !canEdit || design3D.controls?.enabled === false) return;
      if (store.getState().data.isWallDrawingActive) return;

      const object: THREE.Mesh | null = design3D.selector?.selectForContextMenu() ?? null;
      const type = object?.userData?.type;
      const unsupported = [
        ...Object.values(FLOOR_PLAN_TYPES),
        PART_TYPES.L_SHAPE_OBJECT,
        PART_TYPES.U_SHAPE_OBJECT,
      ] as string[];
      if (!object || unsupported.includes(type)) {
        setMenu(null);
        return;
      }
      setMenu({
        x: Math.min(e.clientX, window.innerWidth - MENU_WIDTH - 8),
        y: Math.min(e.clientY, window.innerHeight - MENU_HEIGHT - 8),
        object,
        isPart: !!store.getState().data.selectedChildObject,
      });
    };

    canvas.addEventListener('pointerdown', onPointerDown, true);
    canvas.addEventListener('contextmenu', onContextMenu);
    return () => {
      canvas.removeEventListener('pointerdown', onPointerDown, true);
      canvas.removeEventListener('contextmenu', onContextMenu);
    };
  }, [design3D, canEdit]);

  // Any other click, scroll, key press or window change closes the menu.
  useEffect(() => {
    if (!menu) return;
    const onOutside = (e: Event) => {
      if ((e.target as Element | null)?.closest?.(`.${styles.menu}`)) return;
      close();
    };
    window.addEventListener('pointerdown', onOutside, true);
    window.addEventListener('wheel', onOutside, true);
    window.addEventListener('keydown', close);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', onOutside, true);
      window.removeEventListener('wheel', onOutside, true);
      window.removeEventListener('keydown', close);
      window.removeEventListener('resize', close);
    };
  }, [menu, close]);

  const hiddenBar = hidden.length > 0 && (
    <button type="button" className={styles.hiddenBar} onClick={showAll}>
      <LuEye aria-hidden="true" /> {hidden.length} hidden · Show all
    </button>
  );

  if (!menu) return hiddenBar || null;

  const run = (action: () => void) => () => {
    close();
    action();
  };

  const rotate = () => {
    const { object } = menu;
    object.rotation.y = (object.rotation.y + Math.PI / 2) % (Math.PI * 2);
    object.updateMatrixWorld(true);
    design3D.selector?.refreshSelectionOutline();
    store.dispatch(
      updateObject({
        id: object.userData.objectId,
        rotation: { x: object.rotation.x, y: object.rotation.y, z: object.rotation.z },
      })
    );
  };

  const remove = () => {
    deleteObject();
    notify('Item deleted. Press Ctrl+Z to undo.', 'success');
  };

  const hide = () => {
    const { object } = menu;
    design3D.selector?.deselect();
    setHidden(object, true);
    setHiddenItems((list) => [...list, object]);
  };

  const isModel = menu.object.userData.type === OBJECT_TYPES.MODEL;

  return (
    <>
      {hiddenBar}
      <div
        className={styles.menu}
        style={{ left: menu.x, top: menu.y, width: MENU_WIDTH }}
        role="menu"
        onContextMenu={(e) => e.preventDefault()}
      >
        <button type="button" role="menuitem" onClick={run(() => requestCopySelected())}>
          <LuCopy aria-hidden="true" /> Duplicate <kbd>Ctrl D</kbd>
        </button>
        <button type="button" role="menuitem" onClick={run(rotate)}>
          <LuRotateCw aria-hidden="true" /> Rotate 90°
        </button>
        {!isModel && (
          <button
            type="button"
            role="menuitem"
            onClick={run(() => window.dispatchEvent(new Event(CHANGE_MATERIAL_EVENT)))}
          >
            <LuPalette aria-hidden="true" /> Change material
          </button>
        )}
        <button type="button" role="menuitem" onClick={run(hide)}>
          <LuEyeOff aria-hidden="true" /> Hide
        </button>
        <button type="button" role="menuitem" className={styles.danger} onClick={run(remove)}>
          <LuTrash2 aria-hidden="true" /> {menu.isPart ? 'Delete part' : 'Delete'} <kbd>Del</kbd>
        </button>
      </div>
    </>
  );
}

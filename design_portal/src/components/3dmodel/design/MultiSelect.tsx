import { notify } from '@/components/common/notify';
import { useCallback, useEffect, useRef, useState } from 'react';
import { LuTrash2, LuX } from 'react-icons/lu';
import * as THREE from 'three';
import { OBJECT_TYPES } from '../sceneCreator/interface';
import { deleteObject } from '../sceneCreator/utils';
import { store } from '../store';
import { setobjectSelected, updateObject } from '../store/dataSlice';
import { beginHistoryTransaction, endHistoryTransaction } from '../store/historySlice';
import { isTypingTarget } from '../utils/editorSession';
import { createLineObjects } from '../utils/outlineHelpers';
import styles from './MultiSelect.module.css';

const CLICK_TOLERANCE = 5; // px; a longer drag moves the view instead
const STEP = 0.01; // m (10 mm) per arrow press
const BIG_STEP = 0.1; // with Shift

interface Picked {
  mesh: THREE.Mesh;
  outline: THREE.Object3D;
}

const outlineFor = (mesh: THREE.Mesh) => {
  mesh.updateWorldMatrix(true, true);
  const outline = createLineObjects(mesh, 0xf59e0b);
  outline.name = `multi_outline-${mesh.userData.objectId}`;
  return outline;
};

/**
 * Shift+click picks several cabinets; they can then be nudged with the arrow keys
 * or deleted together. Each action is a single undo step.
 */
export default function MultiSelect({ design3D, canEdit }: { design3D: any; canEdit: boolean }) {
  const picked = useRef(new Map<string, Picked>());
  const [count, setCount] = useState(0);

  const clear = useCallback(() => {
    picked.current.forEach(({ outline }) => outline.removeFromParent());
    picked.current.clear();
    setCount(0);
  }, []);

  useEffect(() => {
    const canvas: HTMLCanvasElement | undefined = design3D?.renderer?.domElement;
    if (!canvas || !canEdit) return;
    let start: { x: number; y: number } | null = null;

    const toggle = (mesh: THREE.Mesh | null | undefined) => {
      if (!mesh || mesh.userData.type !== OBJECT_TYPES.CUPBOARD) return;
      const id = mesh.userData.objectId;
      const existing = picked.current.get(id);
      if (existing) {
        existing.outline.removeFromParent();
        picked.current.delete(id);
      } else {
        const outline = outlineFor(mesh);
        design3D.scene.add(outline);
        picked.current.set(id, { mesh, outline });
      }
      setCount(picked.current.size);
    };

    const onPointerDown = (e: PointerEvent) => {
      start = e.button === 0 && e.shiftKey ? { x: e.clientX, y: e.clientY } : null;
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > CLICK_TOLERANCE) return;
      start = null;
      if (design3D.controls?.enabled === false) return; // an item is being moved or placed

      const hovered = design3D.selector?.getHoveredCabinet();
      // A cabinet that was already selected on its own joins the group.
      const single = design3D.selector?.getSelectedMainObject();
      if (single) {
        design3D.selector.deselect();
        toggle(single);
        if (hovered?.userData.objectId === single.userData.objectId) return;
      }
      toggle(hovered);
    };

    canvas.addEventListener('pointerdown', onPointerDown, true);
    canvas.addEventListener('pointerup', onPointerUp);
    return () => {
      canvas.removeEventListener('pointerdown', onPointerDown, true);
      canvas.removeEventListener('pointerup', onPointerUp);
      clear();
    };
  }, [design3D, canEdit, clear]);

  // A normal selection, an undo or a reload of the scene ends the group.
  useEffect(
    () =>
      store.subscribe(() => {
        if (!picked.current.size) return;
        const { data, history } = store.getState();
        const stale = Array.from(picked.current.values()).some(({ mesh }) => !mesh.parent);
        if (history.isApplying || (!deleting.current && (data.selectedObject || stale))) clear();
      }),
    [clear]
  );

  const deleting = useRef(false);

  const removeAll = useCallback(() => {
    const ids = Array.from(picked.current.keys());
    clear();
    deleting.current = true;
    store.dispatch(beginHistoryTransaction());
    try {
      ids.forEach((id) => {
        store.dispatch(setobjectSelected(id));
        deleteObject();
      });
      store.dispatch(setobjectSelected(null));
    } finally {
      store.dispatch(endHistoryTransaction());
      deleting.current = false;
    }
    notify(`${ids.length} items deleted. Press Ctrl+Z to undo.`, 'success');
  }, [clear]);

  const nudge = useCallback(
    (key: string, distance: number) => {
      // Arrows follow the view: "up" is away from the camera, kept to the room's axes.
      const forward = design3D.camera.getWorldDirection(new THREE.Vector3());
      if (Math.abs(forward.x) > Math.abs(forward.z)) forward.set(Math.sign(forward.x), 0, 0);
      else forward.set(0, 0, Math.sign(forward.z) || -1);
      const right = new THREE.Vector3(-forward.z, 0, forward.x);
      const move = {
        ArrowUp: forward,
        ArrowDown: forward.clone().negate(),
        ArrowRight: right,
        ArrowLeft: right.clone().negate(),
      }[key]!.multiplyScalar(distance);

      store.dispatch(beginHistoryTransaction());
      try {
        picked.current.forEach((item, id) => {
          const { mesh } = item;
          mesh.position.add(move);
          item.outline.position.add(move);
          store.dispatch(
            updateObject({
              id,
              position: { x: mesh.position.x, y: mesh.position.y, z: mesh.position.z },
            })
          );
        });
      } finally {
        store.dispatch(endHistoryTransaction());
      }
    },
    [design3D]
  );

  useEffect(() => {
    if (!count) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || e.ctrlKey || e.metaKey) return;
      if (e.key === 'Escape') {
        clear();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        removeAll();
      } else if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        nudge(e.key, e.shiftKey ? BIG_STEP : STEP);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [count, clear, removeAll, nudge]);

  if (!count) return null;

  return (
    <div className={styles.bar} role="status">
      <strong>{count} selected</strong>
      <span>Arrows move 10 mm (Shift: 100 mm)</span>
      <button type="button" className={styles.danger} onClick={removeAll}>
        <LuTrash2 aria-hidden="true" /> Delete
      </button>
      <button type="button" onClick={clear} aria-label="Clear selection" title="Esc">
        <LuX aria-hidden="true" />
      </button>
    </div>
  );
}

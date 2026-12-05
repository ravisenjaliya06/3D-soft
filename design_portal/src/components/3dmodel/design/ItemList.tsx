import { useExclusivePopup } from '@/components/common/useExclusivePopup';
import { useCallback, useEffect, useState } from 'react';
import { LuList, LuX } from 'react-icons/lu';
import { useSelector } from 'react-redux';
import * as THREE from 'three';
import { FLOOR_PLAN_TYPES } from '../sceneCreator/interface';
import { formatEnumLabel } from '../sceneCreator/utils';
import { RootState } from '../store';
import { isTypingTarget } from '../utils/editorSession';
import {
  DISPLAY_UNITS,
  DisplayUnit,
  formatSize,
  getDisplayUnit,
  setDisplayUnit,
} from '../utils/units';
import styles from './ItemList.module.css';

/** Outer size; a box item keeps its own width and depth when turned. */
const sizeOf = (scene: THREE.Scene | undefined, id: string, unit: DisplayUnit) => {
  let found: THREE.Object3D | undefined;
  scene?.traverse((node) => {
    if (!found && node.userData?.objectId === id) found = node;
  });
  if (!found) return '';
  const geometry = (found as THREE.Mesh).geometry;
  let size: number[];
  if (geometry instanceof THREE.BoxGeometry) {
    const p = geometry.parameters;
    // Geometry units differ between item kinds; the world scale turns them into metres.
    const scale = found.getWorldScale(new THREE.Vector3());
    size = [p.width * scale.x * 1000, p.height * scale.y * 1000, p.depth * scale.z * 1000];
  } else {
    const v = new THREE.Box3().setFromObject(found).getSize(new THREE.Vector3());
    size = [v.x * 1000, v.y * 1000, v.z * 1000];
  }
  return formatSize(size, unit);
};

/** Everything standing in the room; clicking a row selects it. */
export default function ItemList({ design3D }: { design3D: any }) {
  const [open, setOpen] = useState(false);
  const [unit, setUnit] = useState<DisplayUnit>('mm');
  useEffect(() => setUnit(getDisplayUnit()), []);
  const close = useCallback(() => setOpen(false), []);
  useExclusivePopup('items', open, close);
  const objects = useSelector((state: RootState) => state.data.objects);
  const selected = useSelector((state: RootState) => state.data.selectedObject);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isTypingTarget(e.target)) setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const ids = new Set(objects.map((o) => o.id));
  const items = open
    ? objects.filter(
        (o) =>
          (!o.parent || !ids.has(o.parent)) &&
          !(Object.values(FLOOR_PLAN_TYPES) as string[]).includes(o.type)
      )
    : [];

  return (
    <>
      <button
        type="button"
        className={styles.trigger}
        onClick={() => setOpen((v) => !v)}
        title="Items in this design"
        aria-expanded={open}
      >
        <LuList aria-hidden="true" />
        <span>Items</span>
      </button>

      {open && (
        <div
          className={styles.panel}
          role="dialog"
          aria-label="Items in this design"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <div className={styles.head}>
            <h3>Items ({items.length})</h3>
            <select
              value={unit}
              aria-label="Show sizes in"
              title="Show sizes in"
              onChange={(e) => {
                const next = e.target.value as DisplayUnit;
                setUnit(next);
                setDisplayUnit(next);
              }}
            >
              {DISPLAY_UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
            <button type="button" onClick={close} aria-label="Close">
              <LuX aria-hidden="true" />
            </button>
          </div>
          {items.length === 0 ? (
            <p className={styles.empty}>Nothing in the room yet.</p>
          ) : (
            <ul>
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={item.id === selected ? styles.active : undefined}
                    onClick={() => design3D?.selector?.selectById(item.id)}
                  >
                    <strong>{formatEnumLabel(item.name || item.type)}</strong>
                    <span>{sizeOf(design3D?.scene, item.id, unit)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );
}

import React, { useEffect, useState } from 'react';
import { LuDoorOpen, LuSquare, LuTrash2 } from 'react-icons/lu';
import { SidebarContainer } from '../panelDesign/components/Sidebars';
import styles from '../panelDesign/panelDesign.module.css';
import { FLOOR_PLAN_TYPES } from '../sceneCreator/interface';
import { freeOffset, STANDARD_OPENINGS, WallOpening } from '../sceneCreator/openings';
import { SyncManager } from '../sceneCreator/syncState';
import { FEET_CHANGE } from './constants';
import { TwoDSidebarProps } from './interface';
import { useWallAdjustment } from './walls/useWallAdjustment';

export const TwoDSidebar: React.FC<TwoDSidebarProps> = ({
  object,
  pos,
  onDragStart,
  pointMode,
  onPointModeChange,
}) => {
  const { adjustWallLength } = useWallAdjustment();
  const [sizeIndex, setSizeIndex] = useState(0);
  const selectedWall = object && object.type === FLOOR_PLAN_TYPES.WALL ? object : null;

  // Wall-specific state (Feet and MM)
  const [wallLengthFt, setWallLengthFt] = useState(
    selectedWall ? (selectedWall.dimensions.width / FEET_CHANGE).toFixed(2) : ''
  );
  const [wallLengthMm, setWallLengthMm] = useState(
    selectedWall ? (selectedWall.dimensions.width * 10).toFixed(2) : ''
  );

  useEffect(() => {
    if (selectedWall) {
      setWallLengthFt((selectedWall.dimensions.width / FEET_CHANGE).toFixed(2));
      setWallLengthMm((selectedWall.dimensions.width * 10).toFixed(2));
    } else {
      setWallLengthFt('');
      setWallLengthMm('');
    }
  }, [selectedWall]);

  const handleWallLengthChangeFt = () => {
    if (!selectedWall) return;
    const val = parseFloat(wallLengthFt);
    if (!isNaN(val) && val > 0) {
      const newLengthInCm = val * FEET_CHANGE;
      adjustWallLength(selectedWall.id, newLengthInCm);
    } else {
      setWallLengthFt((selectedWall.dimensions.width / FEET_CHANGE).toFixed(2));
      setWallLengthMm((selectedWall.dimensions.width * 10).toFixed(2));
    }
  };

  const handleWallLengthChangeMm = () => {
    if (!selectedWall) return;
    const val = parseFloat(wallLengthMm);
    if (!isNaN(val) && val > 0) {
      const newLengthInCm = val / 10;
      adjustWallLength(selectedWall.id, newLengthInCm);
    } else {
      setWallLengthFt((selectedWall.dimensions.width / FEET_CHANGE).toFixed(2));
      setWallLengthMm((selectedWall.dimensions.width * 10).toFixed(2));
    }
  };

  const openings = selectedWall?.openings ?? [];
  const wallLengthMmNow = selectedWall ? selectedWall.dimensions.width * 10 : 0;
  // The sync manager updates the saved data and the 3D wall together.
  const setOpenings = (next: WallOpening[]) =>
    selectedWall && new SyncManager({ ...selectedWall, openings: next }).syncData();

  const addOpening = () => {
    const size = STANDARD_OPENINGS[sizeIndex];
    if (!selectedWall || size.width > wallLengthMmNow - 100) return;
    setOpenings([
      ...openings,
      {
        ...size,
        id: crypto.randomUUID(),
        offset: freeOffset(wallLengthMmNow, openings),
      },
    ]);
  };

  const moveOpening = (id: string, offset: number) => {
    if (isNaN(offset)) return;
    setOpenings(openings.map((o) => (o.id === id ? { ...o, offset: Math.round(offset) } : o)));
  };

  return (
    <SidebarContainer title="Wall Properties" pos={pos} onDragStart={onDragStart}>
      <div className={styles.sidebarSection}>
        <div className={styles.sidebarTitle}>Dimensions</div>
        {selectedWall ? (
          <>
            <div className={`${styles.sidebarRow} ${styles.wallRow}`}>
              <span className={styles.wallLabel}>Length (ft):</span>
              <div className={styles.wallField}>
                <input
                  type="text"
                  value={wallLengthFt}
                  onChange={(e) => {
                    const val = e.target.value;
                    setWallLengthFt(val);
                    const parsed = parseFloat(val);
                    if (!isNaN(parsed)) {
                      setWallLengthMm((parsed * FEET_CHANGE * 10).toFixed(2));
                    } else {
                      setWallLengthMm('');
                    }
                  }}
                  onBlur={handleWallLengthChangeFt}
                  onKeyDown={(e) => e.key === 'Enter' && handleWallLengthChangeFt()}
                  className={styles.wallInput}
                />
                <span className={styles.wallUnit}>FT</span>
              </div>
            </div>
            <div className={`${styles.sidebarRow} ${styles.wallRow}`}>
              <span className={styles.wallLabel}>Length (mm):</span>
              <div className={styles.wallField}>
                <input
                  type="text"
                  value={wallLengthMm}
                  onChange={(e) => {
                    const val = e.target.value;
                    setWallLengthMm(val);
                    const parsed = parseFloat(val);
                    if (!isNaN(parsed)) {
                      setWallLengthFt((parsed / 10 / FEET_CHANGE).toFixed(2));
                    } else {
                      setWallLengthFt('');
                    }
                  }}
                  onBlur={handleWallLengthChangeMm}
                  onKeyDown={(e) => e.key === 'Enter' && handleWallLengthChangeMm()}
                  className={styles.wallInput}
                />
                <span className={styles.wallUnit}>MM</span>
              </div>
            </div>
          </>
        ) : (
          <div className={styles.wallEmpty}>Select a wall to edit dimensions.</div>
        )}
      </div>
      {selectedWall && (
        <div className={styles.sidebarSection}>
          <div className={styles.sidebarTitle}>Doors and windows</div>
          <div className={styles.openingAdd}>
            <select
              value={sizeIndex}
              onChange={(e) => setSizeIndex(Number(e.target.value))}
              className={styles.wallInput}
              aria-label="Door or window size"
            >
              {STANDARD_OPENINGS.map((size, i) => (
                <option key={size.label} value={i}>
                  {size.label}
                </option>
              ))}
            </select>
            <button type="button" className={styles.openingAddButton} onClick={addOpening}>
              Add
            </button>
          </div>
          {openings.map((o) => (
            <div key={o.id} className={styles.openingRow}>
              {o.kind === 'door' ? (
                <LuDoorOpen aria-hidden="true" />
              ) : (
                <LuSquare aria-hidden="true" />
              )}
              <span className={styles.openingName}>{o.label}</span>
              <input
                type="number"
                defaultValue={o.offset}
                key={`${o.id}-${o.offset}`}
                min={0}
                max={Math.round(wallLengthMmNow)}
                step={50}
                onBlur={(e) => moveOpening(o.id, parseFloat(e.target.value))}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                className={styles.wallInput}
                title="Distance of the centre from the wall start (mm)"
                aria-label="Distance from the wall start in mm"
              />
              <button
                type="button"
                className={styles.openingRemove}
                onClick={() => setOpenings(openings.filter((x) => x.id !== o.id))}
                aria-label={`Remove ${o.label}`}
              >
                <LuTrash2 aria-hidden="true" />
              </button>
            </div>
          ))}
          {!openings.length && <div className={styles.wallEmpty}>No door or window yet.</div>}
        </div>
      )}
      <div className={styles.sidebarSection}>
        <div className={styles.sidebarTitle}>Points Selection</div>
        <div className={styles.pointModes} role="radiogroup" aria-label="Points selection">
          {(['internal', 'center', 'external'] as const).map((mode) => (
            <label
              key={mode}
              className={`${styles.pointMode} ${pointMode === mode ? styles.pointModeActive : ''}`}
            >
              <input
                type="radio"
                name="wall-point-mode"
                checked={pointMode === mode}
                onChange={() => onPointModeChange(mode)}
              />
              <span>{mode}</span>
            </label>
          ))}
        </div>
      </div>
    </SidebarContainer>
  );
};

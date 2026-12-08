import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LuCamera, LuLightbulb, LuMoon, LuPanelTop, LuSparkles, LuSun, LuX } from 'react-icons/lu';
import type { CeilingMode } from './falseCeiling';
import * as THREE from 'three';
import type { MeshObjectData } from '../sceneCreator/interface';
import { store } from '../store';
import { buildRenderScene } from './buildRenderScene';
import { createViewer } from './createViewer';
import styles from './RenderView.module.css';

interface Props {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera;
  target: THREE.Vector3;
  onClose: () => void;
}

/** The design with real light and shadows. Only a view: nothing is changed or added. */
export default function RenderView({ scene, camera, target, onClose }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState('');
  const [allOpen, setAllOpen] = useState(false);
  const [hasMovers, setHasMovers] = useState(false);
  const toggleAllRef = useRef<(open: boolean) => void>(() => {});
  const captureRef = useRef<((longSide: number) => Promise<Blob | null>) | null>(null);
  const [saving, setSaving] = useState('');
  const lightRef = useRef<((mode: 'day' | 'night', lampsOn: boolean) => void) | null>(null);
  const [light, setLight] = useState<{ mode: 'day' | 'night'; lampsOn: boolean }>({
    mode: 'day',
    lampsOn: false,
  });
  const changeLight = (next: { mode: 'day' | 'night'; lampsOn: boolean }) => {
    setLight(next);
    lightRef.current?.(next.mode, next.lampsOn);
  };
  const ceilingRef = useRef<((mode: CeilingMode, cove: boolean) => void) | null>(null);
  const [hasCeiling, setHasCeiling] = useState(false);
  const [ceiling, setCeiling] = useState<{ mode: CeilingMode; cove: boolean }>({ mode: 'off', cove: true });
  const changeCeiling = (next: { mode: CeilingMode; cove: boolean }) => {
    setCeiling(next);
    ceilingRef.current?.(next.mode, next.cove);
  };

  const savePhoto = async (label: string, longSide: number) => {
    if (!captureRef.current || saving) return;
    setSaving(label);
    try {
      const blob = await captureRef.current(longSide);
      if (!blob) {
        setProblem('Could not make the photo. Try HD instead.');
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `phinx-render-${label}-${new Date().toISOString().slice(0, 10)}.jpg`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } finally {
      setSaving('');
    }
  };

  // Editor shortcuts (Delete, Ctrl+Z...) must not act on the design behind this view.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      event.stopImmediatePropagation();
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const built = buildRenderScene(scene, store.getState().data.objects as MeshObjectData[]);
    const viewer = createViewer(mount, built.root, {
      position: camera.position,
      target,
      fov: (camera as THREE.PerspectiveCamera).fov,
    });
    if (!viewer) {
      built.dispose();
      setProblem('This computer cannot open the Render View (3D graphics not available).');
      return;
    }
    setHasMovers(viewer.hasMovers);
    toggleAllRef.current = viewer.setAll;
    captureRef.current = viewer.capture;
    lightRef.current = viewer.setLight;
    ceilingRef.current = viewer.setCeiling;
    setHasCeiling(viewer.hasCeiling);

    return () => {
      captureRef.current = null;
      lightRef.current = null;
      ceilingRef.current = null;
      viewer.dispose();
      built.dispose();
    };
  }, [scene, camera, target]);

  return createPortal(
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Render View">
      <div className={styles.canvas} ref={mountRef} />
      {problem && <p className={styles.problem}>{problem}</p>}
      <span className={styles.hint}>
        Click a door or drawer to open · Double click to go closer · Drag to rotate · Scroll to zoom
      </span>
      {hasMovers && (
        <button
          type="button"
          className={styles.openAll}
          onClick={() => {
            toggleAllRef.current(!allOpen);
            setAllOpen(!allOpen);
          }}
        >
          {allOpen ? 'Close all' : 'Open all'}
        </button>
      )}
      {!problem && (
        <div className={styles.light} role="group" aria-label="Light">
          {(
            [
              ['day', 'Day', LuSun],
              ['night', 'Night', LuMoon],
            ] as const
          ).map(([mode, label, Icon]) => (
            <button
              key={mode}
              type="button"
              aria-pressed={light.mode === mode}
              className={light.mode === mode ? styles.on : ''}
              // At night the room needs its lamps, so they come on with it.
              onClick={() => changeLight({ mode, lampsOn: mode === 'night' ? true : light.lampsOn })}
            >
              <Icon aria-hidden="true" /> {label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={light.lampsOn}
            className={light.lampsOn ? styles.on : ''}
            onClick={() => changeLight({ ...light, lampsOn: !light.lampsOn })}
          >
            <LuLightbulb aria-hidden="true" /> Ceiling light
          </button>
          {hasCeiling && (
            <>
              <span className={styles.divider} aria-hidden="true" />
              {(
                [
                  ['off', 'No ceiling'],
                  ['plain', 'Ceiling'],
                  ['false', 'False ceiling'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={ceiling.mode === mode}
                  className={ceiling.mode === mode ? styles.on : ''}
                  onClick={() => changeCeiling({ ...ceiling, mode })}
                >
                  {mode === 'false' && <LuPanelTop aria-hidden="true" />} {label}
                </button>
              ))}
              {ceiling.mode === 'false' && (
                <button
                  type="button"
                  aria-pressed={ceiling.cove}
                  className={ceiling.cove ? styles.on : ''}
                  onClick={() => changeCeiling({ ...ceiling, cove: !ceiling.cove })}
                >
                  <LuSparkles aria-hidden="true" /> Cove light
                </button>
              )}
            </>
          )}
        </div>
      )}
      {!problem && (
        <div className={styles.photo} role="group" aria-label="Save photo">
          <LuCamera aria-hidden="true" />
          <span>Save photo</span>
          {(
            [
              ['HD', 1920],
              ['4K', 3840],
            ] as const
          ).map(([label, side]) => (
            <button
              key={label}
              type="button"
              disabled={!!saving}
              onClick={() => savePhoto(label, side)}
            >
              {saving === label ? 'Saving…' : label}
            </button>
          ))}
        </div>
      )}
      <button type="button" className={styles.close} onClick={onClose} autoFocus>
        <LuX aria-hidden="true" /> Close
      </button>
    </div>,
    document.body
  );
}

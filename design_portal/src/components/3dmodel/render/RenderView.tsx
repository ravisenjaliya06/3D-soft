import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LuX } from 'react-icons/lu';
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

    return () => {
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
      <button type="button" className={styles.close} onClick={onClose} autoFocus>
        <LuX aria-hidden="true" /> Close
      </button>
    </div>,
    document.body
  );
}

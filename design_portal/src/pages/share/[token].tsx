import { createViewer } from '@/components/3dmodel/render/createViewer';
import axios from 'axios';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import styles from './share.module.css';

// A plain client: this page is for people without an account, so no token handling.
const API = `${process.env.NEXT_PUBLIC_PUBLIC_API}/${process.env.NEXT_PUBLIC_APP_VERSION}/design/public/`;

interface Shared {
  title: string;
  company: string;
  total: string;
  expires_at: string;
}

const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

/** Loads the model into the same view as the editor's Render View. */
function startViewer(
  host: HTMLDivElement,
  url: string,
  onDone: (viewer: ReturnType<typeof createViewer>) => void
) {
  let viewer: ReturnType<typeof createViewer> = null;
  let model: THREE.Object3D | null = null;
  let stopped = false;

  const free = () =>
    model?.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      node.geometry.dispose();
      [node.material].flat().forEach((m) => {
        (m as THREE.MeshStandardMaterial).map?.dispose();
        m.dispose();
      });
    });

  new GLTFLoader().load(
    url,
    (gltf) => {
      model = gltf.scene;
      if (stopped) return free();
      viewer = createViewer(host, model);
      onDone(viewer);
    },
    undefined,
    () => !stopped && onDone(null)
  );

  return () => {
    stopped = true;
    viewer?.dispose();
    free();
  };
}

export default function SharedDesign() {
  const token = useRouter().query.token as string | undefined;
  const host = useRef<HTMLDivElement>(null);
  const [design, setDesign] = useState<Shared | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [allOpen, setAllOpen] = useState(false);
  const [viewer, setViewer] = useState<ReturnType<typeof createViewer>>(null);

  useEffect(() => {
    if (!token) return;
    axios
      .get(`${API}${encodeURIComponent(token)}/`)
      .then((res) => setDesign(res.data))
      .catch((err) =>
        setError(
          err?.response?.status === 404
            ? 'This link has expired or was turned off.'
            : 'Could not open the design. Check your connection and try again.'
        )
      );
  }, [token]);

  useEffect(() => {
    if (!design || !token || !host.current) return;
    return startViewer(host.current, `${API}${encodeURIComponent(token)}/model/`, (loaded) => {
      setViewer(loaded);
      setLoading(false);
      if (!loaded) setError('The 3D view could not be loaded. Reload the page.');
    });
  }, [design, token]);

  return (
    <div className={styles.page}>
      <Head>
        <title>{design ? design.title : 'Shared design'}</title>
        <meta name="robots" content="noindex,nofollow" />
        <meta name="referrer" content="no-referrer" />
      </Head>
      {design && (
        <header className={styles.header}>
          <div>
            {design.company && <span>{design.company}</span>}
            <h1>{design.title}</h1>
          </div>
          <div className={styles.total}>
            <span>Estimated total</span>
            <strong>{money.format(Number(design.total))}</strong>
          </div>
          <a href={`${API}${encodeURIComponent(token!)}/pdf/`}>Download quotation</a>
        </header>
      )}
      <div ref={host} className={styles.viewer} />
      {viewer?.hasMovers && (
        <button
          type="button"
          className={styles.openAll}
          onClick={() => {
            viewer.setAll(!allOpen);
            setAllOpen(!allOpen);
          }}
        >
          {allOpen ? 'Close all' : 'Open all'}
        </button>
      )}
      {(error || loading) && <p className={styles.message}>{error || 'Loading the design…'}</p>}
      {design && !error && (
        <p className={styles.hint}>
          Tap a door or drawer to open · Double click to go closer · Drag to turn · Scroll or pinch
          to zoom
        </p>
      )}
    </div>
  );
}

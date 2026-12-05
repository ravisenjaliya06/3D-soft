import axios from 'axios';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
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

/** Shows the model; returns a function that frees everything. */
function startViewer(host: HTMLDivElement, url: string, onDone: (ok: boolean) => void) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xe7e3dc);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8d8578, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(3, 6, 5);
  scene.add(sun);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 200);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = host;
    renderer.setSize(w, h);
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
  };
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(host);

  new GLTFLoader().load(
    url,
    (gltf) => {
      scene.add(gltf.scene);
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3()).length() || 5;
      controls.target.copy(center);
      camera.position.set(center.x, center.y + size * 0.3, center.z + size * 0.8);
      onDone(true);
    },
    undefined,
    () => onDone(false)
  );

  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
  });

  return () => {
    renderer.setAnimationLoop(null);
    observer.disconnect();
    controls.dispose();
    scene.traverse((node) => {
      if (node instanceof THREE.Mesh) node.geometry.dispose();
    });
    renderer.dispose();
    renderer.domElement.remove();
  };
}

export default function SharedDesign() {
  const token = useRouter().query.token as string | undefined;
  const host = useRef<HTMLDivElement>(null);
  const [design, setDesign] = useState<Shared | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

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
    return startViewer(host.current, `${API}${encodeURIComponent(token)}/model/`, (ok) => {
      setLoading(false);
      if (!ok) setError('The 3D view could not be loaded. Reload the page.');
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
      {(error || loading) && <p className={styles.message}>{error || 'Loading the design…'}</p>}
      {design && !error && (
        <p className={styles.hint}>Drag to turn · Scroll or pinch to zoom · Right-drag to move</p>
      )}
    </div>
  );
}

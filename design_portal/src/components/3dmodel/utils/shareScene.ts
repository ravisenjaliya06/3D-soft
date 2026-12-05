import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { FLOOR_PLAN_TYPES, INVISIBLE_BOXES } from '../sceneCreator/interface';

const ROOM_TYPES = Object.values(FLOOR_PLAN_TYPES) as string[];

const isDesignRoot = (node: THREE.Object3D) =>
  !!node.userData?.objectId ||
  ROOM_TYPES.includes(node.userData?.type) ||
  node.name === 'batch_group' ||
  node.userData?.isBatchGroup === true;

/** Editor-only things: pick boxes, outlines, measuring lines and labels. */
const isEditorOnly = (node: THREE.Object3D) =>
  node.userData?.type === INVISIBLE_BOXES.INVISIBLE_BOX ||
  /outline|dist_group|helper/i.test(node.name) ||
  (node as { isCSS2DObject?: boolean }).isCSS2DObject === true;

const isSeeThrough = (material: THREE.Material | THREE.Material[]) =>
  [material].flat().every((m) => !m.visible || (m.transparent && m.opacity === 0));

/**
 * The room as a GLB for the client link. Only what is seen goes out: the objects'
 * internal data (userData) is removed while exporting, then put back.
 */
export async function exportSceneForShare(scene: THREE.Scene): Promise<Blob> {
  const roots = scene.children.filter(isDesignRoot);
  const restore: (() => void)[] = [];
  const hide: THREE.Object3D[] = [];
  const show: THREE.Object3D[] = [];

  roots.forEach((root) =>
    root.traverse((node) => {
      if (isEditorOnly(node)) hide.push(node);
      else if (node.userData?.userHidden) show.push(node); // "Hide" is only a view aid
    })
  );
  hide.forEach((node) => {
    const { visible } = node;
    node.visible = false;
    restore.push(() => (node.visible = visible));
  });
  show.forEach((node) => {
    node.visible = true;
    restore.push(() => (node.visible = false));
  });
  roots.forEach((root) =>
    root.traverse((node) => {
      const { userData } = node;
      node.userData = {};
      restore.push(() => (node.userData = userData));
    })
  );

  // Cabinet, drawer and door "holder" boxes are see-through in the editor, but the
  // exporter would draw them white. Their parts are children, so only empty the box.
  const nothing = new THREE.BufferGeometry();
  roots.forEach((root) =>
    root.traverse((node) => {
      if (!(node instanceof THREE.Mesh) || !isSeeThrough(node.material)) return;
      const { geometry } = node;
      node.geometry = nothing;
      restore.push(() => (node.geometry = geometry));
    })
  );

  try {
    // The exporter reads everything before its first await, so restoring after is safe.
    const result = await new GLTFExporter().parseAsync(roots, {
      binary: true,
      onlyVisible: true,
      maxTextureSize: 1024,
    });
    return new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' });
  } finally {
    restore.forEach((undo) => undo());
  }
}

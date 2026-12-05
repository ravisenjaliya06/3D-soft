import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { buildRenderScene } from '../render/buildRenderScene';
import type { MeshObjectData } from '../sceneCreator/interface';

/**
 * The room as a GLB for the client link: the same copy the Render View shows, so the only
 * data in it is what that view needs (walls, door and drawer movement).
 */
export async function exportSceneForShare(
  scene: THREE.Scene,
  objects: MeshObjectData[]
): Promise<Blob> {
  // "Hide" is only a view aid, so the client still gets those items.
  const built = buildRenderScene(scene, objects, true);
  try {
    const result = await new GLTFExporter().parseAsync(built.root, {
      binary: true,
      onlyVisible: true,
      maxTextureSize: 1024,
    });
    return new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' });
  } finally {
    built.dispose();
  }
}

import * as THREE from 'three';
import { OBJECT_TYPES } from '../sceneCreator/interface';

/** Items that must not sit inside each other. Platforms and sinks rest on cabinets on purpose. */
const SOLID_ITEM_TYPES: string[] = [OBJECT_TYPES.CUPBOARD, OBJECT_TYPES.MODEL];

/** Touching is fine; only overlaps deeper than this (mm) count. */
const TOLERANCE_MM = 3;

/**
 * Finds pairs of cabinets / 3D models that overlap each other in the room.
 * Returns the item names of each overlapping pair.
 */
export function findOverlappingItems(scene: THREE.Scene): [string, string][] {
  scene.updateMatrixWorld(true);

  const items: { name: string; box: THREE.Box3 }[] = [];
  const collect = (node: THREE.Object3D) => {
    if (SOLID_ITEM_TYPES.includes(node.userData?.type) && node.visible) {
      const box = new THREE.Box3().setFromObject(node);
      if (!box.isEmpty()) {
        box.expandByScalar(-TOLERANCE_MM);
        if (!box.isEmpty()) {
          items.push({ name: node.userData.name || node.name || 'Item', box });
        }
      }
      return; // parts inside one item are not compared with each other
    }
    node.children.forEach(collect);
  };
  collect(scene);

  const pairs: [string, string][] = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (items[i].box.intersectsBox(items[j].box)) {
        pairs.push([items[i].name, items[j].name]);
      }
    }
  }
  return pairs;
}

import * as THREE from 'three';
import { FRONT_SHADOW } from '../sceneCreator/frontShadow';
import { FLOOR_PLAN_TYPES, INVISIBLE_BOXES } from '../sceneCreator/interface';

const ROOM_TYPES = Object.values(FLOOR_PLAN_TYPES) as string[];

export const isDesignRoot = (node: THREE.Object3D) =>
  !!node.userData?.objectId ||
  ROOM_TYPES.includes(node.userData?.type) ||
  node.name === 'batch_group' ||
  node.userData?.isBatchGroup === true;

/** Editor-only things: pick boxes, outlines, measuring lines and labels. */
export const isEditorOnly = (node: THREE.Object3D) =>
  node.userData?.type === INVISIBLE_BOXES.INVISIBLE_BOX ||
  node.userData?.[FRONT_SHADOW] === true || // real shadows are drawn there

  /outline|dist_group|helper/i.test(node.name) ||
  (node as { isCSS2DObject?: boolean }).isCSS2DObject === true;

export const isSeeThrough = (material: THREE.Material | THREE.Material[]) =>
  [material].flat().every((m) => !m.visible || (m.transparent && m.opacity === 0));

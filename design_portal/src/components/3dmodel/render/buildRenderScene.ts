import * as THREE from 'three';
import type { MeshObjectData } from '../sceneCreator/interface';
import { applyFinish, finishFor } from './finishes';
import { isMoving, moverSpec } from './movers';
import { isDesignRoot, isEditorOnly, isSeeThrough } from './sceneFilters';

const isWall = (node: THREE.Object3D) =>
  node.userData?.type === 'wall' || node.userData?.type === 'cwall';

/** Editor materials as light-reacting ones; the colour and texture stay the same. */
function toStandard(source: THREE.Material): THREE.Material {
  if ((source as THREE.MeshStandardMaterial).isMeshStandardMaterial) return source.clone();
  const from = source as THREE.MeshPhongMaterial;
  return new THREE.MeshStandardMaterial({
    color: from.color?.clone() ?? new THREE.Color(0xffffff),
    map: from.map ?? null,
    side: from.side,
    transparent: from.transparent,
    opacity: from.opacity,
    visible: from.visible,
    vertexColors: from.vertexColors,
    roughness: 0.65,
    metalness: 0,
  });
}

/** The flat direction across a wall: the axis its corner points spread the least along. */
function wallNormal(group: THREE.Group, center: THREE.Vector3) {
  const point = new THREE.Vector3();
  let xx = 0;
  let zz = 0;
  let xz = 0;
  group.children.forEach((child) => {
    const mesh = child as THREE.Mesh;
    const positions = mesh.geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrix).sub(center);
      xx += point.x * point.x;
      zz += point.z * point.z;
      xz += point.x * point.z;
    }
  });
  const along = 0.5 * Math.atan2(2 * xz, xx - zz);
  return new THREE.Vector3(-Math.sin(along), 0, Math.cos(along));
}

/**
 * A copy of what is seen in the editor, for the Render View. Geometry and textures are
 * shared with the editor (never dispose them); materials are copies.
 */
export function buildRenderScene(
  source: THREE.Scene,
  objects: MeshObjectData[],
  includeHidden = false
) {
  const byId = new Map(objects.map((o) => [o.id, o]));
  const root = new THREE.Group();
  const materials: THREE.Material[] = [];
  const wallGroups = new Map<THREE.Object3D, THREE.Group>();

  const visit = (
    node: THREE.Object3D,
    wall: THREE.Object3D | null,
    id: string,
    moving: THREE.Group | null
  ) => {
    // "Hide" and quick hide stay hidden here too.
    if (isEditorOnly(node)) return;
    if (!node.visible && !(includeHidden && node.userData.userHidden)) return;
    const owner = isWall(node) ? node : wall;
    const objectId: string = node.userData?.objectId ?? id;

    const mesh = node as THREE.Mesh;
    let mover = moving;
    if (mesh.isMesh && isMoving(mesh)) {
      mover = new THREE.Group();
      mover.userData.mover = moverSpec(mesh);
      root.add(mover);
    }
    if (mesh.isMesh && !isSeeThrough(mesh.material)) {
      const finish = finishFor(byId.get(objectId), owner ? 'wall' : node.userData?.type);
      const copies = [mesh.material].flat().map((m) => {
        const standard = toStandard(m) as THREE.MeshStandardMaterial;
        return finish ? applyFinish(standard, finish) : standard;
      });
      materials.push(...copies);
      const copy = new THREE.Mesh(mesh.geometry, Array.isArray(mesh.material) ? copies : copies[0]);
      copy.matrixAutoUpdate = false;
      copy.matrix.copy(mesh.matrixWorld);
      // Rooms' floors: the Render View builds the ceiling from their outline.
      if (node.userData?.type === 'floor') copy.userData.floor = true;
      if (owner) {
        let group = wallGroups.get(owner);
        if (!group) {
          group = new THREE.Group();
          wallGroups.set(owner, group);
          root.add(group);
        }
        group.add(copy);
      } else if (mover) {
        mover.add(copy);
      } else {
        root.add(copy);
      }
    }
    node.children.forEach((child) => visit(child, owner, objectId, mover));
  };

  source.updateMatrixWorld(true);
  source.children.filter(isDesignRoot).forEach((node) => visit(node, null, '', null));
  root.updateMatrixWorld(true);

  const roomCenter = new THREE.Box3();
  wallGroups.forEach((group) => roomCenter.expandByObject(group));
  const middle = roomCenter.getCenter(new THREE.Vector3());

  wallGroups.forEach((group) => {
    const center = new THREE.Box3().setFromObject(group).getCenter(new THREE.Vector3());
    const outward = wallNormal(group, center);
    if (outward.dot(center.clone().sub(middle)) < 0) outward.negate();
    group.userData.wall = { outward: outward.toArray() };
  });

  return { root, dispose: () => materials.forEach((m) => m.dispose()) };
}

import * as THREE from 'three';
import { DRAWER_PLANK_TYPES, MeshObjectData, PART_TYPES } from './interface';

export const FRONT_SHADOW = 'isFrontShadow';

/** How far the soft shadow shows around a door or drawer front (mm). */
const RIM_MM = 2.5;

const shadowMaterial = new THREE.MeshBasicMaterial({
  color: 0x000000,
  transparent: true,
  opacity: 0.45,
  depthWrite: false,
});

const isFront = (data: MeshObjectData) =>
  data.type === PART_TYPES.DOOR || data.type === DRAWER_PLANK_TYPES.DRAWER_FACE;

/**
 * A thin dark rim around a door or drawer front, like the shadow line a real front throws on
 * the cabinet. It is only a look: the part's size, cut list and placement are unchanged.
 */
export function syncFrontShadow(mesh: THREE.Mesh, data: MeshObjectData) {
  [...mesh.children]
    .filter((child) => child.userData[FRONT_SHADOW])
    .forEach((child) => {
      mesh.remove(child);
      (child as THREE.Mesh).geometry.dispose();
    });
  if (!isFront(data)) return;

  mesh.geometry.computeBoundingBox();
  const box = mesh.geometry.boundingBox;
  if (!box || box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  if (size.x <= 0 || size.y <= 0) return;

  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(size.x + 2 * RIM_MM, size.y + 2 * RIM_MM),
    shadowMaterial
  );
  // Just inside the back face: only the rim outside the front is seen.
  plane.position.set(centre.x, centre.y, box.min.z + Math.min(0.5, size.z / 4));
  plane.name = 'FrontShadow';
  plane.userData[FRONT_SHADOW] = true;
  plane.raycast = () => {};
  plane.renderOrder = -1;
  // Measuring and snapping keep the real size of the part.
  plane.geometry.boundingBox = new THREE.Box3(
    new THREE.Vector3(-size.x / 2, -size.y / 2, 0),
    new THREE.Vector3(size.x / 2, size.y / 2, 0)
  );
  mesh.add(plane);
}

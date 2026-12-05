import * as THREE from 'three';
import { DIRECTION_TYPES, PART_TYPES } from '../sceneCreator/interface';

const DRAWER_TRAVEL = 0.25; // metres, as in the editor
const SECONDS = 0.7;

/** How a door or drawer moves; plain data, so it travels inside the client's GLB. */
export type MoverSpec = { start: number } & (
  | { type: 'slide'; out: number[] }
  | { type: 'swing'; hinge: number[]; axis: number[]; angle: number }
);

/** A door or drawer of the Render View. Angles and distances match the editor's. */
export interface Mover {
  group: THREE.Object3D;
  /** 0 closed … 1 open. */
  progress: number;
  goal: number;
  apply: (progress: number) => void;
}

export const isMoving = (node: THREE.Object3D) =>
  node.userData?.type === PART_TYPES.DOOR || node.userData?.type === PART_TYPES.DRAWER;

export function moverSpec(source: THREE.Mesh): MoverSpec {
  const start = source.userData.isClosed === false ? 1 : 0;

  if (source.userData.type === PART_TYPES.DRAWER) {
    const out = new THREE.Vector3(0, 0, 1);
    if (source.parent)
      out.applyQuaternion(source.parent.getWorldQuaternion(new THREE.Quaternion()));
    return { type: 'slide', start, out: out.toArray() };
  }

  source.geometry.computeBoundingBox();
  const box = source.geometry.boundingBox!;
  const middle = box.getCenter(new THREE.Vector3());
  const direction = source.userData.openDirection;
  const hinge = new THREE.Vector3(middle.x, middle.y, 0);
  const axis = new THREE.Vector3(0, 1, 0);
  let angle = 0;
  if (direction === DIRECTION_TYPES.LEFT) {
    hinge.x = box.min.x;
    angle = -Math.PI / 2.5;
  } else if (direction === DIRECTION_TYPES.RIGHT) {
    hinge.x = box.max.x;
    angle = Math.PI / 2.5;
  } else if (direction === DIRECTION_TYPES.TOP) {
    hinge.y = box.max.y;
    axis.set(1, 0, 0);
    angle = -Math.PI / 3;
  } else if (direction === DIRECTION_TYPES.BOTTOM) {
    hinge.y = box.min.y;
    axis.set(1, 0, 0);
    angle = Math.PI / 3;
  }
  hinge.applyMatrix4(source.matrixWorld);
  axis.applyQuaternion(source.getWorldQuaternion(new THREE.Quaternion()));
  return { type: 'swing', start, angle, hinge: hinge.toArray(), axis: axis.toArray() };
}

export function createMover(group: THREE.Object3D, spec: MoverSpec): Mover {
  group.matrixAutoUpdate = false;
  const { start } = spec;
  const move = (amount: number) => {
    if (spec.type === 'slide') {
      const out = new THREE.Vector3().fromArray(spec.out).multiplyScalar(amount * DRAWER_TRAVEL);
      return new THREE.Matrix4().makeTranslation(out);
    }
    const hinge = new THREE.Vector3().fromArray(spec.hinge);
    const axis = new THREE.Vector3().fromArray(spec.axis);
    return new THREE.Matrix4()
      .makeTranslation(hinge)
      .multiply(new THREE.Matrix4().makeRotationAxis(axis, amount * spec.angle))
      .multiply(new THREE.Matrix4().makeTranslation(hinge.clone().negate()));
  };

  return {
    group,
    progress: start,
    goal: start,
    // The copy starts as the editor shows it, so move relative to that.
    apply: (progress) => {
      group.matrix.copy(move(progress - start));
      group.matrixWorldNeedsUpdate = true;
    },
  };
}

/** Moves every door and drawer one frame towards its goal; true while any still moves. */
export function stepMovers(movers: Mover[], seconds: number) {
  let busy = false;
  movers.forEach((m) => {
    if (m.progress === m.goal) return;
    const step = seconds / SECONDS;
    m.progress =
      m.goal > m.progress
        ? Math.min(m.goal, m.progress + step)
        : Math.max(m.goal, m.progress - step);
    m.apply(m.progress * m.progress * (3 - 2 * m.progress));
    busy = true;
  });
  return busy;
}

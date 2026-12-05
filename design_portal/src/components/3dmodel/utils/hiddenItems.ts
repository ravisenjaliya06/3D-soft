import * as THREE from 'three';

/** Items hidden from the right-click menu: a view aid only, never saved. */
export const setHidden = (object: THREE.Object3D, hidden: boolean) => {
  object.visible = !hidden;
  object.userData.userHidden = hidden;
};

export const isUserHidden = (object: THREE.Object3D | null) => {
  for (let o = object; o; o = o.parent) if (o.userData?.userHidden) return true;
  return false;
};

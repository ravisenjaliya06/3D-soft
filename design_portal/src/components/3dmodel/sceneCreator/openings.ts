import * as THREE from 'three';

/** A door or window in a wall. All sizes in mm. */
export interface WallOpening {
  id: string;
  kind: 'door' | 'window';
  /** Standard size name, shown in the list. */
  label: string;
  /** Centre of the opening, measured from the wall's start. */
  offset: number;
  width: number;
  height: number;
  /** Height of the bottom edge above the floor. */
  sill: number;
}

/** Standard Indian sizes (mm). Only these are offered. */
export const STANDARD_OPENINGS: Omit<WallOpening, 'id' | 'offset'>[] = [
  { kind: 'door', label: 'Door 900 × 2100', width: 900, height: 2100, sill: 0 },
  { kind: 'door', label: 'Main door 1000 × 2100', width: 1000, height: 2100, sill: 0 },
  { kind: 'door', label: 'Bathroom door 750 × 2100', width: 750, height: 2100, sill: 0 },
  { kind: 'window', label: 'Window 1200 × 1200', width: 1200, height: 1200, sill: 900 },
  { kind: 'window', label: 'Window 1500 × 1200', width: 1500, height: 1200, sill: 900 },
  { kind: 'window', label: 'Ventilator 600 × 600', width: 600, height: 600, sill: 1500 },
];

const EDGE_GAP_MM = 20; // an opening never touches the wall's end
const TOP_GAP_MM = 100;

/** How a wall mesh turns millimetres into its own units (the mesh is scaled per axis). */
export interface WallUnits {
  /** Wall size in the mesh's own units. */
  length: number;
  height: number;
  depth: number;
  /** Mesh units per millimetre. */
  kx: number;
  ky: number;
  kz: number;
}

export function wallUnits(
  dimensions: { width: number; height: number; depth: number },
  scale: { x: number; y: number; z: number } = { x: 0.01, y: 0.001, z: 0.01 }
): WallUnits {
  return {
    length: dimensions.width,
    height: dimensions.height,
    depth: dimensions.depth,
    kx: 0.001 / (scale.x || 0.01),
    ky: 0.001 / (scale.y || 0.001),
    kz: 0.001 / (scale.z || 0.01),
  };
}

/** The opening kept inside its wall, as a rectangle around the wall's centre (mesh units). */
export function openingRect(opening: WallOpening, u: WallUnits) {
  const lengthMm = u.length / u.kx;
  const heightMm = u.height / u.ky;
  const half = Math.min(opening.width / 2, lengthMm / 2 - EDGE_GAP_MM);
  const centre = Math.min(
    Math.max(opening.offset, half + EDGE_GAP_MM),
    lengthMm - half - EDGE_GAP_MM
  );
  const sill = Math.max(0, Math.min(opening.sill, heightMm - TOP_GAP_MM - 100));
  const top = Math.min(sill + opening.height, heightMm - TOP_GAP_MM);
  return {
    x0: (centre - half) * u.kx - u.length / 2,
    x1: (centre + half) * u.kx - u.length / 2,
    y0: sill * u.ky - u.height / 2,
    y1: top * u.ky - u.height / 2,
  };
}

/** The wall with its openings cut out. Same size and position as the plain box it replaces. */
export function wallGeometry(u: WallUnits, openings: WallOpening[]) {
  const shape = new THREE.Shape();
  shape.moveTo(-u.length / 2, -u.height / 2);
  shape.lineTo(u.length / 2, -u.height / 2);
  shape.lineTo(u.length / 2, u.height / 2);
  shape.lineTo(-u.length / 2, u.height / 2);
  shape.closePath();

  openings.forEach((opening) => {
    const { x0, x1, y0, y1 } = openingRect(opening, u);
    if (x1 <= x0 || y1 <= y0) return;
    const hole = new THREE.Path();
    hole.moveTo(x0, y0);
    hole.lineTo(x0, y1);
    hole.lineTo(x1, y1);
    hole.lineTo(x1, y0);
    hole.closePath();
    shape.holes.push(hole);
  });

  const geometry = new THREE.ExtrudeGeometry(shape, { depth: u.depth, bevelEnabled: false });
  geometry.translate(0, 0, -u.depth / 2);
  // Same texture mapping as the box: the whole picture over the wall.
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, position.getX(i) / u.length + 0.5, position.getY(i) / u.height + 0.5);
  }
  uv.needsUpdate = true;
  return geometry;
}

const FRAME_MM = 50;
const paint = {
  frame: new THREE.MeshStandardMaterial({ color: 0xf1eee7, roughness: 0.6 }),
  leaf: new THREE.MeshStandardMaterial({ color: 0x9c6b43, roughness: 0.55 }),
  glass: new THREE.MeshStandardMaterial({
    color: 0xbfe0ea,
    roughness: 0.05,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  }),
};

export const OPENING_PART = 'isOpeningPart';

/**
 * Frame, door leaf or window glass, as children of the wall mesh. The wall mesh is scaled per
 * axis, so sizes here are in the wall's own units (see `wallUnits`).
 */
export function openingParts(openings: WallOpening[], u: WallUnits) {
  const parts: THREE.Mesh[] = [];
  const add = (
    material: THREE.Material,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    solid = true
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, 0);
    mesh.castShadow = solid;
    mesh.userData[OPENING_PART] = true;
    parts.push(mesh);
  };

  openings.forEach((opening) => {
    const { x0, x1, y0, y1 } = openingRect(opening, u);
    const w = x1 - x0;
    const h = y1 - y0;
    if (w <= 0 || h <= 0) return;
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const fx = FRAME_MM * u.kx; // frame width across
    const fy = FRAME_MM * u.ky; // frame width up
    const frame = paint.frame;

    // Frame: both sides and the top (and the bottom of a window), flush with the wall.
    add(frame, fx, h, u.depth, x0 + fx / 2, cy);
    add(frame, fx, h, u.depth, x1 - fx / 2, cy);
    add(frame, w - 2 * fx, fy, u.depth, cx, y1 - fy / 2);
    if (opening.kind === 'window') {
      add(frame, w - 2 * fx, fy, u.depth, cx, y0 + fy / 2);
      add(paint.glass, w - 2 * fx, h - 2 * fy, 5 * u.kz, cx, cy, false);
      add(frame, 30 * u.kx, h - 2 * fy, 15 * u.kz, cx, cy); // centre bar
    } else {
      add(paint.leaf, w - 2 * fx, h - fy, Math.min(40 * u.kz, u.depth * 0.4), cx, cy - fy / 2);
    }
  });
  return parts;
}

/** Centre of the biggest free stretch of the wall (mm), for a new opening. */
export function freeOffset(lengthMm: number, openings: WallOpening[]) {
  const taken = openings
    .map((o) => [o.offset - o.width / 2, o.offset + o.width / 2] as const)
    .sort((a, b) => a[0] - b[0]);
  let best = { size: -1, centre: lengthMm / 2 };
  let from = 0;
  [...taken, [lengthMm, lengthMm] as const].forEach(([start, end]) => {
    if (start - from > best.size) best = { size: start - from, centre: (from + start) / 2 };
    from = Math.max(from, end);
  });
  return Math.round(best.centre);
}

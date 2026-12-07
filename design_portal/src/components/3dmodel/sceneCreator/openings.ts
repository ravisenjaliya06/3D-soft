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

const FRAME_MM = 60;
const CASING_MM = 12; // how far the frame stands out of each wall face
const paint = {
  frame: new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.5 }),
  leaf: new THREE.MeshStandardMaterial({ color: 0x8a5a36, roughness: 0.5 }),
  panel: new THREE.MeshStandardMaterial({ color: 0x744826, roughness: 0.55 }),
  metal: new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 0.9, roughness: 0.25 }),
  sash: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }),
  sill: new THREE.MeshStandardMaterial({ color: 0xd9d4c9, roughness: 0.45 }),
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
  /** A box given by its edges: x/y in wall units, depth and z in millimetres. */
  const box = (
    material: THREE.Material,
    xa: number,
    xb: number,
    ya: number,
    yb: number,
    depthMm: number,
    zMm = 0,
    solid = true
  ) => {
    if (xb <= xa || yb <= ya) return;
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(xb - xa, yb - ya, depthMm * u.kz),
      material
    );
    mesh.position.set((xa + xb) / 2, (ya + yb) / 2, zMm * u.kz);
    mesh.castShadow = solid;
    mesh.receiveShadow = solid;
    mesh.userData[OPENING_PART] = true;
    parts.push(mesh);
  };
  const mx = (mm: number) => mm * u.kx;
  const my = (mm: number) => mm * u.ky;
  const wallMm = u.depth / u.kz;
  const frameDepth = wallMm + 2 * CASING_MM;
  const face = wallMm / 2; // wall face, mm from the wall centre

  openings.forEach((opening) => {
    const { x0, x1, y0, y1 } = openingRect(opening, u);
    if (x1 - x0 <= 2 * mx(FRAME_MM) || y1 - y0 <= 2 * my(FRAME_MM)) return;
    const fx = mx(FRAME_MM);
    const fy = my(FRAME_MM);
    // Inside edge of the frame.
    const ix0 = x0 + fx;
    const ix1 = x1 - fx;
    const iy1 = y1 - fy;

    // Frame: two sides and the head, standing a little out of both wall faces.
    box(paint.frame, x0, ix0, y0, y1, frameDepth);
    box(paint.frame, ix1, x1, y0, y1, frameDepth);
    box(paint.frame, ix0, ix1, iy1, y1, frameDepth);

    if (opening.kind === 'door') {
      // Leaf with a small gap all round, two raised panels and a lever handle on both faces.
      const gx = mx(3);
      const lx0 = ix0 + gx;
      const lx1 = ix1 - gx;
      const ly0 = y0 + my(8);
      const ly1 = iy1 - my(3);
      const leafT = Math.min(38, wallMm * 0.6);
      box(paint.leaf, lx0, lx1, ly0, ly1, leafT);

      const leafWmm = (lx1 - lx0) / u.kx;
      const leafHmm = (ly1 - ly0) / u.ky;
      const side = mx(Math.max(90, leafWmm * 0.15));
      const rail = ly0 + my(leafHmm * 0.45);
      const panels: [number, number][] = [
        [ly0 + my(160), rail - my(60)],
        [rail + my(60), ly1 - my(140)],
      ];
      [-1, 1].forEach((s) => {
        const z = s * (leafT / 2 + 3);
        panels.forEach(([pa, pb]) => box(paint.panel, lx0 + side, lx1 - side, pa, pb, 6, z));

        // Handle on the side away from the hinges, 1 m above the floor.
        const hx = lx1 - mx(75);
        const hy = y0 + my(1000);
        box(paint.metal, hx - mx(20), hx + mx(20), hy - my(90), hy + my(90), 6, s * (leafT / 2 + 3));
        box(paint.metal, hx - mx(130), hx + mx(10), hy + my(25), hy + my(45), 20, s * (leafT / 2 + 16));
      });
    } else {
      const iy0 = y0 + fy;
      box(paint.frame, ix0, ix1, y0, iy0, frameDepth);
      // Stone sill on the outside face, a little wider than the opening.
      box(paint.sill, x0 - mx(25), x1 + mx(25), y0 - my(30), y0, 50, face + 25);

      // One sash, or two side by side on wide windows; each with its own frame and glass.
      const count = (ix1 - ix0) / u.kx >= 900 ? 2 : 1;
      const sashW = (ix1 - ix0) / count;
      const sx = mx(45);
      const sy = my(45);
      for (let i = 0; i < count; i++) {
        const a = ix0 + i * sashW;
        const b = a + sashW;
        box(paint.sash, a, a + sx, iy0, iy1, 40);
        box(paint.sash, b - sx, b, iy0, iy1, 40);
        box(paint.sash, a + sx, b - sx, iy0, iy0 + sy, 40);
        box(paint.sash, a + sx, b - sx, iy1 - sy, iy1, 40);
        box(paint.glass, a + sx, b - sx, iy0 + sy, iy1 - sy, 6, 0, false);
        // Small handle on the inner face, at the meeting side.
        const hx = count === 2 ? (i === 0 ? b - sx / 2 : a + sx / 2) : b - sx / 2;
        const hy = (iy0 + iy1) / 2;
        box(paint.metal, hx - mx(8), hx + mx(8), hy - my(60), hy + my(60), 14, -(20 + 7));
      }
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

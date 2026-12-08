import * as THREE from 'three';

/**
 * Ceiling for the Render View, built from each room's floor:
 * - plain: a flat ceiling on top of the walls;
 * - false: plus a peripheral false ceiling (a 600 mm band, 300 mm below the ceiling)
 *   with a cove light: an LED strip on the band that washes the ceiling with warm light.
 * The ceiling is hidden when the camera is above it, so the room can still be seen from the top.
 */

export type CeilingMode = 'off' | 'plain' | 'false';

const BAND = 0.6; // m, width of the peripheral false ceiling
const DROP = 0.3; // m, from the ceiling to the bottom of the band
const BOARD = 0.08; // m, thickness of the band
const MIN_ROOM = 1.6; // m, rooms narrower than this get a plain ceiling only

type P = THREE.Vector2; // x, z on the floor

const key = (x: number, z: number) => `${Math.round(x * 1000)}:${Math.round(z * 1000)}`;

/** Outline of a floor mesh (the edges of its top face that belong to one triangle only). */
function floorOutline(mesh: THREE.Mesh): P[] | null {
  const geo = mesh.geometry;
  const pos = geo.getAttribute('position');
  if (!pos) return null;
  const index = geo.getIndex();
  const count = index ? index.count : pos.count;
  const at = (i: number) =>
    new THREE.Vector3().fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);

  const tris: THREE.Vector3[][] = [];
  let top = -Infinity;
  for (let i = 0; i + 2 < count; i += 3) {
    const t = [at(i), at(i + 1), at(i + 2)];
    const n = new THREE.Vector3().subVectors(t[1], t[0]).cross(new THREE.Vector3().subVectors(t[2], t[0]));
    if (n.lengthSq() < 1e-12 || Math.abs(n.normalize().y) < 0.9) continue;
    tris.push(t);
    top = Math.max(top, ...t.map((v) => v.y));
  }
  const edges = new Map<string, { a: string; b: string; n: number }>();
  const points = new Map<string, P>();
  tris
    .filter((t) => t.every((v) => v.y > top - 0.002))
    .forEach((t) =>
      [0, 1, 2].forEach((k) => {
        const [u, v] = [t[k], t[(k + 1) % 3]];
        const [a, b] = [key(u.x, u.z), key(v.x, v.z)];
        if (a === b) return;
        points.set(a, new THREE.Vector2(u.x, u.z));
        points.set(b, new THREE.Vector2(v.x, v.z));
        const id = a < b ? `${a}|${b}` : `${b}|${a}`;
        const e = edges.get(id) ?? { a, b, n: 0 };
        e.n += 1;
        edges.set(id, e);
      })
    );

  const next = new Map<string, string[]>();
  edges.forEach((e) => {
    if (e.n !== 1) return;
    next.set(e.a, [...(next.get(e.a) ?? []), e.b]);
    next.set(e.b, [...(next.get(e.b) ?? []), e.a]);
  });

  // Walk the boundary into loops; keep the biggest one.
  const used = new Set<string>();
  let best: P[] | null = null;
  let bestArea = 0;
  next.forEach((_, start) => {
    if (used.has(start)) return;
    const loop: string[] = [];
    let prev = '';
    let cur = start;
    while (cur && !used.has(cur)) {
      used.add(cur);
      loop.push(cur);
      const go: string | undefined = (next.get(cur) ?? []).find((n) => n !== prev && !used.has(n));
      prev = cur;
      cur = go ?? '';
    }
    if (loop.length < 3) return;
    const pts = loop.map((k) => points.get(k)!);
    const area = Math.abs(THREE.ShapeUtils.area(pts));
    if (area > bestArea) {
      bestArea = area;
      best = pts;
    }
  });
  return best ? simplify(best) : null;
}

/** Drops points that lie on a straight line between their neighbours. */
function simplify(pts: P[]) {
  const out = pts.filter((p, i) => {
    const a = pts[(i + pts.length - 1) % pts.length];
    const b = pts[(i + 1) % pts.length];
    const cross = (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x);
    return Math.abs(cross) > 1e-5;
  });
  // Counter-clockwise, so "inside" is on the left of every edge.
  return THREE.ShapeUtils.area(out) < 0 ? out.reverse() : out;
}

/** The outline moved inwards by `d` (each edge offset, corners re-joined). */
function inset(pts: P[], d: number): P[] {
  const n = pts.length;
  const lines = pts.map((p, i) => {
    const q = pts[(i + 1) % n];
    const dir = new THREE.Vector2().subVectors(q, p).normalize();
    const left = new THREE.Vector2(-dir.y, dir.x).multiplyScalar(d);
    return { p: p.clone().add(left), dir };
  });
  return lines.map((cur, i) => {
    const prev = lines[(i + n - 1) % n];
    const denom = prev.dir.x * cur.dir.y - prev.dir.y * cur.dir.x;
    if (Math.abs(denom) < 1e-6) return cur.p.clone();
    const t = ((cur.p.x - prev.p.x) * cur.dir.y - (cur.p.y - prev.p.y) * cur.dir.x) / denom;
    return prev.p.clone().add(prev.dir.clone().multiplyScalar(t));
  });
}

/** Flat geometry in the floor plane (x, z), at height 0, facing down. */
const flat = (shape: THREE.Shape) => new THREE.ShapeGeometry(shape).rotateX(Math.PI / 2);
const shapeOf = (pts: P[], hole?: P[]) => {
  const s = new THREE.Shape(pts);
  if (hole) s.holes.push(new THREE.Path(hole));
  return s;
};

export function buildCeiling(root: THREE.Object3D, ceilingY: number) {
  const floors: THREE.Mesh[] = [];
  root.traverse((n) => {
    if (n.userData.floor && (n as THREE.Mesh).isMesh) floors.push(n as THREE.Mesh);
  });
  const outlines = floors.map(floorOutline).filter((o): o is P[] => !!o && o.length >= 3);
  if (!outlines.length) return null;

  const paint = new THREE.MeshStandardMaterial({ color: 0xf6f4f0, roughness: 0.92, side: THREE.DoubleSide });
  const glow = new THREE.MeshBasicMaterial({ color: 0xffd8a0, side: THREE.DoubleSide, toneMapped: false });
  const geometries: THREE.BufferGeometry[] = [];
  const add = <G extends THREE.BufferGeometry>(g: G) => (geometries.push(g), g);

  const plain = new THREE.Group();
  const band = new THREE.Group();
  const cove = new THREE.Group();
  const coveLights: THREE.PointLight[] = [];
  const bandTop = ceilingY - DROP + BOARD;

  outlines.forEach((outer) => {
    const slab = new THREE.Mesh(add(flat(shapeOf(outer))), paint);
    slab.position.y = ceilingY;
    plain.add(slab);

    const box = new THREE.Box2().setFromPoints(outer);
    const size = box.getSize(new THREE.Vector2());
    if (Math.min(size.x, size.y) < MIN_ROOM) return;
    const width = Math.min(BAND, Math.min(size.x, size.y) * 0.22);
    const inner = inset(outer, width);
    if (THREE.ShapeUtils.area(inner) <= 0) return;

    const board = new THREE.Mesh(
      add(new THREE.ExtrudeGeometry(shapeOf(outer, inner), { depth: BOARD, bevelEnabled: false }).rotateX(Math.PI / 2)),
      paint
    );
    board.position.y = bandTop; // rotated extrusion hangs down from here
    band.add(board);

    // LED strip on top of the band, just behind its inner edge.
    const strip = new THREE.Mesh(add(flat(shapeOf(inset(outer, width - 0.1), inset(outer, width - 0.06)))), glow);
    strip.position.y = bandTop + 0.004;
    cove.add(strip);

    // A few small lights along the strip wash the ceiling and upper walls.
    const path = inset(outer, width - 0.08);
    const perimeter = path.reduce((s, p, i) => s + p.distanceTo(path[(i + 1) % path.length]), 0);
    const lights = Math.min(12, Math.max(4, Math.round(perimeter / 1.3)));
    const curve = new THREE.CurvePath<THREE.Vector2>();
    path.forEach((p, i) => curve.add(new THREE.LineCurve(p, path[(i + 1) % path.length])));
    for (let i = 0; i < lights; i++) {
      const p = curve.getPointAt((i + 0.5) / lights);
      const light = new THREE.PointLight(0xffc98a, 0, 2.6, 2);
      light.position.set(p.x, bandTop + 0.06, p.y);
      coveLights.push(light);
      cove.add(light);
    }
  });

  const group = new THREE.Group();
  group.add(plain, band, cove);
  // Light from above (the sun) still reaches the room; the ceiling only takes light.
  group.traverse((n) => {
    n.castShadow = false;
    n.receiveShadow = (n as THREE.Mesh).isMesh;
  });

  let mode: CeilingMode = 'off';
  let coveOn = true;
  let night = false;
  const apply = () => {
    plain.visible = mode !== 'off';
    band.visible = mode === 'false';
    cove.visible = mode === 'false' && coveOn;
    coveLights.forEach((l) => (l.intensity = cove.visible ? (night ? 1.4 : 0.7) : 0));
  };
  apply();

  return {
    group,
    hasBand: band.children.length > 0,
    /** Height the lamps hang from, depending on the ceiling shown. */
    get lampY() {
      return mode === 'off' ? null : ceilingY - 0.006;
    },
    set(next: CeilingMode, coveLight: boolean) {
      mode = next;
      coveOn = coveLight;
      apply();
    },
    setNight(isNight: boolean) {
      night = isNight;
      apply();
    },
    /** Hidden while the camera looks from above the ceiling. */
    follow(eyeY: number) {
      group.visible = mode !== 'off' && eyeY < ceilingY - 0.02;
    },
    dispose() {
      geometries.forEach((g) => g.dispose());
      paint.dispose();
      glow.dispose();
    },
  };
}

import {
  DIRECTION_TYPES,
  DOOR_TYPES,
  DOUBLE_DOOR_PLANK_TYPES,
  DRAWER_PLANK_TYPES,
  DRAWER_TYPES,
  GEOMETRY,
  Material,
  MATERIAL_TYPES,
  MeshObjectData,
  OBJECT_TYPES,
  PART_TYPES,
} from '../sceneCreator/interface';
import { convertKeysToCamel } from '../sceneCreator/utils';

/**
 * Ready cabinets in common Indian modular sizes (mm). Each one is built from the same parts a
 * designer would add by hand (planks, doors, drawers), with the materials of the library.
 */
type Front = 'door' | 'double' | 'drawer' | 'open';
interface Row {
  /** Height of this row of fronts; rows are scaled to fill the front. */
  h: number;
  front: Front;
  shelves?: number;
}
export interface ReadyUnit {
  key: string;
  name: string;
  width: number;
  height: number;
  depth: number;
  /** Kick plate under the cabinet. */
  plinth: number;
  /** Height of the cabinet's bottom above the floor (wall units). */
  elevation: number;
  /** Bays side by side, each with its fronts from top to bottom. */
  columns: Row[][];
}

const base = (key: string, name: string, width: number, rows: Row[]): ReadyUnit => ({
  key,
  name,
  width,
  height: 820,
  depth: 560,
  plinth: 100,
  elevation: 0,
  columns: [rows],
});
const wall = (key: string, name: string, width: number, front: Front): ReadyUnit => ({
  key,
  name,
  width,
  height: 720,
  depth: 300,
  plinth: 0,
  elevation: 1450,
  columns: [[{ h: 720, front, shelves: 1 }]],
});

export const READY_UNITS: ReadyUnit[] = [
  base('base-450', 'Base unit 450 · 1 door', 450, [{ h: 720, front: 'door', shelves: 1 }]),
  base('base-600', 'Base unit 600 · 1 door', 600, [{ h: 720, front: 'door', shelves: 1 }]),
  base('base-900', 'Base unit 900 · 2 doors', 900, [{ h: 720, front: 'double', shelves: 1 }]),
  base('drawer-600', 'Drawer unit 600 · 3 drawers', 600, [
    { h: 180, front: 'drawer' },
    { h: 270, front: 'drawer' },
    { h: 270, front: 'drawer' },
  ]),
  base('drawer-door-600', 'Base unit 600 · drawer + door', 600, [
    { h: 160, front: 'drawer' },
    { h: 560, front: 'door', shelves: 1 },
  ]),
  base('sink-900', 'Sink unit 900', 900, [{ h: 720, front: 'double' }]),
  wall('wall-600', 'Wall unit 600 · 1 door', 600, 'door'),
  wall('wall-900', 'Wall unit 900 · 2 doors', 900, 'double'),
  {
    key: 'tall-600',
    name: 'Tall unit 600',
    width: 600,
    height: 2100,
    depth: 560,
    plinth: 100,
    elevation: 0,
    columns: [
      [
        { h: 800, front: 'door', shelves: 1 },
        { h: 1200, front: 'door', shelves: 2 },
      ],
    ],
  },
  {
    key: 'wardrobe-2',
    name: 'Wardrobe 1000 · 2 doors + loft',
    width: 1000,
    height: 2100,
    depth: 600,
    plinth: 50,
    elevation: 0,
    columns: [
      [
        { h: 450, front: 'double' },
        { h: 1600, front: 'double', shelves: 3 },
      ],
    ],
  },
  {
    key: 'wardrobe-3',
    name: 'Wardrobe 1500 · 3 doors + loft',
    width: 1500,
    height: 2100,
    depth: 600,
    plinth: 50,
    elevation: 0,
    columns: [0, 1, 2].map(() => [
      { h: 450, front: 'door' as Front },
      { h: 1600, front: 'door' as Front, shelves: 3 },
    ]),
  },
  {
    key: 'wardrobe-drawers',
    name: 'Wardrobe 1200 · doors + 2 drawers',
    width: 1200,
    height: 2100,
    depth: 600,
    plinth: 50,
    elevation: 0,
    columns: [
      [
        { h: 450, front: 'double' },
        { h: 1150, front: 'double', shelves: 2 },
        { h: 225, front: 'drawer' },
        { h: 225, front: 'drawer' },
      ],
    ],
  },
  {
    key: 'tv-1800',
    name: 'TV unit 1800',
    width: 1800,
    height: 450,
    depth: 400,
    plinth: 50,
    elevation: 0,
    columns: [
      [{ h: 400, front: 'door' }],
      [
        { h: 200, front: 'drawer' },
        { h: 200, front: 'drawer' },
      ],
      [{ h: 400, front: 'door' }],
    ],
  },
  {
    key: 'shoe-900',
    name: 'Shoe rack 900',
    width: 900,
    height: 1000,
    depth: 350,
    plinth: 50,
    elevation: 0,
    columns: [[{ h: 950, front: 'double', shelves: 3 }]],
  },
];

export const READY_CATEGORY = 'Ready units';

/** The menu entries: one root per unit. */
export const readyMenuItems = () =>
  READY_UNITS.map((u) => ({
    id: `ready-${u.key}`,
    readyKey: u.key,
    name: u.name,
    type: OBJECT_TYPES.CUPBOARD,
    description: `${u.name}: ${u.width} × ${u.height} × ${u.depth} mm`,
  }));

type AnyItem = Record<string, any>;

/** Materials and fields taken from the library's own cabinet, door, double door and drawer. */
function templates(catalog: AnyItem[][]) {
  const groups = catalog.map((g) => convertKeysToCamel<AnyItem[]>(g));
  const rootOf = (g: AnyItem[]) => g.find((o) => !o.parent || !g.some((x) => x.id === o.parent));
  const find = (test: (root: AnyItem) => boolean) => groups.find((g) => g.length && test(rootOf(g)!));

  const cabinet =
    find((r) => r.type === OBJECT_TYPES.CUPBOARD && r.name === 'BASE_CABINET') ??
    find((r) => r.type === OBJECT_TYPES.CUPBOARD);
  if (!cabinet) return null;
  const cabinetRoot = rootOf(cabinet)!;
  const plank = cabinet.find((o) => o.name === 'LEFT_PLANK') ?? cabinet.find((o) => o !== cabinetRoot);
  const door = find((r) => r.type === PART_TYPES.DOOR && r.name === 'DOOR');
  const double = find((r) => r.name === 'DOUBLE_DOOR');
  const drawer = find((r) => r.type === PART_TYPES.DRAWER);
  return { cabinetRoot, plank, door: door && rootOf(door), double, drawer };
}

const list = (m: unknown): Material[] => [m].flat().filter((x): x is Material => !!x);

/** A handle placed toward the side away from the hinges. */
const withPull = (materials: Material[], horizontalInset: number) =>
  materials.map((m) =>
    m.type === MATERIAL_TYPES.PULL
      ? ({
          ...m,
          properties: { ...m.properties, horizontalInset, verticalInset: 50, rotation: 90 },
        } as Material)
      : m
  );

const T = 18; // board thickness
const GAP = 3; // gap around each front

/** All parts of one ready unit, or null when the library has no cabinet to copy materials from. */
export function buildReadyUnit(
  key: string,
  catalog: AnyItem[][],
  at?: { x: number; z: number }
): MeshObjectData[] | null {
  const unit = READY_UNITS.find((u) => u.key === key);
  const tpl = templates(catalog);
  if (!unit || !tpl) return null;

  const { width: W, height: H, depth: D, plinth } = unit;
  const id = () => crypto.randomUUID();
  const rootId = id();
  const parts: MeshObjectData[] = [];
  const zero = { x: 0, y: 0, z: 0 };
  const one = { x: 1, y: 1, z: 1 };
  const panel = list(tpl.plank?.material);

  parts.push({
    ...tpl.cabinetRoot,
    id: rootId,
    name: unit.name.split(' ·')[0].toUpperCase().replace(/\s+/g, '_'),
    type: OBJECT_TYPES.CUPBOARD,
    geometryType: GEOMETRY.BOX_GEOMETRY,
    isMain: true,
    dimensions: { width: W, height: H, depth: D },
    position: { x: at?.x ?? 0, y: (unit.elevation + H / 2) / 1000, z: at?.z ?? 0 },
    rotation: zero,
    scale: { x: 0.001, y: 0.001, z: 0.001 },
    parent: undefined,
    panelDesign: undefined,
    minifixConnections: undefined,
    holes: undefined,
    grooves: undefined,
  } as MeshObjectData);

  const plank = (
    name: string,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number
  ) =>
    parts.push({
      id: id(),
      name,
      type: PART_TYPES.PLANK,
      geometryType: GEOMETRY.BOX_GEOMETRY,
      parent: rootId,
      dimensions: { width: w, height: h, depth: d },
      position: { x, y, z },
      rotation: zero,
      scale: one,
      material: panel,
      catalogRule: tpl.plank?.catalogRule,
      textureGrain: tpl.plank?.textureGrain,
    } as MeshObjectData);

  // Carcass: sides to the floor, bottom above the kick plate, top, back.
  const innerBottom = -H / 2 + plinth + T; // top face of the bottom panel
  const innerTop = H / 2 - T;
  const backH = innerTop - innerBottom;
  const midY = (innerBottom + innerTop) / 2;
  const shelfD = D - T - 20; // shelves stand back from the front a little
  const shelfZ = (T - 20) / 2;
  plank('LEFT_PLANK', T, H, D, -W / 2 + T / 2, 0, 0);
  plank('RIGHT_PLANK', T, H, D, W / 2 - T / 2, 0, 0);
  plank('TOP_PLANK', W - 2 * T, T, D, 0, H / 2 - T / 2, 0);
  plank('BOTTOM_PLANK', W - 2 * T, T, D, 0, innerBottom - T / 2, 0);
  plank('BACK_PLANK', W - 2 * T, backH, T, 0, midY, -D / 2 + T / 2);
  if (plinth > 0) plank('PLINTH_PLANK', W - 2 * T, plinth, T, 0, -H / 2 + plinth / 2, D / 2 - 50 - T / 2);

  const cols = unit.columns.length;
  const colW = (W - 2 * T - T * (cols - 1)) / cols;
  const colX = (i: number) => -W / 2 + T + i * (colW + T) + colW / 2;
  for (let i = 1; i < cols; i++) {
    plank(`VERTICAL_PLANK_${i}`, T, backH, shelfD, colX(i) - colW / 2 - T / 2, midY, shelfZ);
  }

  const frontH = H - plinth;
  const frontW = W / cols - GAP;
  const frontZ = D / 2 + T / 2;
  let shelfNo = 0;
  const shelf = (i: number, y: number) =>
    plank(`HORIZONTAL_PLANK_${++shelfNo}`, colW, T, shelfD, colX(i), y, shelfZ);

  unit.columns.forEach((rows, i) => {
    const total = rows.reduce((s, r) => s + r.h, 0);
    const fx = -W / 2 + (i + 0.5) * (W / cols);
    const hingeLeft = cols === 1 || i < cols / 2;
    let top = H / 2;

    rows.forEach((row, j) => {
      const rowH = (row.h / total) * frontH;
      const bottom = top - rowH;
      const fy = (top + bottom) / 2;
      const fh = rowH - GAP;
      const compartment = { width: colW, height: rowH, depth: D };

      // A fixed shelf between two rows when one of them is behind a door.
      const next = rows[j + 1];
      if (next && (row.front !== 'drawer' || next.front !== 'drawer')) shelf(i, bottom);
      // Loose shelves spread inside a door row.
      const lo = Math.max(bottom, innerBottom);
      const hi = Math.min(top, innerTop);
      for (let k = 1; k <= (row.shelves ?? 0); k++) shelf(i, lo + ((hi - lo) * k) / ((row.shelves ?? 0) + 1));

      if (row.front === 'door') {
        const source = tpl.door;
        parts.push({
          ...(source ?? {}),
          id: id(),
          name: 'DOOR',
          type: PART_TYPES.DOOR,
          geometryType: GEOMETRY.BOX_GEOMETRY,
          parent: rootId,
          dimensions: { width: frontW, height: fh, depth: T },
          position: { x: fx, y: fy, z: frontZ },
          rotation: zero,
          scale: one,
          isMain: false,
          openDirection: hingeLeft ? DIRECTION_TYPES.LEFT : DIRECTION_TYPES.RIGHT,
          doorType: DOOR_TYPES.OVERLAY,
          compartmentDimensions: compartment,
          material: withPull(source ? list(source.material) : panel, hingeLeft ? 90 : 10),
        } as MeshObjectData);
      } else if (row.front === 'double') {
        const groupId = id();
        const root = tpl.double?.find((o) => o.name === 'DOUBLE_DOOR');
        parts.push({
          ...(root ?? {}),
          id: groupId,
          name: 'DOUBLE_DOOR',
          type: PART_TYPES.DOUBLE_DOOR,
          geometryType: GEOMETRY.BOX_GEOMETRY,
          parent: rootId,
          dimensions: { width: frontW, height: fh, depth: T },
          position: { x: fx, y: fy, z: frontZ },
          rotation: zero,
          scale: one,
          isMain: false,
          material: [],
          doorType: DOOR_TYPES.OVERLAY,
          compartmentDimensions: compartment,
        } as MeshObjectData);
        const leafW = (frontW - GAP) / 2;
        (
          [
            [DOUBLE_DOOR_PLANK_TYPES.LEFT_PLANK, DIRECTION_TYPES.LEFT, -1, 90],
            [DOUBLE_DOOR_PLANK_TYPES.RIGHT_PLANK, DIRECTION_TYPES.RIGHT, 1, 10],
          ] as const
        ).forEach(([name, direction, side, inset]) => {
          const source = tpl.double?.find((o) => o.name === name) ?? tpl.door;
          parts.push({
            ...(source ?? {}),
            id: id(),
            name,
            type: PART_TYPES.DOOR,
            geometryType: GEOMETRY.BOX_GEOMETRY,
            parent: groupId,
            dimensions: { width: leafW, height: fh, depth: T },
            position: { x: side * (GAP / 2 + leafW / 2), y: 0, z: 0 },
            rotation: zero,
            scale: one,
            isMain: false,
            openDirection: direction,
            material: withPull(source ? list(source.material) : panel, inset),
          } as MeshObjectData);
        });
      } else if (row.front === 'drawer') {
        const groupId = id();
        const source = tpl.drawer;
        const sourceRoot = source?.find((o) => o.type === PART_TYPES.DRAWER);
        const sourceMaterial = list(sourceRoot?.material);
        const pull = sourceMaterial.filter((m) => m.type === MATERIAL_TYPES.PULL);
        const partMaterial = (name: string) => {
          const found = list(source?.find((o) => o.name === name)?.material);
          return found.length ? found : panel;
        };
        parts.push({
          id: groupId,
          name: 'Drawer',
          type: PART_TYPES.DRAWER,
          geometryType: GEOMETRY.BOX_GEOMETRY,
          parent: rootId,
          dimensions: { width: frontW, height: fh, depth: 20 },
          position: { x: fx, y: fy, z: 0 },
          rotation: zero,
          scale: one,
          isMain: true,
          openDirection: DIRECTION_TYPES.RIGHT,
          drawerType: DRAWER_TYPES.OVERLAY,
          material: sourceMaterial.filter((m) => m.type !== MATERIAL_TYPES.PULL),
        } as MeshObjectData);

        const part = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, material: Material[]) =>
          parts.push({
            id: id(),
            name,
            type: name,
            parent: groupId,
            geometryType: GEOMETRY.BOX_GEOMETRY,
            dimensions: { width: w, height: h, depth: d },
            position: { x, y, z },
            rotation: zero,
            scale: one,
            material,
          } as MeshObjectData);

        part(DRAWER_PLANK_TYPES.DRAWER_FACE, frontW, fh, 20, 0, 0, D / 2 + 10, [
          ...partMaterial(DRAWER_PLANK_TYPES.DRAWER_FACE),
          ...pull,
        ]);
        // The box behind the face, 12 mm clear of the bay on each side.
        const dx = colX(i) - fx;
        const boxW = colW - 2 * 12;
        const innerW = Math.max(boxW - 2 * T, 1);
        const boxD = Math.max(D - T - 40, 200);
        const boxH = Math.max(rowH - 70, 60);
        const by = -fh / 2 + 26 + boxH / 2;
        const front = D / 2;
        part(DRAWER_PLANK_TYPES.LEFT_DRAWER_PLANK, T, boxH, boxD, dx - boxW / 2 + T / 2, by, front - boxD / 2, partMaterial(DRAWER_PLANK_TYPES.LEFT_DRAWER_PLANK));
        part(DRAWER_PLANK_TYPES.RIGHT_DRAWER_PLANK, T, boxH, boxD, dx + boxW / 2 - T / 2, by, front - boxD / 2, partMaterial(DRAWER_PLANK_TYPES.RIGHT_DRAWER_PLANK));
        part(DRAWER_PLANK_TYPES.BACK_DRAWER_PLANK, innerW, boxH, T, dx, by, front - boxD + T / 2, partMaterial(DRAWER_PLANK_TYPES.BACK_DRAWER_PLANK));
        part(DRAWER_PLANK_TYPES.FRONT_DRAWER_PLANK, innerW, boxH, T, dx, by, front - T / 2, partMaterial(DRAWER_PLANK_TYPES.FRONT_DRAWER_PLANK));
        part(DRAWER_PLANK_TYPES.BOTTOM_DRAWER_PLANK, innerW, T, boxD - 2 * T, dx, by - boxH / 2 + T / 2, front - boxD / 2, partMaterial(DRAWER_PLANK_TYPES.BOTTOM_DRAWER_PLANK));
      }
      top = bottom;
    });
  });

  return parts;
}

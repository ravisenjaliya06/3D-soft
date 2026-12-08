import { channelLength, hingeCount, hingedEdge } from '../sceneCreator/hardwareRules';
import { MeshObjectData, OBJECT_TYPES, PART_TYPES } from '../sceneCreator/interface';

/**
 * Quick price estimate for the design, counted in full sheets.
 * Board parts are grouped by material; each group needs
 * ceil(part area × (1 + waste%) / sheet area) sheets.
 * Hardware (handles, hinges, guides…) is counted per piece.
 * The exact sheet count comes from nesting; this is a fast guide while designing.
 */

export const DEFAULT_SHEET = { width: 1240, height: 2480 };
/** Used when a material has no waste % set. */
const DEFAULT_WASTE_PERCENT = 15;

const SHEET_TYPES = ['Board Stock', 'Panel Stock', 'Laminate'];
const PIECE_TYPES = [
  'Pull',
  'Hinge',
  'Hinge Plate',
  'Drawer Guide',
  'Leg',
  'Leg Leveler',
  'Caster',
  'Connector',
  'Wire Basket',
  'Rod',
  'Sliding Door Rail',
  'Sliding Door Roller',
  'Miscellaneous',
];

/** Whole items and helpers: their size is the outside box, not a part to cut. */
const NOT_A_PART: string[] = [
  OBJECT_TYPES.CUPBOARD,
  OBJECT_TYPES.MODEL,
  OBJECT_TYPES.SINK,
  'wall',
  'cwall',
  'floor',
];

export interface SheetLine {
  materialId: string;
  name: string;
  thickness?: number;
  parts: number;
  areaM2: number;
  sheets: number;
  rate: number;
  amount: number;
  taxRate: number;
}

export interface PieceLine {
  materialId: string;
  name: string;
  type: string;
  qty: number;
  rate: number;
  amount: number;
  taxRate: number;
}

export interface CutPart {
  name: string;
  length: number; // mm
  width: number; // mm
  qty: number;
}

export interface CutGroup {
  key: string;
  material: string;
  thickness?: number;
  parts: CutPart[];
}

export interface Estimate {
  cutList: CutGroup[];
  sheetLines: SheetLine[];
  pieceLines: PieceLine[];
  subtotal: number;
  tax: number;
  total: number;
  totalSheets: number;
  missingPrices: number;
}

const num = (v: unknown) => {
  const n = typeof v === 'string' ? parseFloat(v) : (v as number);
  return Number.isFinite(n) ? n : 0;
};

/** Reads a material property in either API (snake_case) or app (camelCase) form. */
const prop = (props: Record<string, unknown> | undefined, camel: string, snake: string) =>
  num(props?.[camel] ?? props?.[snake]);

const priceOf = (props: Record<string, unknown> | undefined) =>
  prop(props, 'sellPrice', 'sell_price') || prop(props, 'defaultCost', 'default_cost');

/** "DOUBLE_DOOR_LEFT_PLANK" → "Double door left plank". */
const partLabel = (name?: string) => {
  const t = (name || 'Part').replace(/[_-]+/g, ' ').replace(/\s+\d+$/, '').trim().toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Depth of a drawer's box (mm), read from its side plank; the drawer's own depth if none. */
function drawerBoxDepth(drawer: MeshObjectData, byParent: Map<string, MeshObjectData[]>) {
  const side = (byParent.get(drawer.id) ?? []).find(
    (c) => c.name === 'DRAWER_LEFT_PLANK' || c.name === 'DRAWER_RIGHT_PLANK'
  );
  return num(side?.dimensions?.depth ?? drawer.dimensions?.depth);
}

/** How many pieces of a hardware item one part needs (hardware rules). */
function hardwareQty(
  obj: MeshObjectData,
  type: string,
  byParent: Map<string, MeshObjectData[]>
): number {
  if (type === 'Hinge') {
    // A double door's frame only holds its two leaves; each leaf has its own hinges.
    if (obj.type === PART_TYPES.DOUBLE_DOOR) return 0;
    if (obj.type === PART_TYPES.DOOR) return hingeCount(hingedEdge(obj.dimensions, obj.openDirection));
    return 1;
  }
  if (type === 'Pull') return obj.handleMode === 'handleless' ? 0 : 1;
  if (type === 'Drawer Guide') return byParent.has(obj.id) || obj.type === PART_TYPES.DRAWER ? 1 : 0;
  return 1;
}

/** Cut list as CSV text (opens in Excel). */
export function cutListCsv(cutList: CutGroup[]) {
  const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [['Material', 'Thickness (mm)', 'Part', 'Length (mm)', 'Width (mm)', 'Qty']
    .map(q)
    .join(',')];
  cutList.forEach((g) =>
    g.parts.forEach((p) =>
      rows.push([g.material, g.thickness ?? '', p.name, p.length, p.width, p.qty].map(q).join(','))
    )
  );
  return rows.join('\r\n');
}

export function buildEstimate(
  objects: MeshObjectData[],
  sheet: { width: number; height: number } = DEFAULT_SHEET
): Estimate {
  const sheetArea = Math.max(1, sheet.width * sheet.height); // mm²
  const sheetGroups = new Map<string, SheetLine & { rawArea: number; waste: number }>();
  const pieceGroups = new Map<string, PieceLine>();
  const cutGroups = new Map<string, CutGroup & { byPart: Map<string, CutPart> }>();
  const byParent = new Map<string, MeshObjectData[]>();
  objects.forEach((o) => {
    if (o.parent) byParent.set(o.parent, [...(byParent.get(o.parent) ?? []), o]);
  });

  for (const obj of objects) {
    const type = (obj.type || '').toLowerCase();
    if (NOT_A_PART.includes(obj.type) || type.includes('invisible')) continue;

    const materials = obj.material || [];
    const board = materials.find((m) => SHEET_TYPES.includes(m?.type));
    // A door is a board AND carries its hinges and handle: both are counted.
    const pieces = materials.filter((m) => PIECE_TYPES.includes(m?.type));

    if (board) {
      const props = board.properties as Record<string, unknown> | undefined;
      // Every part carries its own copy of the material, so group by what it is, not by copy id.
      const thickness = prop(props, 'thickness', 'thickness');
      const key = `${board.name}|${thickness}`;
      // Area of the face to cut = the two largest sides.
      const [a, b] = [obj.dimensions?.width, obj.dimensions?.height, obj.dimensions?.depth]
        .map(num)
        .sort((x, y) => y - x);
      const area = a * b;
      if (area <= 0) continue;

      const g = sheetGroups.get(key) || {
        materialId: key,
        name: board.name,
        thickness: thickness || undefined,
        parts: 0,
        areaM2: 0,
        sheets: 0,
        rate: priceOf(props),
        amount: 0,
        taxRate: prop(props, 'defaultTaxRate', 'default_tax_rate'),
        rawArea: 0,
        waste: prop(props, 'waste', 'waste') || DEFAULT_WASTE_PERCENT,
      };
      g.parts += 1;
      g.rawArea += area;
      g.rate = g.rate || priceOf(props);
      sheetGroups.set(key, g);

      // Cut list: identical parts (same name and size) are counted together.
      const cut = cutGroups.get(key) || {
        key,
        material: board.name,
        thickness: thickness || undefined,
        parts: [],
        byPart: new Map<string, CutPart>(),
      };
      const label = partLabel(obj.name);
      const length = Math.round(a * 10) / 10;
      const width = Math.round(b * 10) / 10;
      const partKey = `${label}|${length}|${width}`;
      const part = cut.byPart.get(partKey) || { name: label, length, width, qty: 0 };
      part.qty += 1;
      cut.byPart.set(partKey, part);
      cutGroups.set(key, cut);
    }

    for (const piece of pieces) {
      const qty = hardwareQty(obj, piece.type, byParent);
      if (qty <= 0) continue;
      const props = piece.properties as Record<string, unknown> | undefined;
      // Channels are bought by length, so each length is its own line.
      const length =
        piece.type === 'Drawer Guide' ? channelLength(drawerBoxDepth(obj, byParent)) : 0;
      const key = `${piece.type}|${piece.name}|${length}`;
      const g = pieceGroups.get(key) || {
        materialId: key,
        name: length ? `${piece.name} · ${length} mm` : piece.name,
        type: piece.type,
        qty: 0,
        rate: priceOf(props),
        amount: 0,
        taxRate: prop(props, 'defaultTaxRate', 'default_tax_rate'),
      };
      g.qty += qty;
      pieceGroups.set(key, g);
    }
  }

  let subtotal = 0;
  let tax = 0;
  let totalSheets = 0;
  let missingPrices = 0;

  const sheetLines: SheetLine[] = [...sheetGroups.values()].map(({ rawArea, waste, ...g }) => {
    const sheets = Math.max(1, Math.ceil((rawArea * (1 + waste / 100)) / sheetArea));
    const amount = sheets * g.rate;
    subtotal += amount;
    tax += (amount * g.taxRate) / 100;
    totalSheets += sheets;
    if (!g.rate) missingPrices += 1;
    return { ...g, areaM2: rawArea / 1e6, sheets, amount };
  });

  const pieceLines: PieceLine[] = [...pieceGroups.values()].map((g) => {
    const amount = g.qty * g.rate;
    subtotal += amount;
    tax += (amount * g.taxRate) / 100;
    if (!g.rate) missingPrices += 1;
    return { ...g, amount };
  });

  sheetLines.sort((x, y) => y.amount - x.amount || y.sheets - x.sheets);
  pieceLines.sort((x, y) => y.amount - x.amount);

  const cutList: CutGroup[] = [...cutGroups.values()].map(({ byPart, ...g }) => ({
    ...g,
    parts: [...byPart.values()].sort((x, y) => y.length * y.width - x.length * x.width),
  }));

  return {
    cutList,
    sheetLines,
    pieceLines,
    subtotal,
    tax,
    total: subtotal + tax,
    totalSheets,
    missingPrices,
  };
}

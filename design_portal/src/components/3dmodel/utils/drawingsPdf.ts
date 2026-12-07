import jsPDF from 'jspdf';
import { FLOOR_PLAN_TYPES, MeshObjectData, OBJECT_TYPES } from '../sceneCreator/interface';
import { formatEnumLabel, getWall2DPoints, getWallFootprintQuad } from '../sceneCreator/utils';

/** Details printed in the title block (all optional). */
export interface DrawingInfo {
  companyName?: string;
  customerName?: string;
  designName?: string;
  number?: string;
}

type P = { x: number; y: number };

const SCALES = [20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500];
const INK: [number, number, number] = [20, 24, 28];
const WALL: [number, number, number] = [92, 98, 104];
const MUTED: [number, number, number] = [110, 118, 126];
const CABINET: [number, number, number] = [236, 242, 245];

/** Footprint of a furniture item on the plan (cm), from its 3D position, size and turn. */
function footprint(o: MeshObjectData) {
  const s = o.scale ?? { x: 1, y: 1, z: 1 };
  const w = (o.dimensions?.width ?? 0) * (s.x || 1) * 100; // cm
  const d = (o.dimensions?.depth ?? 0) * (s.z || 1) * 100;
  const h = (o.dimensions?.height ?? 0) * (s.y || 1) * 100;
  const a = o.rotation?.y ?? 0;
  const cx = (o.position?.x ?? 0) * 100;
  const cy = (o.position?.z ?? 0) * 100;
  // three.js turn about the vertical axis, with the plan's y = world z.
  const at = (lx: number, lz: number): P => ({
    x: cx + lx * Math.cos(a) + lz * Math.sin(a),
    y: cy - lx * Math.sin(a) + lz * Math.cos(a),
  });
  const corners = [at(-w / 2, -d / 2), at(w / 2, -d / 2), at(w / 2, d / 2), at(-w / 2, d / 2)];
  const bottom = (o.position?.y ?? 0) * 100 - h / 2; // cm above the floor
  return { corners, w, d, bottom, front: [corners[3], corners[2]] as const };
}

/**
 * Floor plan as an A3 PDF: walls with doors and windows, furniture, wall lengths and a title
 * block. The scale is the smallest standard one that fits the sheet.
 */
export function downloadFloorPlanPdf(objects: MeshObjectData[], info: DrawingInfo) {
  const walls = objects.filter((o) => o.type === FLOOR_PLAN_TYPES.WALL && o.dimensions?.width);
  const ids = new Set(objects.map((o) => o.id));
  const items = objects.filter(
    (o) =>
      (!o.parent || !ids.has(o.parent)) &&
      [OBJECT_TYPES.CUPBOARD, OBJECT_TYPES.PLATFORM, OBJECT_TYPES.SINK, OBJECT_TYPES.MODEL].includes(
        o.type
      )
  );
  if (!walls.length && !items.length) return false;

  const wallQuads = walls.map((w) => ({ wall: w, quad: getWallFootprintQuad(w) as P[] }));
  const prints = items.map((o) => ({ o, ...footprint(o) }));
  const all: P[] = [...wallQuads.flatMap((w) => w.quad), ...prints.flatMap((p) => p.corners)];
  const minX = Math.min(...all.map((p) => p.x));
  const maxX = Math.max(...all.map((p) => p.x));
  const minY = Math.min(...all.map((p) => p.y));
  const maxY = Math.max(...all.map((p) => p.y));
  const centroid = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };

  const doc = new jsPDF({ unit: 'mm', format: 'a3', orientation: 'landscape' });
  const PW = doc.internal.pageSize.getWidth();
  const PH = doc.internal.pageSize.getHeight();
  const M = 12;
  const titleH = 30;
  const DIM_ROOM = 22; // paper space kept for dimension lines around the plan
  const area = { x: M + DIM_ROOM, y: M + DIM_ROOM, w: PW - 2 * (M + DIM_ROOM), h: PH - titleH - 2 * M - 2 * DIM_ROOM };

  // 1 cm in the room = 10 mm / scale on paper.
  const spanX = Math.max(maxX - minX, 1);
  const spanY = Math.max(maxY - minY, 1);
  const scale = SCALES.find((s) => (spanX * 10) / s <= area.w && (spanY * 10) / s <= area.h) ?? 1000;
  const k = 10 / scale;
  const ox = area.x + (area.w - spanX * k) / 2;
  const oy = area.y + (area.h - spanY * k) / 2;
  const toPaper = (p: P): P => ({ x: ox + (p.x - minX) * k, y: oy + (p.y - minY) * k });

  const polygon = (points: P[], style: 'S' | 'F' | 'FD') => {
    const pts = points.map(toPaper);
    const deltas = pts.slice(1).map((p, i) => [p.x - pts[i].x, p.y - pts[i].y]);
    doc.lines(deltas, pts[0].x, pts[0].y, [1, 1], style, true);
  };
  const line = (a: P, b: P) => {
    const pa = toPaper(a);
    const pb = toPaper(b);
    doc.line(pa.x, pa.y, pb.x, pb.y);
  };

  /* ---------- sheet border ---------- */
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.6);
  doc.rect(M, M, PW - 2 * M, PH - 2 * M);

  /* ---------- furniture (under the walls) ---------- */
  doc.setFontSize(6.5);
  prints.forEach(({ o, corners, w, d, bottom, front }) => {
    const high = bottom > 100; // wall units hang above the worktop
    doc.setLineWidth(0.25);
    doc.setDrawColor(...INK);
    doc.setFillColor(...CABINET);
    if (high) {
      doc.setLineDashPattern([1.5, 1], 0);
      polygon(corners, 'S');
      doc.setLineDashPattern([], 0);
    } else {
      polygon(corners, 'FD');
      // The front edge a little heavier, so the opening side is clear.
      doc.setLineWidth(0.6);
      line(front[0], front[1]);
    }
    const c = toPaper({
      x: corners.reduce((s, p) => s + p.x, 0) / 4,
      y: corners.reduce((s, p) => s + p.y, 0) / 4,
    });
    const paperW = w * k;
    if (paperW > 14 && d * k > 7) {
      doc.setTextColor(...INK);
      doc.text(formatEnumLabel(o.name || 'Item'), c.x, c.y - 0.6, { align: 'center', maxWidth: paperW - 2 });
      doc.setTextColor(...MUTED);
      doc.text(`${Math.round(w * 10)} × ${Math.round(d * 10)}${high ? ' (wall)' : ''}`, c.x, c.y + 2.6, {
        align: 'center',
      });
    }
  });

  /* ---------- walls with their doors and windows ---------- */
  wallQuads.forEach(({ wall, quad }) => {
    doc.setLineWidth(0.4);
    doc.setDrawColor(...INK);
    doc.setFillColor(...WALL);
    polygon(quad, 'FD');

    const { startPoint: s, endPoint: e } = getWall2DPoints(wall);
    const len = Math.hypot(e.x - s.x, e.y - s.y) || 1;
    const ux = (e.x - s.x) / len;
    const uy = (e.y - s.y) / len;
    const t = wall.dimensions?.depth ?? 20;
    const n = { x: -uy * (t / 2), y: ux * (t / 2) };
    (wall.openings ?? []).forEach((o) => {
      const c = { x: s.x + ux * (o.offset / 10), y: s.y + uy * (o.offset / 10) };
      const h = o.width / 20;
      const q = (along: number, side: number): P => ({
        x: c.x + ux * h * along + n.x * side,
        y: c.y + uy * h * along + n.y * side,
      });
      doc.setFillColor(255, 255, 255);
      doc.setLineWidth(0.25);
      polygon([q(-1, -1), q(1, -1), q(1, 1), q(-1, 1)], 'FD');
      if (o.kind === 'window') {
        line(q(-1, -0.25), q(1, -0.25));
        line(q(-1, 0.25), q(1, 0.25));
        return;
      }
      // Door: the open leaf and its swing, drawn as short straight pieces.
      const hinge = q(-1, 1);
      const nl = Math.hypot(n.x, n.y) || 1;
      const out = { x: n.x / nl, y: n.y / nl };
      const r = 2 * h;
      line(hinge, { x: hinge.x + out.x * r, y: hinge.y + out.y * r });
      doc.setLineWidth(0.15);
      doc.setLineDashPattern([1, 0.8], 0);
      const steps = 16;
      for (let i = 0; i < steps; i++) {
        const a0 = (i / steps) * (Math.PI / 2);
        const a1 = ((i + 1) / steps) * (Math.PI / 2);
        const pt = (a: number): P => ({
          x: hinge.x + (out.x * Math.cos(a) + ux * Math.sin(a)) * r,
          y: hinge.y + (out.y * Math.cos(a) + uy * Math.sin(a)) * r,
        });
        line(pt(a0), pt(a1));
      }
      doc.setLineDashPattern([], 0);
    });
  });

  /* ---------- wall lengths, outside the room ---------- */
  doc.setFontSize(7);
  doc.setTextColor(...INK);
  walls.forEach((wall) => {
    const { startPoint: s, endPoint: e } = getWall2DPoints(wall);
    const len = Math.hypot(e.x - s.x, e.y - s.y);
    if (len < 1) return;
    const ux = (e.x - s.x) / len;
    const uy = (e.y - s.y) / len;
    let nx = -uy;
    let ny = ux;
    const mid = { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 };
    if ((mid.x - centroid.x) * nx + (mid.y - centroid.y) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    // Dimension line 8 mm on paper beyond the wall's outer face.
    const off = (wall.dimensions?.depth ?? 20) / 2 + 8 / k;
    const a = { x: s.x + nx * off, y: s.y + ny * off };
    const b = { x: e.x + nx * off, y: e.y + ny * off };
    doc.setDrawColor(...MUTED);
    doc.setLineWidth(0.15);
    line({ x: s.x + nx * ((wall.dimensions?.depth ?? 20) / 2 + 1 / k), y: s.y + ny * ((wall.dimensions?.depth ?? 20) / 2 + 1 / k) }, { x: a.x + nx * (2 / k), y: a.y + ny * (2 / k) });
    line({ x: e.x + nx * ((wall.dimensions?.depth ?? 20) / 2 + 1 / k), y: e.y + ny * ((wall.dimensions?.depth ?? 20) / 2 + 1 / k) }, { x: b.x + nx * (2 / k), y: b.y + ny * (2 / k) });
    doc.setDrawColor(...INK);
    doc.setLineWidth(0.2);
    line(a, b);
    // Architectural ticks at both ends.
    [a, b].forEach((p) => {
      const tick = 1.4 / k;
      line(
        { x: p.x - (ux + nx) * tick, y: p.y - (uy + ny) * tick },
        { x: p.x + (ux + nx) * tick, y: p.y + (uy + ny) * tick }
      );
    });
    const pa = toPaper(a);
    const pb = toPaper(b);
    let angle = (-Math.atan2(pb.y - pa.y, pb.x - pa.x) * 180) / Math.PI;
    if (angle > 90) angle -= 180;
    if (angle < -90) angle += 180;
    const text = `${Math.round((wall.dimensions?.width ?? 0) * 10)}`;
    const tp = toPaper({ x: (a.x + b.x) / 2 + nx * (1.2 / k), y: (a.y + b.y) / 2 + ny * (1.2 / k) });
    doc.text(text, tp.x, tp.y, { align: 'center', angle, baseline: 'middle' });
  });

  /* ---------- title block ---------- */
  const ty = PH - M - titleH;
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.4);
  doc.line(M, ty, PW - M, ty);
  const today = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const cells: [string, string, number][] = [
    ['COMPANY', info.companyName || 'Phinx', 3],
    ['CLIENT', info.customerName || '-', 2.5],
    ['PROJECT', info.designName || 'Design', 2.5],
    ['DRAWING', 'Floor plan', 1.6],
    ['SCALE', `1:${scale} (A3)`, 1.2],
    ['DATE', today, 1.3],
    ['DRAWING NO.', `${info.number || '-'}-FP-01`, 1.6],
  ];
  const total = cells.reduce((s, c) => s + c[2], 0);
  let cx = M;
  cells.forEach(([label, value, part], i) => {
    const cw = ((PW - 2 * M) * part) / total;
    if (i) doc.line(cx, ty, cx, PH - M);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(...MUTED);
    doc.text(label, cx + 3, ty + 7);
    doc.setFont('helvetica', i === 0 ? 'bold' : 'normal');
    doc.setFontSize(i === 0 ? 12 : 10);
    doc.setTextColor(...INK);
    doc.text(doc.splitTextToSize(value, cw - 6).slice(0, 2), cx + 3, ty + 16);
    cx += cw;
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(...MUTED);
  doc.text(
    'All dimensions in mm. Dashed outline: wall-hung unit. Check site measurements before production.',
    M + 3,
    ty - 2.5
  );

  const safe = (info.designName || 'design').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'design';
  doc.save(`Floor-plan-${safe}.pdf`);
  return true;
}

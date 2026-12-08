import jsPDF from 'jspdf';
import {
  DRAWER_PLANK_TYPES,
  FLOOR_PLAN_TYPES,
  MeshObjectData,
  OBJECT_TYPES,
  PART_TYPES,
} from '../sceneCreator/interface';
import { formatEnumLabel, getWall2DPoints, getWallFootprintQuad } from '../sceneCreator/utils';

/** Details printed in the title block (all optional). */
export interface DrawingInfo {
  companyName?: string;
  customerName?: string;
  designName?: string;
  number?: string;
}

type P = { x: number; y: number };

const SCALES = [10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500];
const INK: [number, number, number] = [20, 24, 28];
const WALL: [number, number, number] = [92, 98, 104];
const MUTED: [number, number, number] = [110, 118, 126];
const CABINET: [number, number, number] = [236, 242, 245];
const FRONT: [number, number, number] = [250, 251, 252];

const M = 12; // sheet margin (mm)
const TITLE_H = 30;
const DIM_ROOM = 24; // paper space kept for dimension lines around a drawing

const dot = (a: P, b: P) => a.x * b.x + a.y * b.y;
const sub = (a: P, b: P): P => ({ x: a.x - b.x, y: a.y - b.y });
const mm = (cm: number) => `${Math.round(cm * 10)}`;

/** Footprint of a furniture item on the plan (cm), from its 3D position, size and turn. */
function footprint(o: MeshObjectData) {
  const s = o.scale ?? { x: 1, y: 1, z: 1 };
  const w = (o.dimensions?.width ?? 0) * (s.x || 1) * 100; // cm
  const d = (o.dimensions?.depth ?? 0) * (s.z || 1) * 100;
  const h = (o.dimensions?.height ?? 0) * (s.y || 1) * 100;
  const a = o.rotation?.y ?? 0;
  const center = { x: (o.position?.x ?? 0) * 100, y: (o.position?.z ?? 0) * 100 };
  // three.js turn about the vertical axis, with the plan's y = world z.
  const at = (lx: number, lz: number): P => ({
    x: center.x + lx * Math.cos(a) + lz * Math.sin(a),
    y: center.y - lx * Math.sin(a) + lz * Math.cos(a),
  });
  const corners = [at(-w / 2, -d / 2), at(w / 2, -d / 2), at(w / 2, d / 2), at(-w / 2, d / 2)];
  const bottom = (o.position?.y ?? 0) * 100 - h / 2; // cm above the floor
  return {
    corners,
    center,
    w,
    d,
    h,
    bottom,
    /** Plan directions of the item's front (+z) and its own +x. */
    frontDir: { x: Math.sin(a), y: Math.cos(a) },
    xDir: { x: Math.cos(a), y: -Math.sin(a) },
    front: [corners[3], corners[2]] as const,
  };
}
type Print = ReturnType<typeof footprint> & { o: MeshObjectData };

function titleBlock(doc: jsPDF, info: DrawingInfo, drawing: string, scale: number, code: string) {
  const PW = doc.internal.pageSize.getWidth();
  const PH = doc.internal.pageSize.getHeight();
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.6);
  doc.rect(M, M, PW - 2 * M, PH - 2 * M);
  const ty = PH - M - TITLE_H;
  doc.setLineWidth(0.4);
  doc.line(M, ty, PW - M, ty);
  const today = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const cells: [string, string, number][] = [
    ['COMPANY', info.companyName || 'Phinx', 3],
    ['CLIENT', info.customerName || '-', 2.5],
    ['PROJECT', info.designName || 'Design', 2.5],
    ['DRAWING', drawing, 1.8],
    ['SCALE', `1:${scale} (A3)`, 1.2],
    ['DATE', today, 1.3],
    ['DRAWING NO.', `${info.number || '-'}-${code}`, 1.6],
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
    doc.text((doc.splitTextToSize(value, cw - 6) as string[]).slice(0, 2), cx + 3, ty + 16);
    cx += cw;
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(...MUTED);
  doc.text(
    'All dimensions in mm. Check site measurements before production.',
    M + 3,
    ty - 2.5
  );
}

/** Drawing area of a sheet, in paper mm. */
function drawingArea(doc: jsPDF) {
  const PW = doc.internal.pageSize.getWidth();
  const PH = doc.internal.pageSize.getHeight();
  return {
    x: M + DIM_ROOM,
    y: M + DIM_ROOM,
    w: PW - 2 * (M + DIM_ROOM),
    h: PH - TITLE_H - 2 * M - 2 * DIM_ROOM,
  };
}

/** Smallest standard scale at which `spanX` × `spanY` cm fit in the area. */
const fitScale = (spanX: number, spanY: number, area: { w: number; h: number }) =>
  SCALES.find((s) => (spanX * 10) / s <= area.w && (spanY * 10) / s <= area.h) ?? 1000;

/** A dimension line between two paper points, with ticks, extension and text. */
function dimension(doc: jsPDF, a: P, b: P, text: string, side: 1 | -1 = -1) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 0.5) return;
  const ux = (b.x - a.x) / len;
  const uy = (b.y - a.y) / len;
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.18);
  doc.line(a.x, a.y, b.x, b.y);
  [a, b].forEach((p) => {
    doc.line(p.x - (ux - uy) * 1.2, p.y - (uy + ux) * 1.2, p.x + (ux - uy) * 1.2, p.y + (uy + ux) * 1.2);
  });
  let angle = (-Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  if (angle < -90) angle += 180;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(len < 8 ? 5 : 6.5);
  doc.setTextColor(...INK);
  // Text beside the line, on the side away from the drawing.
  const nx = uy * side;
  const ny = -ux * side;
  doc.text(text, (a.x + b.x) / 2 + nx * 1.6, (a.y + b.y) / 2 + ny * 1.6, {
    align: 'center',
    angle,
    baseline: 'middle',
  });
}

/** Walls with the room's inner side known, labelled A, B, C… */
function wallSides(walls: MeshObjectData[]) {
  const mids = walls.map((w) => {
    const { startPoint: s, endPoint: e } = getWall2DPoints(w);
    return { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 };
  });
  const centroid = {
    x: mids.reduce((a, p) => a + p.x, 0) / (mids.length || 1),
    y: mids.reduce((a, p) => a + p.y, 0) / (mids.length || 1),
  };
  return walls.map((wall, i) => {
    const { startPoint: s, endPoint: e } = getWall2DPoints(wall);
    const len = Math.hypot(e.x - s.x, e.y - s.y) || 1;
    const u = { x: (e.x - s.x) / len, y: (e.y - s.y) / len };
    let inward = { x: -u.y, y: u.x };
    if (dot(sub(centroid, mids[i]), inward) < 0) inward = { x: -inward.x, y: -inward.y };
    return {
      wall,
      label: String.fromCharCode(65 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : ''),
      s,
      e,
      len,
      u,
      inward,
      thickness: wall.dimensions?.depth ?? 20,
      height: (wall.dimensions?.height ?? 2800) / 10,
    };
  });
}
type Side = ReturnType<typeof wallSides>[number];

/* ======================================================================= */
/*                                FLOOR PLAN                               */
/* ======================================================================= */

function drawFloorPlan(doc: jsPDF, sides: Side[], prints: Print[], info: DrawingInfo) {
  const area = drawingArea(doc);
  const wallQuads = sides.map((side) => ({ side, quad: getWallFootprintQuad(side.wall) as P[] }));
  const all: P[] = [...wallQuads.flatMap((w) => w.quad), ...prints.flatMap((p) => p.corners)];
  const minX = Math.min(...all.map((p) => p.x));
  const maxX = Math.max(...all.map((p) => p.x));
  const minY = Math.min(...all.map((p) => p.y));
  const maxY = Math.max(...all.map((p) => p.y));
  const spanX = Math.max(maxX - minX, 1);
  const spanY = Math.max(maxY - minY, 1);
  const scale = fitScale(spanX, spanY, area);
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

  /* furniture (under the walls) */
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
    if (w * k > 14 && d * k > 7) {
      doc.setTextColor(...INK);
      doc.text(formatEnumLabel(o.name || 'Item'), c.x, c.y - 0.6, {
        align: 'center',
        maxWidth: w * k - 2,
      });
      doc.setTextColor(...MUTED);
      doc.text(`${mm(w)} × ${mm(d)}${high ? ' (wall)' : ''}`, c.x, c.y + 2.6, { align: 'center' });
    }
  });

  /* walls with their doors and windows */
  wallQuads.forEach(({ side, quad }) => {
    const { wall, s, u } = side;
    doc.setLineWidth(0.4);
    doc.setDrawColor(...INK);
    doc.setFillColor(...WALL);
    polygon(quad, 'FD');

    const n = { x: -u.y * (side.thickness / 2), y: u.x * (side.thickness / 2) };
    (wall.openings ?? []).forEach((o) => {
      const c = { x: s.x + u.x * (o.offset / 10), y: s.y + u.y * (o.offset / 10) };
      const h = o.width / 20;
      const q = (along: number, sd: number): P => ({
        x: c.x + u.x * h * along + n.x * sd,
        y: c.y + u.y * h * along + n.y * sd,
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
        const pt = (a: number): P => ({
          x: hinge.x + (out.x * Math.cos(a) + u.x * Math.sin(a)) * r,
          y: hinge.y + (out.y * Math.cos(a) + u.y * Math.sin(a)) * r,
        });
        line(pt((i / steps) * (Math.PI / 2)), pt(((i + 1) / steps) * (Math.PI / 2)));
      }
      doc.setLineDashPattern([], 0);
    });
  });

  /* wall lengths outside the room, and the elevation letter inside */
  sides.forEach((side) => {
    const { s, e, inward, thickness, wall, label } = side;
    const out = { x: -inward.x, y: -inward.y };
    const off = thickness / 2 + 8 / k;
    const a = toPaper({ x: s.x + out.x * off, y: s.y + out.y * off });
    const b = toPaper({ x: e.x + out.x * off, y: e.y + out.y * off });
    const fa = toPaper({ x: s.x + out.x * (thickness / 2 + 1 / k), y: s.y + out.y * (thickness / 2 + 1 / k) });
    const fb = toPaper({ x: e.x + out.x * (thickness / 2 + 1 / k), y: e.y + out.y * (thickness / 2 + 1 / k) });
    doc.setDrawColor(...MUTED);
    doc.setLineWidth(0.15);
    doc.line(fa.x, fa.y, a.x + (a.x - fa.x) * 0.25, a.y + (a.y - fa.y) * 0.25);
    doc.line(fb.x, fb.y, b.x + (b.x - fb.x) * 0.25, b.y + (b.y - fb.y) * 0.25);
    // Text goes on the outer side of the line.
    const pu = { x: b.x - a.x, y: b.y - a.y };
    const outPaper = { x: out.x, y: out.y };
    const side1 = pu.y * outPaper.x - pu.x * outPaper.y >= 0 ? 1 : -1;
    dimension(doc, a, b, mm((wall.dimensions?.width ?? 0) as number), side1 as 1 | -1);

    // Elevation marker: a circle with the letter, just inside the wall's middle.
    const mid = { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 };
    const at = toPaper({
      x: mid.x + inward.x * (thickness / 2 + 6 / k),
      y: mid.y + inward.y * (thickness / 2 + 6 / k),
    });
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...INK);
    doc.setLineWidth(0.3);
    doc.circle(at.x, at.y, 3.2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...INK);
    doc.text(label, at.x, at.y, { align: 'center', baseline: 'middle' });
  });

  titleBlock(doc, info, 'Floor plan', scale, 'FP-01');
}

/* ======================================================================= */
/*                                ELEVATIONS                               */
/* ======================================================================= */

/** Doors and drawer faces of one cabinet, in the cabinet's own mm around its centre. */
function frontsOf(root: MeshObjectData, byParent: Map<string, MeshObjectData[]>) {
  const out: { kind: 'door' | 'drawer'; x: number; y: number; w: number; h: number; open?: string }[] = [];
  const walk = (parentId: string, ox: number, oy: number) => {
    (byParent.get(parentId) ?? []).forEach((c) => {
      const x = ox + (c.position?.x ?? 0);
      const y = oy + (c.position?.y ?? 0);
      const dims = c.dimensions ?? { width: 0, height: 0, depth: 0 };
      if (c.type === PART_TYPES.DOOR) {
        out.push({ kind: 'door', x, y, w: dims.width, h: dims.height, open: c.openDirection });
      } else if (c.type === DRAWER_PLANK_TYPES.DRAWER_FACE) {
        out.push({ kind: 'drawer', x, y, w: dims.width, h: dims.height });
      } else if (c.type === PART_TYPES.DOUBLE_DOOR || c.type === PART_TYPES.DRAWER) {
        walk(c.id, x, y);
      }
    });
  };
  walk(root.id, 0, 0);
  return out;
}

function drawElevation(
  doc: jsPDF,
  side: Side,
  prints: Print[],
  byParent: Map<string, MeshObjectData[]>,
  info: DrawingInfo,
  index: number
) {
  const { s, u, inward, thickness, height: wallH, wall, label } = side;
  // Standing in the room looking at the wall: "right" on the drawing.
  const right = { x: inward.y, y: -inward.x };
  const hOf = (p: P) => dot(sub(p, s), right);
  const wallEnd = { x: s.x + u.x * side.len, y: s.y + u.y * side.len };
  const h0 = Math.min(0, hOf(wallEnd));
  const h1 = Math.max(0, hOf(wallEnd));

  // Furniture standing against this wall, facing into the room.
  const against = prints.filter((p) => {
    if (dot(p.frontDir, inward) < 0.7) return false;
    const back = { x: p.center.x - p.frontDir.x * (p.d / 2), y: p.center.y - p.frontDir.y * (p.d / 2) };
    const gap = dot(sub(back, s), inward) - thickness / 2;
    const hc = hOf(p.center);
    return gap > -10 && gap < 30 && hc > h0 - 5 && hc < h1 + 5;
  });

  const area = drawingArea(doc);
  const spanX = Math.max(h1 - h0, 1);
  const spanY = Math.max(wallH, 1);
  const scale = fitScale(spanX, spanY, area);
  const k = 10 / scale;
  const ox = area.x + (area.w - spanX * k) / 2;
  const oy = area.y + (area.h - spanY * k) / 2;
  const X = (h: number) => ox + (h - h0) * k;
  const Y = (v: number) => oy + (wallH - v) * k;
  const rect = (ha: number, hb: number, va: number, vb: number, style: 'S' | 'F' | 'FD') =>
    doc.rect(X(Math.min(ha, hb)), Y(Math.max(va, vb)), Math.abs(hb - ha) * k, Math.abs(vb - va) * k, style);

  /* wall face and floor */
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.35);
  rect(h0, h1, 0, wallH, 'S');
  doc.setLineWidth(0.8);
  doc.line(X(h0) - 6, Y(0), X(h1) + 6, Y(0));

  const levels = new Set<number>([0, wallH]);

  /* doors and windows in the wall */
  (wall.openings ?? []).forEach((o) => {
    const c = hOf({ x: s.x + u.x * (o.offset / 10), y: s.y + u.y * (o.offset / 10) });
    const ha = c - o.width / 20;
    const hb = c + o.width / 20;
    const va = o.sill / 10;
    const vb = Math.min((o.sill + o.height) / 10, wallH - 10);
    doc.setFillColor(255, 255, 255);
    doc.setLineWidth(0.35);
    rect(ha, hb, va, vb, 'FD');
    doc.setLineWidth(0.15);
    if (o.kind === 'window') {
      rect(ha + 4, hb - 4, va + 4, vb - 4, 'S');
      if (o.width >= 900) doc.line(X(c), Y(va + 4), X(c), Y(vb - 4));
    } else {
      rect(ha + 4, hb - 4, va, vb - 4, 'S');
    }
    levels.add(va);
    levels.add(vb);
  });

  /* furniture: carcass outline, then doors and drawers */
  const edges = new Set<number>([h0, h1]);
  against.forEach((p) => {
    const hc = hOf(p.center);
    const xSign = dot(p.xDir, right) >= 0 ? 1 : -1;
    const ha = hc - p.w / 2;
    const hb = hc + p.w / 2;
    const va = p.bottom;
    const vb = p.bottom + p.h;
    edges.add(ha);
    edges.add(hb);
    levels.add(va);
    levels.add(vb);
    doc.setDrawColor(...INK);
    doc.setFillColor(...CABINET);
    doc.setLineWidth(0.3);
    rect(ha, hb, va, vb, 'FD');

    const s3 = (p.o.scale?.x || 0.001) * 100; // the item's own units → cm
    const cy = (p.o.position?.y ?? 0) * 100;
    frontsOf(p.o, byParent).forEach((f) => {
      const fx = hc + xSign * f.x * s3;
      const fy = cy + f.y * s3;
      const fw = (f.w * s3) / 2;
      const fh = (f.h * s3) / 2;
      doc.setFillColor(...FRONT);
      doc.setDrawColor(...INK);
      doc.setLineWidth(0.25);
      rect(fx - fw, fx + fw, fy - fh, fy + fh, 'FD');
      doc.setDrawColor(...MUTED);
      doc.setLineWidth(0.12);
      if (f.kind === 'drawer') {
        // Handle mark near the top.
        doc.setLineWidth(0.4);
        doc.line(X(fx - Math.min(fw * 0.3, 8)), Y(fy + fh * 0.55), X(fx + Math.min(fw * 0.3, 8)), Y(fy + fh * 0.55));
        return;
      }
      // Door opening lines: from the handle side corners to the middle of the hinge side.
      doc.setLineDashPattern([1.2, 0.8], 0);
      let hingeLeft = f.open !== 'right';
      if (xSign < 0) hingeLeft = !hingeLeft;
      if (f.open === 'top' || f.open === 'bottom') {
        const ty = f.open === 'top' ? fy + fh : fy - fh;
        const by = f.open === 'top' ? fy - fh : fy + fh;
        doc.line(X(fx - fw), Y(by), X(fx), Y(ty));
        doc.line(X(fx + fw), Y(by), X(fx), Y(ty));
      } else {
        const hx = hingeLeft ? fx - fw : fx + fw;
        const ox2 = hingeLeft ? fx + fw : fx - fw;
        doc.line(X(ox2), Y(fy + fh), X(hx), Y(fy));
        doc.line(X(ox2), Y(fy - fh), X(hx), Y(fy));
      }
      doc.setLineDashPattern([], 0);
    });

    if ((hb - ha) * k > 16) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6);
      doc.setTextColor(...MUTED);
      doc.text(formatEnumLabel(p.o.name || ''), X(hc), Y(vb) - 1.2, { align: 'center', maxWidth: (hb - ha) * k });
    }
  });

  /* widths along the floor, then the whole wall */
  const xs = [...edges].filter((h) => h >= h0 - 0.5 && h <= h1 + 0.5).sort((a, b) => a - b);
  const merged = xs.filter((h, i) => i === 0 || h - xs[i - 1] > 0.5);
  const y1 = Y(0) + 7;
  for (let i = 1; i < merged.length; i++) {
    dimension(doc, { x: X(merged[i - 1]), y: y1 }, { x: X(merged[i]), y: y1 }, mm(merged[i] - merged[i - 1]), 1);
  }
  dimension(doc, { x: X(h0), y: y1 + 8 }, { x: X(h1), y: y1 + 8 }, mm(h1 - h0), 1);

  /* heights on the right side */
  const vs = [...levels].filter((v) => v >= 0 && v <= wallH).sort((a, b) => a - b);
  const vMerged = vs.filter((v, i) => i === 0 || v - vs[i - 1] > 0.5);
  const x1 = X(h1) + 7;
  for (let i = 1; i < vMerged.length; i++) {
    dimension(doc, { x: x1, y: Y(vMerged[i - 1]) }, { x: x1, y: Y(vMerged[i]) }, mm(vMerged[i] - vMerged[i - 1]), -1);
  }
  dimension(doc, { x: x1 + 8, y: Y(0) }, { x: x1 + 8, y: Y(wallH) }, mm(wallH), -1);

  /* heading */
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...INK);
  doc.text(`Elevation ${label}`, M + 4, M + 8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...MUTED);
  doc.text('Seen from inside the room. Dashed lines point to the hinge side.', M + 4, M + 13);

  titleBlock(doc, info, `Elevation ${label}`, scale, `EL-${String(index + 1).padStart(2, '0')}`);
}

/**
 * Floor plan and one elevation per wall, as an A3 PDF. Each sheet uses the smallest standard
 * scale that fits.
 */
export function downloadDrawingsPdf(objects: MeshObjectData[], info: DrawingInfo) {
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

  const byParent = new Map<string, MeshObjectData[]>();
  objects.forEach((o) => {
    if (!o.parent) return;
    byParent.set(o.parent, [...(byParent.get(o.parent) ?? []), o]);
  });
  const sides = wallSides(walls);
  const prints: Print[] = items.map((o) => ({ o, ...footprint(o) }));

  const doc = new jsPDF({ unit: 'mm', format: 'a3', orientation: 'landscape' });
  drawFloorPlan(doc, sides, prints, info);
  sides.forEach((side, i) => {
    doc.addPage('a3', 'landscape');
    drawElevation(doc, side, prints, byParent, info, i);
  });

  const safe =
    (info.designName || 'design').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'design';
  doc.save(`Drawings-${safe}.pdf`);
  return true;
}

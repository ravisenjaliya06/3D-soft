import jsPDF from 'jspdf';
import { QRCodeCanvas } from 'qrcode.react';
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { EdgeBandingState, MeshObjectData, OBJECT_TYPES } from '../sceneCreator/interface';
import { formatEnumLabel } from '../sceneCreator/utils';

/** Details printed on every label (all optional). */
export interface LabelInfo {
  designName?: string;
  customerName?: string;
  number?: string;
}

const BOARD_TYPES = ['Board Stock', 'Panel Stock', 'Laminate'];
const NOT_A_PART: string[] = [OBJECT_TYPES.CUPBOARD, OBJECT_TYPES.MODEL, OBJECT_TYPES.SINK, 'wall', 'cwall', 'floor'];

export interface PanelPart {
  no: string;
  name: string;
  cabinet: string;
  length: number;
  width: number;
  thickness: number;
  material: string;
  /** Banded long edges (0–2) and short edges (0–2). */
  longEdges: number;
  shortEdges: number;
  grain: string;
}

const round = (v: number) => Math.round(v * 10) / 10;

/** One entry per board part to cut, in cabinet order. */
export function panelParts(objects: MeshObjectData[]): PanelPart[] {
  const byId = new Map(objects.map((o) => [o.id, o]));
  const cabinetOf = (o: MeshObjectData) => {
    let at: MeshObjectData | undefined = o;
    while (at?.parent && byId.has(at.parent)) at = byId.get(at.parent);
    return at && at !== o ? formatEnumLabel(at.name || 'Cabinet') : '-';
  };

  const parts = objects
    .filter((o) => {
      const type = (o.type || '').toLowerCase();
      if (NOT_A_PART.includes(o.type) || type.includes('invisible')) return false;
      return [o.material ?? []].flat().some((m) => m && BOARD_TYPES.includes(m.type));
    })
    .map((o) => {
      const board = [o.material ?? []].flat().find((m) => m && BOARD_TYPES.includes(m.type))!;
      const d = o.dimensions ?? { width: 0, height: 0, depth: 0 };
      // Length = longest side, thickness = shortest; banding is read on the matching faces.
      const axes = (
        [
          ['x', d.width],
          ['y', d.height],
          ['z', d.depth],
        ] as const
      )
        .map(([axis, size]) => ({ axis, size: Number(size) || 0 }))
        .sort((a, b) => b.size - a.size);
      const eb: EdgeBandingState = o.edgeBanding ?? {};
      const facesOn = (axis: 'x' | 'y' | 'z') =>
        axis === 'x'
          ? Number(!!eb.left) + Number(!!eb.right)
          : axis === 'y'
            ? Number(!!eb.top) + Number(!!eb.bottom)
            : Number(!!eb.front) + Number(!!eb.back);
      return {
        no: '',
        name: formatEnumLabel(o.name || 'Part'),
        cabinet: cabinetOf(o),
        length: round(axes[0].size),
        width: round(axes[1].size),
        thickness: round(axes[2].size),
        material: board.name,
        // Long edges run along the length: they are the faces across the width axis.
        longEdges: facesOn(axes[1].axis),
        shortEdges: facesOn(axes[0].axis),
        grain: o.textureGrain && o.textureGrain !== 'None' ? o.textureGrain : '',
      };
    })
    .filter((p) => p.length > 0 && p.width > 0)
    .sort((a, b) => a.cabinet.localeCompare(b.cabinet) || b.length - a.length);
  parts.forEach((p, i) => (p.no = `P-${String(i + 1).padStart(3, '0')}`));
  return parts;
}

/** QR code as a PNG data URL, drawn by the same library the work orders use. */
function qrDataUrl(text: string) {
  const host = document.createElement('div');
  const root = createRoot(host);
  flushSync(() => root.render(createElement(QRCodeCanvas, { value: text, size: 192, marginSize: 1, level: 'M' })));
  const url = host.querySelector('canvas')?.toDataURL('image/png') ?? '';
  root.unmount();
  return url;
}

/**
 * Panel labels on A4 sheets of 24 (3 × 8, 70 × 37 mm, the common sticker sheet).
 * Each label: part, cabinet, size, material, edge banding, grain and a QR code.
 */
export function downloadLabelsPdf(objects: MeshObjectData[], info: LabelInfo) {
  const parts = panelParts(objects);
  if (!parts.length) return false;

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const LW = 70;
  const LH = 37;
  const COLS = 3;
  const ROWS = 8;
  const top = (297 - ROWS * LH) / 2;
  const project = [info.number, info.designName].filter(Boolean).join(' · ') || 'Phinx';

  parts.forEach((p, i) => {
    const slot = i % (COLS * ROWS);
    if (i && slot === 0) doc.addPage();
    const x = (slot % COLS) * LW;
    const y = top + Math.floor(slot / COLS) * LH;
    const pad = 3;

    // Cut guide (light) so the sheet can also be printed on plain paper.
    doc.setDrawColor(215, 220, 224);
    doc.setLineWidth(0.1);
    doc.rect(x, y, LW, LH);

    const qrSize = 17;
    const qr = qrDataUrl(
      [
        'PHINX',
        info.number || '',
        p.no,
        p.cabinet,
        p.name,
        `${p.length}x${p.width}x${p.thickness}`,
        p.material,
        `EB L${p.longEdges} W${p.shortEdges}`,
      ].join('|')
    );
    if (qr) doc.addImage(qr, 'PNG', x + LW - pad - qrSize, y + pad, qrSize, qrSize);

    const textW = LW - 2 * pad - qrSize - 2;
    doc.setTextColor(20, 24, 28);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(doc.splitTextToSize(p.name, textW)[0], x + pad, y + pad + 3);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 108, 116);
    doc.text(doc.splitTextToSize(p.cabinet, textW)[0], x + pad, y + pad + 6.5);

    doc.setTextColor(20, 24, 28);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    const size = `${p.length} × ${p.width}`;
    doc.text(size, x + pad, y + pad + 12);
    const sizeW = doc.getTextWidth(size);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text(`× ${p.thickness} mm`, x + pad + sizeW + 1, y + pad + 12);
    doc.setFontSize(6.5);
    doc.text(doc.splitTextToSize(p.material, textW)[0], x + pad, y + pad + 16);

    // Edge banding: a small panel with the banded sides drawn thick.
    const bx = x + pad;
    const by = y + 23.5;
    const bw = 14;
    const bh = 7;
    doc.setDrawColor(150, 156, 162);
    doc.setLineWidth(0.15);
    doc.rect(bx, by, bw, bh);
    doc.setDrawColor(20, 24, 28);
    doc.setLineWidth(0.9);
    if (p.longEdges >= 1) doc.line(bx, by, bx + bw, by);
    if (p.longEdges >= 2) doc.line(bx, by + bh, bx + bw, by + bh);
    if (p.shortEdges >= 1) doc.line(bx, by, bx, by + bh);
    if (p.shortEdges >= 2) doc.line(bx + bw, by, bx + bw, by + bh);
    doc.setFontSize(6);
    doc.setTextColor(60, 66, 72);
    const edgeText =
      p.longEdges + p.shortEdges === 0 ? 'No edge band' : `Edge: L${p.longEdges} W${p.shortEdges}`;
    doc.text(edgeText, bx + bw + 2, by + 3);
    if (p.grain) doc.text(`Grain: ${p.grain}`, bx + bw + 2, by + 6.2);

    // Part number under the QR, project at the bottom.
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(20, 24, 28);
    doc.text(p.no, x + LW - pad - qrSize / 2, y + pad + qrSize + 3.5, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.5);
    doc.setTextColor(100, 108, 116);
    doc.text(`${i + 1}/${parts.length}`, x + LW - pad - qrSize / 2, y + pad + qrSize + 6.5, {
      align: 'center',
    });
    doc.text(doc.splitTextToSize(project, LW - 2 * pad)[0], x + pad, y + LH - 2);
  });

  const safe =
    (info.designName || 'design').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'design';
  doc.save(`Panel-labels-${safe}.pdf`);
  return true;
}

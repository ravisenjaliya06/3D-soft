import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { MeshObjectData, OBJECT_TYPES, PART_TYPES } from '../sceneCreator/interface';
import { formatEnumLabel } from '../sceneCreator/utils';
import { buildEstimate, Estimate } from './estimate';
import { priceQuote, QuoteOptions } from './quoteOptions';

/**
 * BOQ (bill of quantities): one line per cabinet / unit with its size, build-up and price,
 * then the material summary (sheets and hardware) and the cut list.
 * Board cost is shared between cabinets by the board area each one uses, so the BOQ
 * total is the same as the quotation total.
 */

export interface BoqInfo {
  companyName?: string;
  designName?: string;
  customerName?: string;
  number?: string;
}

export interface BoqLine {
  no: number;
  item: string;
  description: string;
  size: string;
  qty: number;
  unit: string;
  rate: number;
  amount: number;
}

const round2 = (v: number) => Math.round(v * 100) / 100;
const num = (v: unknown) => Number(v) || 0;

function descendants(rootId: string, byParent: Map<string, MeshObjectData[]>) {
  const out: MeshObjectData[] = [];
  const stack = [...(byParent.get(rootId) ?? [])];
  while (stack.length) {
    const o = stack.pop()!;
    out.push(o);
    stack.push(...(byParent.get(o.id) ?? []));
  }
  return out;
}

/** "18 mm White MR Ply; 2 doors, 1 drawer; Hinge × 4, Handle × 3". */
function describe(parts: MeshObjectData[], est: Estimate) {
  const boards = est.sheetLines.map((l) => `${l.thickness ? `${l.thickness} mm ` : ''}${l.name}`);
  const doors = parts.filter((p) => p.type === PART_TYPES.DOOR).length;
  const drawers = parts.filter((p) => p.type === PART_TYPES.DRAWER && p.isMain).length;
  const shelves = parts.filter((p) => p.type === PART_TYPES.HORIZONTAL_PLANK).length;
  const fronts = [
    doors && `${doors} door${doors > 1 ? 's' : ''}`,
    drawers && `${drawers} drawer${drawers > 1 ? 's' : ''}`,
    shelves && `${shelves} shel${shelves > 1 ? 'ves' : 'f'}`,
  ].filter(Boolean);
  const hardware = est.pieceLines.map((l) => `${l.name} × ${l.qty}`);
  return [boards.join(', '), fronts.join(', '), hardware.join(', ')].filter(Boolean).join('; ');
}

export function buildBoq(objects: MeshObjectData[], sheet: { width: number; height: number }, options: QuoteOptions) {
  const estimate = buildEstimate(objects, sheet);
  const quote = priceQuote(estimate, options);
  const up = estimate.subtotal ? quote.subtotal / estimate.subtotal : 1;

  const byId = new Map(objects.map((o) => [o.id, o]));
  const byParent = new Map<string, MeshObjectData[]>();
  objects.forEach((o) => {
    if (o.parent) byParent.set(o.parent, [...(byParent.get(o.parent) ?? []), o]);
  });
  // Whole units: cabinets that are not inside another cabinet.
  const units = objects.filter(
    (o) => o.type === OBJECT_TYPES.CUPBOARD && !(o.parent && byId.get(o.parent)?.type === OBJECT_TYPES.CUPBOARD)
  );

  // Board cost per m² of each material, from the whole-design sheet count.
  const perArea = new Map(estimate.sheetLines.map((l) => [l.materialId, l.areaM2 ? l.amount / l.areaM2 : 0]));

  const lines: BoqLine[] = [];
  let covered = 0;
  units.forEach((unit) => {
    const parts = descendants(unit.id, byParent);
    const est = buildEstimate(parts, sheet);
    const board = est.sheetLines.reduce((s, l) => s + l.areaM2 * (perArea.get(l.materialId) ?? 0), 0);
    const hardware = est.pieceLines.reduce((s, l) => s + l.amount, 0);
    const amount = round2((board + hardware) * up);
    covered += amount;
    const d = unit.dimensions ?? { width: 0, height: 0, depth: 0 };
    lines.push({
      no: lines.length + 1,
      item: formatEnumLabel(unit.name || 'Cabinet'),
      description: describe(parts, est),
      size: `${Math.round(num(d.width))} × ${Math.round(num(d.height))} × ${Math.round(num(d.depth))}`,
      qty: 1,
      unit: 'Nos',
      rate: amount,
      amount,
    });
  });

  // Loose boards and hardware that are not inside a cabinet.
  const rest = round2(quote.subtotal - covered);
  if (rest > 0.5) {
    lines.push({
      no: lines.length + 1,
      item: 'Other items',
      description: 'Loose panels and hardware not inside a cabinet',
      size: '-',
      qty: 1,
      unit: 'Lot',
      rate: rest,
      amount: rest,
    });
  }

  return { lines, estimate, quote };
}

type Boq = ReturnType<typeof buildBoq>;

const fileBase = (info: BoqInfo) =>
  (info.designName || 'design').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'design';

/** BOQ workbook: BOQ, Materials and Cut list sheets. */
export function downloadBoqExcel(boq: Boq, info: BoqInfo) {
  const { lines, estimate, quote } = boq;
  const head = [
    [info.companyName || 'Bill of quantities'],
    [`Design: ${info.designName || '-'}`, '', `Client: ${info.customerName || '-'}`],
    [`No.: ${info.number || '-'}`, '', `Date: ${new Date().toLocaleDateString('en-IN')}`],
    [],
  ];
  const boqRows = [
    ...head,
    ['Sr.', 'Item', 'Description', 'Size W × H × D (mm)', 'Qty', 'Unit', 'Rate', 'Amount'],
    ...lines.map((l) => [l.no, l.item, l.description, l.size, l.qty, l.unit, round2(l.rate), round2(l.amount)]),
    [],
    ['', '', '', '', '', '', 'Subtotal', round2(quote.subtotal)],
    ...(quote.discount ? [['', '', '', '', '', '', `Discount ${quote.discountRate}%`, -round2(quote.discount)]] : []),
    ...(quote.gstRate ? [['', '', '', '', '', '', `GST ${quote.gstRate}%`, round2(quote.gst)]] : []),
    ['', '', '', '', '', '', 'Total', round2(quote.total)],
  ];
  const boqSheet = XLSX.utils.aoa_to_sheet(boqRows);
  boqSheet['!cols'] = [{ wch: 5 }, { wch: 26 }, { wch: 60 }, { wch: 20 }, { wch: 6 }, { wch: 6 }, { wch: 14 }, { wch: 14 }];

  const matRows = [
    ['Type', 'Material', 'Thickness (mm)', 'Qty', 'Unit', 'Area (m²)', 'Rate', 'Amount', 'GST %'],
    ...quote.sheetLines.map((l) => [
      'Board',
      l.name,
      l.thickness ?? '',
      l.sheets,
      'Sheets',
      round2(l.areaM2),
      round2(l.rate),
      round2(l.amount),
      l.taxRate || '',
    ]),
    ...quote.pieceLines.map((l) => [l.type, l.name, '', l.qty, 'Nos', '', round2(l.rate), round2(l.amount), l.taxRate || '']),
  ];
  const matSheet = XLSX.utils.aoa_to_sheet(matRows);
  matSheet['!cols'] = [{ wch: 14 }, { wch: 34 }, { wch: 14 }, { wch: 8 }, { wch: 8 }, { wch: 10 }, { wch: 12 }, { wch: 14 }, { wch: 7 }];

  const cutRows = [
    ['Material', 'Thickness (mm)', 'Part', 'Length (mm)', 'Width (mm)', 'Qty'],
    ...estimate.cutList.flatMap((g) => g.parts.map((p) => [g.material, g.thickness ?? '', p.name, p.length, p.width, p.qty])),
  ];
  const cutSheet = XLSX.utils.aoa_to_sheet(cutRows);
  cutSheet['!cols'] = [{ wch: 30 }, { wch: 14 }, { wch: 26 }, { wch: 12 }, { wch: 12 }, { wch: 6 }];

  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, boqSheet, 'BOQ');
  XLSX.utils.book_append_sheet(book, matSheet, 'Materials');
  XLSX.utils.book_append_sheet(book, cutSheet, 'Cut list');
  XLSX.writeFile(book, `BOQ-${fileBase(info)}.xlsx`);
}

const INK: [number, number, number] = [20, 24, 28];
const MUTED: [number, number, number] = [100, 108, 116];
const inr = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** BOQ as an A4 PDF: unit-wise table, totals, then the material summary. */
export function downloadBoqPdf(boq: Boq, info: BoqInfo) {
  const { lines, quote } = boq;
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const M = 36;
  const W = doc.internal.pageSize.getWidth();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(...INK);
  doc.text('BILL OF QUANTITIES', M, 48);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...MUTED);
  if (info.companyName) doc.text(info.companyName, W - M, 48, { align: 'right' });
  doc.text(new Date().toLocaleDateString('en-IN'), W - M, 62, { align: 'right' });
  doc.text(`Design: ${info.designName || '-'}    Client: ${info.customerName || '-'}    No.: ${info.number || '-'}`, M, 66);

  autoTable(doc, {
    startY: 80,
    margin: { left: M, right: M, bottom: 40 },
    head: [['Sr.', 'Item', 'Description', 'Size W×H×D (mm)', 'Qty', 'Amount (Rs.)']],
    body: lines.length
      ? lines.map((l) => [l.no, l.item, l.description, l.size, `${l.qty} ${l.unit}`, inr(l.amount)])
      : [['', 'No cabinets in the design yet', '', '', '', '']],
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 8, textColor: INK, cellPadding: 4, valign: 'top' },
    headStyles: { fillColor: [240, 243, 245], textColor: INK, fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 26 },
      1: { cellWidth: 90 },
      3: { cellWidth: 78 },
      4: { cellWidth: 40 },
      5: { cellWidth: 72, halign: 'right' },
    },
  });

  const totals: [string, string][] = [['Subtotal', inr(quote.subtotal)]];
  if (quote.discount) totals.push([`Discount ${quote.discountRate}%`, `- ${inr(quote.discount)}`]);
  if (quote.gstRate) totals.push([`GST ${quote.gstRate}%`, inr(quote.gst)]);
  totals.push(['Total', inr(quote.total)]);
  autoTable(doc, {
    margin: { left: W - M - 220, right: M },
    body: totals,
    theme: 'plain',
    styles: { font: 'helvetica', fontSize: 9, textColor: INK, cellPadding: 3 },
    columnStyles: { 1: { halign: 'right' } },
    didParseCell: (d) => {
      if (d.row.index === totals.length - 1) d.cell.styles.fontStyle = 'bold';
    },
  });

  const materials = [
    ...quote.sheetLines.map((l) => [
      'Board',
      `${l.thickness ? `${l.thickness} mm ` : ''}${l.name}`,
      `${l.sheets} sheets`,
      inr(l.rate),
      inr(l.amount),
    ]),
    ...quote.pieceLines.map((l) => [l.type, l.name, `${l.qty} nos`, inr(l.rate), inr(l.amount)]),
  ];
  if (materials.length) {
    autoTable(doc, {
      margin: { left: M, right: M, bottom: 40 },
      head: [['Type', 'Material summary', 'Qty', 'Rate', 'Amount']],
      body: materials,
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 8, textColor: INK, cellPadding: 4 },
      headStyles: { fillColor: [240, 243, 245], textColor: INK, fontStyle: 'bold' },
      columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' } },
    });
  }

  doc.save(`BOQ-${fileBase(info)}.pdf`);
}

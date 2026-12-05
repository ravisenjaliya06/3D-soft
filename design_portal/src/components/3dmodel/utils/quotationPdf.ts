import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Estimate } from './estimate';

/** Customer / project details shown on the quotation (all optional). */
export interface QuotationInfo {
  companyName?: string;
  designName?: string;
  quoteNumber?: string;
  projectType?: string;
  orderNumber?: string;
  customerName?: string;
  customerCompany?: string;
  customerAddress?: string;
  customerGstin?: string;
  customerContact?: string;
  customerEmail?: string;
  sheet: { width: number; height: number };
  image?: string; // PNG data URL of the 3D view
}

const TEAL: [number, number, number] = [6, 93, 120];
const GREEN: [number, number, number] = [31, 157, 85];
const INK: [number, number, number] = [22, 33, 40];
const MUTED: [number, number, number] = [104, 118, 128];
const LINE: [number, number, number] = [222, 229, 233];
const SOFT: [number, number, number] = [243, 248, 250];

// The built-in PDF fonts have no ₹ sign, so amounts use "Rs.".
const n = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const rs = (v: number) => `Rs. ${n.format(v || 0)}`;

const fileSafe = (s: string) =>
  s
    .replace(/[^\w\- ]+/g, '')
    .trim()
    .replace(/\s+/g, '-') || 'design';

/** Builds the client quotation PDF and starts the download. */
function buildQuotation(estimate: Estimate, info: QuotationInfo) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 40;
  const today = new Date();
  const validTill = new Date(today.getTime() + 15 * 24 * 3600 * 1000);
  const date = (d: Date) =>
    d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

  /* ---------- header band ---------- */
  doc.setFillColor(...TEAL);
  doc.rect(0, 0, W, 92, 'F');
  doc.setFillColor(...GREEN);
  doc.rect(0, 92, W, 4, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(info.companyName || 'Phinx', M, 44);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Furniture & interior manufacturing', M, 60);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text('QUOTATION', W - M, 44, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`No. ${info.quoteNumber || '-'}`, W - M, 60, { align: 'right' });
  doc.text(`Date ${date(today)}  ·  Valid till ${date(validTill)}`, W - M, 74, { align: 'right' });

  /* ---------- bill to / project ---------- */
  let y = 124;
  const colW = (W - M * 2 - 20) / 2;
  const block = (x: number, title: string, lines: (string | undefined)[]) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(title.toUpperCase(), x, y);
    let ly = y + 15;
    lines
      .filter((l): l is string => !!l && !!l.trim())
      .forEach((l, i) => {
        doc.setFont('helvetica', i === 0 ? 'bold' : 'normal');
        doc.setFontSize(i === 0 ? 11 : 9);
        doc.setTextColor(...(i === 0 ? INK : MUTED));
        const wrapped = doc.splitTextToSize(l, colW) as string[];
        doc.text(wrapped, x, ly);
        ly += wrapped.length * (i === 0 ? 14 : 12);
      });
    return ly;
  };
  const leftEnd = block(M, 'Bill to', [
    info.customerName || info.customerCompany || 'Customer',
    info.customerName ? info.customerCompany : undefined,
    info.customerAddress,
    info.customerGstin ? `GSTIN: ${info.customerGstin}` : undefined,
    [info.customerContact, info.customerEmail].filter(Boolean).join('  ·  '),
  ]);
  const rightEnd = block(M + colW + 20, 'Project', [
    info.designName || 'Design',
    info.projectType ? `Type: ${info.projectType}` : undefined,
    info.orderNumber ? `Order: ${info.orderNumber}` : undefined,
    `Sheet size: ${info.sheet.width} x ${info.sheet.height} mm`,
  ]);
  y = Math.max(leftEnd, rightEnd) + 6;

  /* ---------- 3D view ---------- */
  if (info.image) {
    try {
      const props = doc.getImageProperties(info.image);
      const boxW = W - M * 2;
      const boxH = 230;
      const scale = Math.min(boxW / props.width, boxH / props.height);
      const iw = props.width * scale;
      const ih = props.height * scale;
      doc.setFillColor(...SOFT);
      doc.setDrawColor(...LINE);
      doc.roundedRect(M, y, boxW, boxH, 8, 8, 'FD');
      doc.addImage(info.image, 'PNG', M + (boxW - iw) / 2, y + (boxH - ih) / 2, iw, ih);
      y += boxH + 18;
    } catch {
      /* image could not be read: quotation still works without it */
    }
  }

  /* ---------- items ---------- */
  const rows: (string | number)[][] = [];
  let i = 1;
  estimate.sheetLines.forEach((l) => {
    rows.push([
      i++,
      `${l.name}${l.thickness ? ` (${l.thickness} mm)` : ''}\n${l.parts} parts · ${l.areaM2.toFixed(2)} m² cut area`,
      `${l.sheets} sheet${l.sheets === 1 ? '' : 's'}`,
      l.rate ? rs(l.rate) : 'On request',
      l.rate ? rs(l.amount) : '-',
    ]);
  });
  estimate.pieceLines.forEach((l) => {
    rows.push([
      i++,
      `${l.name}\n${l.type}`,
      `${l.qty} pc${l.qty === 1 ? '' : 's'}`,
      l.rate ? rs(l.rate) : 'On request',
      l.rate ? rs(l.amount) : '-',
    ]);
  });

  autoTable(doc, {
    startY: y,
    margin: { left: M, right: M },
    head: [['#', 'Item', 'Qty', 'Rate', 'Amount']],
    body: rows.length ? rows : [['', 'No items in the design yet', '', '', '']],
    theme: 'plain',
    styles: { font: 'helvetica', fontSize: 9, textColor: INK, cellPadding: 7, valign: 'middle' },
    headStyles: { fillColor: TEAL, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
    alternateRowStyles: { fillColor: SOFT },
    columnStyles: {
      0: { cellWidth: 26, halign: 'center', textColor: MUTED },
      2: { cellWidth: 70, halign: 'right' },
      3: { cellWidth: 90, halign: 'right' },
      4: { cellWidth: 95, halign: 'right', fontStyle: 'bold' },
    },
    didDrawCell: (data) => {
      if (data.section === 'body') {
        doc.setDrawColor(...LINE);
        doc.line(
          data.cell.x,
          data.cell.y + data.cell.height,
          data.cell.x + data.cell.width,
          data.cell.y + data.cell.height
        );
      }
    },
  });

  /* ---------- totals ---------- */
  y = ((doc as any).lastAutoTable?.finalY ?? y) + 16;
  if (y > H - 170) {
    doc.addPage();
    y = 60;
  }
  const tx = W - M - 220;
  const line = (label: string, value: string, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? 11 : 9.5);
    doc.setTextColor(...(bold ? INK : MUTED));
    doc.text(label, tx + 12, y);
    doc.text(value, W - M - 12, y, { align: 'right' });
    y += bold ? 0 : 18;
  };
  line('Subtotal', rs(estimate.subtotal));
  line('Tax', rs(estimate.tax));
  doc.setFillColor(...TEAL);
  doc.roundedRect(tx, y - 6, 220, 30, 6, 6, 'F');
  y += 13;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(255, 255, 255);
  doc.text('Total', tx + 12, y);
  doc.text(rs(estimate.total), W - M - 12, y, { align: 'right' });
  y += 34;

  /* ---------- notes ---------- */
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text('NOTES', M, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const notes = [
    `Board quantity is estimated in full sheets of ${info.sheet.width} x ${info.sheet.height} mm; the final count is confirmed after nesting.`,
    `This quotation is valid until ${date(validTill)}.`,
    'Delivery, installation and transport are not included unless listed above.',
  ];
  let ny = y + 14;
  notes.forEach((t) => {
    const wrapped = doc.splitTextToSize(`•  ${t}`, W - M * 2) as string[];
    doc.text(wrapped, M, ny);
    ny += wrapped.length * 12;
  });

  /* ---------- footer on every page ---------- */
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...LINE);
    doc.line(M, H - 34, W - M, H - 34);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(`${info.companyName || 'Phinx'}  ·  Quotation ${info.quoteNumber || ''}`, M, H - 20);
    doc.text(`Page ${p} of ${pages}`, W - M, H - 20, { align: 'right' });
  }

  const fileName = `Quotation-${fileSafe(info.designName || 'design')}-${info.quoteNumber || date(today)}.pdf`;
  return { doc, fileName };
}

export function downloadQuotationPdf(estimate: Estimate, info: QuotationInfo) {
  const { doc, fileName } = buildQuotation(estimate, info);
  doc.save(fileName);
}

/** The same quotation as a file in memory (for the client link). */
export const quotationPdfBlob = (estimate: Estimate, info: QuotationInfo): Blob =>
  buildQuotation(estimate, info).doc.output('blob');

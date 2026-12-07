import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Estimate } from './estimate';
import {
  DEFAULT_QUOTE_OPTIONS,
  priceQuote,
  QuoteOptions,
  rupeesInWords,
} from './quoteOptions';

/** Your company, from Settings → Billing details (all optional). */
export interface QuotationCompany {
  name?: string;
  address?: string;
  phone?: string;
  email?: string;
  website?: string;
  gstin?: string;
  pan?: string;
  /** PNG or JPEG data URL. */
  logo?: string;
  bankName?: string;
  accountName?: string;
  accountNumber?: string;
  accountType?: string;
  ifsc?: string;
  branch?: string;
  upi?: string;
}

/** Customer / project details shown on the quotation (all optional). */
export interface QuotationInfo {
  companyName?: string;
  company?: QuotationCompany;
  options?: QuoteOptions;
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
const fmtPct = (v: number) => `${Number(v.toFixed(2))}%`;

const fileSafe = (s: string) =>
  s
    .replace(/[^\w\- ]+/g, '')
    .trim()
    .replace(/\s+/g, '-') || 'design';

/** Builds the client quotation PDF. */
function buildQuotation(estimate: Estimate, info: QuotationInfo) {
  const options = info.options ?? DEFAULT_QUOTE_OPTIONS;
  const quote = priceQuote(estimate, options);
  const company = info.company ?? {};
  const companyName = company.name || info.companyName || 'Phinx';

  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 40;
  const today = new Date();
  const validTill = new Date(today.getTime() + (options.validDays || 15) * 24 * 3600 * 1000);
  const date = (d: Date) =>
    d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  /** Starts a new page when fewer than `need` points are left above the footer. */
  const room = (y: number, need: number) => {
    if (y + need <= H - 50) return y;
    doc.addPage();
    return 60;
  };

  /* ---------- header band: your company ---------- */
  const bandH = 112;
  doc.setFillColor(...TEAL);
  doc.rect(0, 0, W, bandH, 'F');
  doc.setFillColor(...GREEN);
  doc.rect(0, bandH, W, 4, 'F');

  let textX = M;
  if (company.logo) {
    try {
      const props = doc.getImageProperties(company.logo);
      const size = 56;
      const scale = Math.min(size / props.width, size / props.height);
      const lw = props.width * scale;
      const lh = props.height * scale;
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(M, 26, size + 8, size + 8, 6, 6, 'F');
      doc.addImage(company.logo, M + 4 + (size - lw) / 2, 30 + (size - lh) / 2, lw, lh);
      textX = M + size + 20;
    } catch {
      /* logo could not be read: name only */
    }
  }
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(companyName, textX, 40);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const companyLines = [
    company.address,
    [company.phone, company.email].filter(Boolean).join('  ·  '),
    [company.gstin && `GSTIN: ${company.gstin}`, company.pan && `PAN: ${company.pan}`]
      .filter(Boolean)
      .join('  ·  '),
    company.website,
  ].filter((l): l is string => !!l && !!l.trim());
  let cy = 55;
  companyLines.forEach((l) => {
    const wrapped = (doc.splitTextToSize(l, W / 2 - (textX - M) - 10) as string[]).slice(0, 2);
    doc.text(wrapped, textX, cy);
    cy += wrapped.length * 11;
  });
  if (!companyLines.length) doc.text('Furniture & interior manufacturing', textX, 56);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text('QUOTATION', W - M, 44, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`No. ${info.quoteNumber || '-'}`, W - M, 62, { align: 'right' });
  doc.text(`Date: ${date(today)}`, W - M, 76, { align: 'right' });
  doc.text(`Valid till: ${date(validTill)}`, W - M, 90, { align: 'right' });

  /* ---------- bill to / project ---------- */
  let y = bandH + 32;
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
  quote.sheetLines.forEach((l) => {
    rows.push([
      i++,
      `${l.name}${l.thickness ? ` (${l.thickness} mm)` : ''}\n${l.parts} parts · ${l.areaM2.toFixed(2)} m² cut area`,
      `${l.sheets} sheet${l.sheets === 1 ? '' : 's'}`,
      l.rate ? rs(l.rate) : 'On request',
      l.rate ? rs(l.amount) : '-',
    ]);
  });
  quote.pieceLines.forEach((l) => {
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
    margin: { left: M, right: M, bottom: 50 },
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
  y = room(((doc as any).lastAutoTable?.finalY ?? y) + 18, 190);
  const tw = 240;
  const tx = W - M - tw;
  const line = (label: string, value: string) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(...MUTED);
    doc.text(label, tx + 12, y);
    doc.text(value, W - M - 12, y, { align: 'right' });
    y += 18;
  };
  line('Subtotal', rs(quote.subtotal));
  if (quote.discount > 0) {
    line(`Discount (${fmtPct(quote.discountRate)})`, `- ${rs(quote.discount)}`);
    line('Taxable value', rs(quote.taxable));
  }
  if (quote.gst > 0) {
    const half = quote.gstRate / 2;
    line(`CGST (${fmtPct(half)})`, rs(quote.gst / 2));
    line(`SGST (${fmtPct(half)})`, rs(quote.gst / 2));
  }
  doc.setFillColor(...TEAL);
  doc.roundedRect(tx, y - 6, tw, 30, 6, 6, 'F');
  y += 13;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(255, 255, 255);
  doc.text('Total', tx + 12, y);
  doc.text(rs(quote.total), W - M - 12, y, { align: 'right' });
  y += 28;
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.5);
  doc.setTextColor(...INK);
  const words = doc.splitTextToSize(rupeesInWords(quote.total), W - M * 2) as string[];
  doc.text(words, W - M, y, { align: 'right' });
  y += words.length * 12 + 14;

  /* ---------- bank details ---------- */
  const bank = [
    company.bankName && ['Bank', company.bankName],
    company.accountName && ['Account name', company.accountName],
    company.accountNumber && [
      'Account no.',
      `${company.accountNumber}${company.accountType ? ` (${company.accountType})` : ''}`,
    ],
    company.ifsc && ['IFSC', company.ifsc],
    company.branch && ['Branch', company.branch],
    company.upi && ['UPI', company.upi],
  ].filter((r): r is string[] => !!r);
  const heading = (title: string) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(title, M, y);
    y += 14;
  };
  if (bank.length) {
    y = room(y, 20 + bank.length * 12);
    heading('PAYMENT DETAILS');
    doc.setFontSize(8.5);
    bank.forEach(([label, value]) => {
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...MUTED);
      doc.text(label, M, y);
      doc.setTextColor(...INK);
      doc.text(value, M + 80, y);
      y += 12;
    });
    y += 10;
  }

  /* ---------- terms ---------- */
  const terms = [
    `Board quantity is estimated in full sheets of ${info.sheet.width} x ${info.sheet.height} mm; the final count is confirmed after nesting.`,
    ...options.terms.split('\n').map((t) => t.trim()).filter(Boolean),
    `This quotation is valid until ${date(validTill)}.`,
  ];
  y = room(y, 40);
  heading('TERMS & CONDITIONS');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  terms.forEach((t, k) => {
    const wrapped = doc.splitTextToSize(`${k + 1}.  ${t}`, W - M * 2) as string[];
    y = room(y, wrapped.length * 12);
    doc.text(wrapped, M, y);
    y += wrapped.length * 12;
  });

  /* ---------- signature ---------- */
  y = room(y + 30, 60);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...INK);
  doc.text(`For ${companyName}`, W - M, y, { align: 'right' });
  doc.setDrawColor(...LINE);
  doc.line(W - M - 160, y + 36, W - M, y + 36);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text('Authorised signatory', W - M, y + 48, { align: 'right' });

  /* ---------- footer on every page ---------- */
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...LINE);
    doc.line(M, H - 34, W - M, H - 34);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(`${companyName}  ·  Quotation ${info.quoteNumber || ''}`, M, H - 20);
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

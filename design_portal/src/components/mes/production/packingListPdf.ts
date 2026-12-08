import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { TrackDetail } from './types';

const INK: [number, number, number] = [20, 24, 28];
const MUTED: [number, number, number] = [100, 108, 116];

const when = (v: string | null) =>
  v
    ? new Date(v).toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '-';

/**
 * Packing list / delivery note: every packed part grouped by box, the dispatch details,
 * parts not packed yet, and signature lines for packer, driver and receiver.
 */
export function downloadPackingListPdf(track: TrackDetail, companyName?: string) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const M = 40;
  const W = doc.internal.pageSize.getWidth();
  const byNo = new Map(track.parts.map((p) => [p.no, p]));
  const packed = track.scans.filter((s) => s.stage === 'Packing');
  const packedNos = new Set(packed.map((s) => s.part_no));

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(...INK);
  doc.text('PACKING LIST', M, 50);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...MUTED);
  if (companyName) doc.text(companyName, W - M, 50, { align: 'right' });
  doc.text(new Date().toLocaleDateString('en-IN'), W - M, 64, { align: 'right' });

  const boxes = new Set(packed.map((s) => s.box_no ?? 0));
  const info: [string, string][] = [
    ['Design', track.design_name || '-'],
    ['Project no.', track.project_number || '-'],
    ['Parts packed', `${packed.length} of ${track.total}`],
    ['Boxes', String([...boxes].filter(Boolean).length || (packed.length ? 1 : 0))],
    ['Vehicle', track.vehicle_no || '-'],
    ['Driver', [track.driver_name, track.driver_phone].filter(Boolean).join(' · ') || '-'],
    ['Dispatched', when(track.dispatched_at)],
    ['Delivered', track.delivered_at ? `${when(track.delivered_at)} · ${track.received_by || ''}` : '-'],
  ];
  doc.setFontSize(9.5);
  info.forEach(([k, v], i) => {
    const x = M + (i % 2) * ((W - 2 * M) / 2);
    const y = 92 + Math.floor(i / 2) * 16;
    doc.setTextColor(...MUTED);
    doc.text(k, x, y);
    doc.setTextColor(...INK);
    doc.text(doc.splitTextToSize(v, (W - 2 * M) / 2 - 80)[0], x + 72, y);
  });

  const rows = [...packed]
    .sort((a, b) => (a.box_no ?? 9999) - (b.box_no ?? 9999) || a.part_no.localeCompare(b.part_no))
    .map((s) => {
      const p = byNo.get(s.part_no);
      return [s.box_no ? `Box ${s.box_no}` : '-', s.part_no, p?.name ?? '', p?.cabinet ?? '', p?.size ?? '', p?.material ?? ''];
    });

  autoTable(doc, {
    startY: 92 + Math.ceil(info.length / 2) * 16 + 10,
    margin: { left: M, right: M, bottom: 60 },
    head: [['Box', 'Part', 'Name', 'Cabinet', 'Size (mm)', 'Material']],
    body: rows.length ? rows : [['', '', 'Nothing packed yet', '', '', '']],
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 8.5, textColor: INK, cellPadding: 4 },
    headStyles: { fillColor: [240, 243, 245], textColor: INK, fontStyle: 'bold' },
  });

  let y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;
  const missing = track.parts.filter((p) => !packedNos.has(p.no));
  if (missing.length) {
    doc.setFontSize(9);
    doc.setTextColor(170, 90, 0);
    const text = `Not packed yet (${missing.length}): ${missing.map((p) => p.no).join(', ')}`;
    const lines = doc.splitTextToSize(text, W - 2 * M);
    doc.text(lines, M, y);
    y += lines.length * 11 + 10;
  }
  if (track.note) {
    doc.setTextColor(...MUTED);
    const lines = doc.splitTextToSize(`Note: ${track.note}`, W - 2 * M);
    doc.text(lines, M, y);
    y += lines.length * 11 + 10;
  }

  const H = doc.internal.pageSize.getHeight();
  if (y > H - 90) {
    doc.addPage();
    y = 60;
  }
  const sigY = Math.max(y + 40, H - 70);
  const colW = (W - 2 * M) / 3;
  doc.setDrawColor(160, 166, 172);
  doc.setTextColor(...MUTED);
  doc.setFontSize(9);
  ['Packed by', 'Driver', 'Received by'].forEach((label, i) => {
    const x = M + i * colW;
    doc.line(x, sigY, x + colW - 20, sigY);
    doc.text(label, x, sigY + 13);
  });

  const safe = (track.design_name || 'design').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'design';
  doc.save(`Packing-list-${safe}.pdf`);
}

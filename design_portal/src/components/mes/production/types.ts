export const STAGES = ['Cutting', 'Edge banding', 'CNC', 'Packing', 'Dispatch'] as const;
export type Stage = (typeof STAGES)[number];

export interface TrackPart {
  no: string;
  name: string;
  cabinet: string;
  size: string;
  material: string;
}

export interface TrackScan {
  part_no: string;
  stage: Stage;
  box_no: number | null;
  scanned_at: string;
  scanned_by: string;
}

export interface TrackSummary {
  design: string;
  design_name: string;
  project_number: string;
  total: number;
  counts: Record<Stage, number>;
  dispatched_at: string | null;
  delivered_at: string | null;
  updated_at: string;
}

export interface TrackDetail extends TrackSummary {
  parts: TrackPart[];
  scans: TrackScan[];
  vehicle_no: string;
  driver_name: string;
  driver_phone: string;
  received_by: string;
  note: string;
  last?: { part_no: string; stage: Stage; already: boolean };
}

/** Short status for the designs table: delivered, dispatched or the furthest stage reached. */
export function progressText(t?: TrackSummary) {
  if (!t || !t.total) return '';
  if (t.delivered_at) return 'Delivered';
  if (t.dispatched_at) return 'Dispatched';
  const reached = [...STAGES].reverse().find((s) => (t.counts?.[s] ?? 0) > 0);
  return reached ? `${reached} ${t.counts[reached]}/${t.total}` : `${t.total} parts, not started`;
}

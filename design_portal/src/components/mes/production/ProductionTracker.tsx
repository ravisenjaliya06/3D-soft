import { API_ENDPOINT } from '@/services/ApiEndPoints';
import commonService from '@/services/CommonService';
import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LuCheck, LuFileText, LuPackagePlus, LuScanLine, LuTruck, LuX } from 'react-icons/lu';
import { downloadPackingListPdf } from './packingListPdf';
import styles from './ProductionTracker.module.css';
import { STAGES, Stage, TrackDetail } from './types';

interface Props {
  designId: string;
  designName: string;
  onClose: () => void;
}

type Message = { kind: 'ok' | 'info' | 'error'; text: string } | null;

/** ISO time → value for <input type="datetime-local"> in local time. */
const toLocalInput = (v: string | null) => {
  if (!v) return '';
  const d = new Date(v);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

const errorText = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;

/**
 * Shop-floor tracking for one design: scan panel labels at each stage,
 * pack them into numbered boxes, then record dispatch and delivery.
 */
export const ProductionTracker: React.FC<Props> = ({ designId, designName, onClose }) => {
  const [track, setTrack] = useState<TrackDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [stage, setStage] = useState<Stage>('Cutting');
  const [code, setCode] = useState('');
  const [box, setBox] = useState(1);
  const [message, setMessage] = useState<Message>(null);
  const [busy, setBusy] = useState(false);
  const [delivery, setDelivery] = useState({
    vehicle_no: '',
    driver_name: '',
    driver_phone: '',
    dispatched_at: '',
    delivered_at: '',
    received_by: '',
    note: '',
  });
  const inputRef = useRef<HTMLInputElement>(null);

  const apply = useCallback((t: TrackDetail) => {
    setTrack(t);
    setDelivery({
      vehicle_no: t.vehicle_no,
      driver_name: t.driver_name,
      driver_phone: t.driver_phone,
      dispatched_at: toLocalInput(t.dispatched_at),
      delivered_at: toLocalInput(t.delivered_at),
      received_by: t.received_by,
      note: t.note,
    });
  }, []);

  useEffect(() => {
    commonService
      .get(API_ENDPOINT.PRODUCTION_DETAIL(designId))
      .then((res: { data: TrackDetail }) => {
        apply(res.data);
        const boxes = res.data.scans.map((s) => s.box_no ?? 0);
        setBox(Math.max(1, ...boxes));
      })
      .catch(() => setMessage({ kind: 'error', text: 'Could not load tracking for this design.' }))
      .finally(() => setLoading(false));
  }, [designId, apply]);

  useEffect(() => inputRef.current?.focus(), [stage, loading]);

  /** part no → stage → box (or true). */
  const marks = useMemo(() => {
    const map = new Map<string, Partial<Record<Stage, number | true>>>();
    track?.scans.forEach((s) => {
      const row = map.get(s.part_no) ?? {};
      row[s.stage] = s.box_no ?? true;
      map.set(s.part_no, row);
    });
    return map;
  }, [track]);

  const send = async (part: string, onStage: Stage, undo = false) => {
    setBusy(true);
    try {
      const res: { data: TrackDetail } = await commonService.post(API_ENDPOINT.PRODUCTION_SCAN(designId), {
        part,
        stage: onStage,
        box_no: onStage === 'Packing' ? box : null,
        undo,
      });
      apply(res.data);
      const last = res.data.last;
      if (undo) setMessage({ kind: 'info', text: `${part} removed from ${onStage}.` });
      else if (last)
        setMessage(
          last.already
            ? { kind: 'info', text: `${last.part_no} was already marked at ${onStage}.` }
            : {
                kind: 'ok',
                text: `${last.part_no} → ${onStage}${onStage === 'Packing' ? ` (box ${box})` : ''}`,
              }
        );
    } catch (err) {
      setMessage({ kind: 'error', text: errorText(err, 'Could not save this scan.') });
    } finally {
      setBusy(false);
    }
  };

  const handleScan = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = code.trim();
    if (!text || busy) return;
    setCode('');
    await send(text, stage);
    inputRef.current?.focus();
  };

  const saveDelivery = async () => {
    setBusy(true);
    try {
      const res: { data: TrackDetail } = await commonService.put(API_ENDPOINT.PRODUCTION_DELIVERY(designId), {
        ...delivery,
        dispatched_at: fromLocalInput(delivery.dispatched_at),
        delivered_at: fromLocalInput(delivery.delivered_at),
      });
      apply(res.data);
      setMessage({ kind: 'ok', text: 'Dispatch details saved.' });
    } catch (err) {
      setMessage({ kind: 'error', text: errorText(err, 'Could not save dispatch details.') });
    } finally {
      setBusy(false);
    }
  };

  const total = track?.total ?? 0;
  const field = (key: keyof typeof delivery, label: string, type = 'text') => (
    <label className={styles.field}>
      <span>{label}</span>
      <input
        type={type}
        value={delivery[key]}
        onChange={(e) => setDelivery((d) => ({ ...d, [key]: e.target.value }))}
      />
    </label>
  );

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.dialog} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className={styles.head}>
          <div>
            <span className={styles.eyebrow}>Production tracking</span>
            <h3>
              {designName}
              {track?.project_number && <small>{track.project_number}</small>}
            </h3>
          </div>
          <button type="button" className={styles.iconBtn} onClick={onClose} aria-label="Close">
            <LuX />
          </button>
        </div>

        {loading ? (
          <p className={styles.muted}>Loading…</p>
        ) : !track || !total ? (
          <div className={styles.empty}>
            <strong>No parts to track yet.</strong>
            <span>
              Open the design → Estimate → Cut list → <b>Download panel labels</b>. The printed parts
              appear here for scanning.
            </span>
          </div>
        ) : (
          <div className={styles.body}>
            <div className={styles.stages}>
              {STAGES.map((s) => {
                const n = track.counts?.[s] ?? 0;
                return (
                  <button
                    key={s}
                    type="button"
                    className={`${styles.stage} ${s === stage ? styles.stageActive : ''}`}
                    onClick={() => setStage(s)}
                  >
                    <span>{s}</span>
                    <strong>
                      {n}/{total}
                    </strong>
                    <i style={{ width: `${Math.round((n / total) * 100)}%` }} />
                  </button>
                );
              })}
            </div>

            <form className={styles.scan} onSubmit={handleScan}>
              <LuScanLine aria-hidden="true" />
              <input
                ref={inputRef}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder={`Scan a label QR or type a part no. (P-001) for ${stage}`}
                disabled={busy}
              />
              {stage === 'Packing' && (
                <div className={styles.box}>
                  <span>Box</span>
                  <input
                    type="number"
                    min={1}
                    value={box}
                    onChange={(e) => setBox(Math.max(1, Number(e.target.value) || 1))}
                  />
                  <button type="button" className={styles.secondary} onClick={() => setBox((b) => b + 1)}>
                    <LuPackagePlus aria-hidden="true" />
                    New box
                  </button>
                </div>
              )}
              <button type="submit" className={styles.primary} disabled={busy || !code.trim()}>
                Mark
              </button>
            </form>
            {message && <p className={`${styles.message} ${styles[message.kind]}`}>{message.text}</p>}

            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Part</th>
                    <th>Name</th>
                    <th>Cabinet</th>
                    <th>Size (mm)</th>
                    {STAGES.map((s) => (
                      <th key={s} className={s === stage ? styles.colActive : ''}>
                        {s}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {track.parts.map((p) => {
                    const row = marks.get(p.no) ?? {};
                    return (
                      <tr key={p.no}>
                        <td className={styles.partNo}>{p.no}</td>
                        <td>{p.name}</td>
                        <td>{p.cabinet}</td>
                        <td>
                          {p.size}
                          <small>{p.material}</small>
                        </td>
                        {STAGES.map((s) => {
                          const mark = row[s];
                          return (
                            <td key={s} className={s === stage ? styles.colActive : ''}>
                              <button
                                type="button"
                                className={`${styles.tick} ${mark ? styles.ticked : ''}`}
                                onClick={() => send(p.no, s, !!mark)}
                                disabled={busy}
                                title={mark ? `Remove from ${s}` : `Mark at ${s}`}
                              >
                                {mark ? (typeof mark === 'number' ? `#${mark}` : <LuCheck />) : ''}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <section className={styles.delivery}>
              <h4>
                <LuTruck aria-hidden="true" />
                Dispatch & delivery
              </h4>
              <div className={styles.grid}>
                {field('vehicle_no', 'Vehicle no.')}
                {field('driver_name', 'Driver')}
                {field('driver_phone', 'Driver phone', 'tel')}
                {field('dispatched_at', 'Dispatched at', 'datetime-local')}
                {field('delivered_at', 'Delivered at', 'datetime-local')}
                {field('received_by', 'Received by')}
              </div>
              <label className={styles.field}>
                <span>Note</span>
                <textarea
                  rows={2}
                  value={delivery.note}
                  onChange={(e) => setDelivery((d) => ({ ...d, note: e.target.value }))}
                />
              </label>
            </section>
          </div>
        )}

        {!loading && track && total > 0 && (
          <div className={styles.foot}>
            <button type="button" className={styles.secondary} onClick={() => downloadPackingListPdf(track)}>
              <LuFileText aria-hidden="true" />
              Packing list PDF
            </button>
            <button type="button" className={styles.primary} onClick={saveDelivery} disabled={busy}>
              Save dispatch details
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

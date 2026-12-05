import { API_ENDPOINT } from '@/services/ApiEndPoints';
import commonService from '@/services/CommonService';
import { useRouter } from 'next/router';
import { useEffect, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { notify } from '@/components/common/notify';
import {
  LuCalculator,
  LuFileDown,
  LuLayers,
  LuLoaderCircle,
  LuTriangleAlert,
  LuWrench,
  LuX,
} from 'react-icons/lu';
import { getThreeDViewOnly } from '../design/sceneSingleton';
import { MeshObjectData } from '../sceneCreator/interface';
import { RootState } from '../store';
import { buildEstimate, DEFAULT_SHEET } from '../utils/estimate';
import { downloadQuotationPdf } from '../utils/quotationPdf';
import { gettingDesignID, gettingVersionID } from '../utils/routeIds';
import styles from './EstimatePanel.module.css';

const money = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

/** Live sheet-based price estimate for the open design (bottom-left button). */
export default function EstimatePanel() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(DEFAULT_SHEET);
  const objects = useSelector((s: RootState) => s.data.objects) as MeshObjectData[];

  // Sheet size of this design (Settings → nesting sheet). Read once when first opened.
  const [sheetLoaded, setSheetLoaded] = useState(false);
  useEffect(() => {
    if (!open || sheetLoaded) return;
    const designId = gettingDesignID();
    if (!designId) return;
    setSheetLoaded(true);
    commonService
      .get(API_ENDPOINT.GET_DESIGN_SETTINGS(designId))
      .then((res: { status: number; data?: { sheet_width?: number; sheet_height?: number } }) => {
        const w = Number(res?.data?.sheet_width);
        const h = Number(res?.data?.sheet_height);
        if (res?.status === 200 && w > 0 && h > 0) setSheet({ width: w, height: h });
      })
      .catch(() => undefined);
  }, [open, sheetLoaded]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const estimate = useMemo(
    () => (open ? buildEstimate(objects, sheet) : null),
    [open, objects, sheet]
  );
  const isEmpty = !!estimate && !estimate.sheetLines.length && !estimate.pieceLines.length;

  const [downloading, setDownloading] = useState(false);
  const handleDownload = async () => {
    const designId = gettingDesignID();
    if (!estimate || !designId || downloading) return;
    setDownloading(true);
    try {
      // Customer / project details and the company name (read only).
      const [designRes, userRes] = await Promise.all([
        commonService.get(API_ENDPOINT.GET_DESIGN_DETAILS(designId)).catch(() => null),
        commonService.get(API_ENDPOINT.GET_USER_DETAILS).catch(() => null),
      ]);
      const d = (designRes?.status === 200 ? designRes.data : {}) as Record<string, string>;
      const u = (userRes?.status === 200 ? userRes.data : {}) as Record<string, string>;

      // Picture of the room as it is on screen now.
      let image: string | undefined;
      const view = getThreeDViewOnly(designId, gettingVersionID());
      if (view?.renderer && view.scene && view.camera) {
        view.renderer.render(view.scene, view.camera);
        image = view.renderer.domElement.toDataURL('image/png');
      }

      downloadQuotationPdf(estimate, {
        companyName: u.organization_display_name || u.selected_organization_name,
        designName: d.design_name,
        quoteNumber: d.project_code || `Q-${designId.slice(0, 8).toUpperCase()}`,
        projectType: d.project_type,
        orderNumber: d.order_number,
        customerName: d.customer_name,
        customerCompany: d.customer_company,
        customerAddress: d.customer_address,
        customerGstin: d.customer_gstin,
        customerContact: d.customer_contact,
        customerEmail: d.customer_email,
        sheet,
        image,
      });
    } catch (err) {
      console.error('Quotation PDF failed:', err);
      notify('Could not create the quotation. Please try again.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className={styles.trigger}
        onClick={() => setOpen((v) => !v)}
        title="Price estimate"
        aria-label="Price estimate"
        aria-expanded={open}
      >
        <LuCalculator aria-hidden="true" />
        <span>Estimate</span>
      </button>

      {open && estimate && (
        <div
          className={styles.panel}
          role="dialog"
          aria-label="Price estimate"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className={styles.head}>
            <div>
              <span className={styles.eyebrow}>Live estimate</span>
              <h3>{money.format(estimate.total)}</h3>
              <p className={styles.sub}>
                {estimate.totalSheets} sheet{estimate.totalSheets === 1 ? '' : 's'} · {sheet.width}×
                {sheet.height} mm
              </p>
            </div>
            <button
              type="button"
              className={styles.close}
              onClick={() => setOpen(false)}
              aria-label="Close"
            >
              <LuX aria-hidden="true" />
            </button>
          </div>

          <div className={styles.body}>
            {isEmpty && (
              <p className={styles.empty}>Add furniture to the room to see its price.</p>
            )}

            {estimate.sheetLines.length > 0 && (
              <section>
                <span className={styles.section}>
                  <LuLayers aria-hidden="true" /> Boards
                </span>
                <ul className={styles.list}>
                  {estimate.sheetLines.map((l) => (
                    <li key={l.materialId}>
                      <div className={styles.lineMain}>
                        <span className={styles.lineName} title={l.name}>
                          {l.name}
                          {l.thickness ? <em>{l.thickness} mm</em> : null}
                        </span>
                        <span className={styles.lineMeta}>
                          {l.sheets} sheet{l.sheets === 1 ? '' : 's'} × {l.rate ? money.format(l.rate) : '—'}
                          {' · '}
                          {l.parts} parts, {l.areaM2.toFixed(2)} m²
                        </span>
                      </div>
                      <span className={l.rate ? styles.amount : styles.noPrice}>
                        {l.rate ? money.format(l.amount) : 'No price'}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {estimate.pieceLines.length > 0 && (
              <section>
                <span className={styles.section}>
                  <LuWrench aria-hidden="true" /> Hardware
                </span>
                <ul className={styles.list}>
                  {estimate.pieceLines.map((l) => (
                    <li key={l.materialId}>
                      <div className={styles.lineMain}>
                        <span className={styles.lineName} title={l.name}>
                          {l.name}
                        </span>
                        <span className={styles.lineMeta}>
                          {l.qty} × {l.rate ? money.format(l.rate) : '—'} · {l.type}
                        </span>
                      </div>
                      <span className={l.rate ? styles.amount : styles.noPrice}>
                        {l.rate ? money.format(l.amount) : 'No price'}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          {!isEmpty && (
            <div className={styles.totals}>
              <div>
                <span>Subtotal</span>
                <span>{money.format(estimate.subtotal)}</span>
              </div>
              <div>
                <span>Tax</span>
                <span>{money.format(estimate.tax)}</span>
              </div>
              <div className={styles.grand}>
                <span>Total</span>
                <span>{money.format(estimate.total)}</span>
              </div>
            </div>
          )}

          {estimate.missingPrices > 0 && (
            <button
              type="button"
              className={styles.warn}
              onClick={() => router.push('/material')}
            >
              <LuTriangleAlert aria-hidden="true" />
              {estimate.missingPrices} material{estimate.missingPrices === 1 ? ' has' : 's have'} no
              price. Set it in Materials →
            </button>
          )}

          {!isEmpty && (
            <button
              type="button"
              className={styles.download}
              onClick={handleDownload}
              disabled={downloading}
            >
              {downloading ? (
                <LuLoaderCircle className={styles.spin} aria-hidden="true" />
              ) : (
                <LuFileDown aria-hidden="true" />
              )}
              {downloading ? 'Preparing quotation…' : 'Download quotation (PDF)'}
            </button>
          )}

          <p className={styles.note}>
            Approximate. The exact sheet count comes from nesting.
          </p>
        </div>
      )}
    </>
  );
}

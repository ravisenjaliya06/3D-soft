import { notify } from '@/components/common/notify';
import { useExclusivePopup } from '@/components/common/useExclusivePopup';
import { API_ENDPOINT } from '@/services/ApiEndPoints';
import commonService from '@/services/CommonService';
import { useRouter } from 'next/router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LuCalculator,
  LuFileDown,
  LuLayers,
  LuLoaderCircle,
  LuSheet,
  LuTag,
  LuTriangleAlert,
  LuWrench,
  LuX,
} from 'react-icons/lu';
import { useSelector } from 'react-redux';
import { getThreeDViewOnly } from '../design/sceneSingleton';
import { MeshObjectData } from '../sceneCreator/interface';
import { RootState, store } from '../store';
import { buildBoq, downloadBoqExcel, downloadBoqPdf } from '../utils/boq';
import { buildEstimate, cutListCsv, DEFAULT_SHEET } from '../utils/estimate';
import { downloadLabelsPdf, panelParts } from '../utils/labelsPdf';
import {
  downloadQuotationPdf,
  QuotationCompany,
  QuotationInfo,
  quotationPdfBlob,
} from '../utils/quotationPdf';
import {
  DEFAULT_QUOTE_OPTIONS,
  DEFAULT_TERMS,
  loadQuoteOptions,
  priceQuote,
  QuoteOptions,
  saveQuoteOptions,
} from '../utils/quoteOptions';
import { gettingDesignID, gettingVersionID } from '../utils/routeIds';
import { exportSceneForShare } from '../utils/shareScene';
import styles from './EstimatePanel.module.css';
import ShareLinks from './ShareLinks';

const money = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

/** The company logo as a data URL for the PDF (PNG / JPEG only); none if it cannot be read. */
async function logoDataUrl(path?: string): Promise<string | undefined> {
  if (!path) return undefined;
  const url = /^https?:/.test(path)
    ? path
    : `${process.env.NEXT_PUBLIC_PUBLIC_API}/${path.replace(/^\/+/, '')}`;
  try {
    const blob = await (await fetch(url)).blob();
    if (!/image\/(png|jpe?g)/.test(blob.type)) return undefined;
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => resolve(undefined);
      reader.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}

/** Live sheet-based price estimate for the open design (bottom-left button). */
export default function EstimatePanel() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  useExclusivePopup('estimate', open, close);
  const [sheet, setSheet] = useState(DEFAULT_SHEET);
  const [tab, setTab] = useState<'price' | 'cut'>('price');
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

  // Margin, discount, GST and terms: remembered in this browser.
  const [options, setOptions] = useState<QuoteOptions>(DEFAULT_QUOTE_OPTIONS);
  const [showOptions, setShowOptions] = useState(false);
  useEffect(() => setOptions(loadQuoteOptions()), []);
  const changeOptions = (patch: Partial<QuoteOptions>) => {
    const next = { ...options, ...patch };
    setOptions(next);
    saveQuoteOptions(next);
  };
  const quote = useMemo(() => (estimate ? priceQuote(estimate, options) : null), [estimate, options]);

  const [downloading, setDownloading] = useState(false);
  const quotationInfo = async (designId: string): Promise<QuotationInfo> => {
    // Customer / project details and your company (Settings → Billing details), read only.
    const [designRes, userRes, orgRes] = await Promise.all([
      commonService.get(API_ENDPOINT.GET_DESIGN_DETAILS(designId)).catch(() => null),
      commonService.get(API_ENDPOINT.GET_USER_DETAILS).catch(() => null),
      commonService.get(API_ENDPOINT.GET_ORGANIZATION_DETAILS).catch(() => null),
    ]);
    const d = (designRes?.status === 200 ? designRes.data : {}) as Record<string, string>;
    const u = (userRes?.status === 200 ? userRes.data : {}) as Record<string, string>;
    const o = (orgRes?.status === 200 ? orgRes.data : {}) as Record<string, string>;
    const company: QuotationCompany = {
      name: o.company_name || o.display_name,
      address: o.company_address,
      phone: o.company_phone,
      email: o.company_email,
      website: o.company_website,
      gstin: o.company_gstin,
      pan: o.company_pan,
      logo: await logoDataUrl(o.logo),
      bankName: o.bank_name,
      accountName: o.account_name,
      accountNumber: o.account_number,
      accountType: o.account_type,
      ifsc: o.ifsc_code,
      branch: o.branch_name,
      upi: o.upi_id,
    };

    // Picture of the room as it is on screen now.
    let image: string | undefined;
    const view = getThreeDViewOnly(designId, gettingVersionID());
    if (view?.renderer && view.scene && view.camera) {
      view.renderer.render(view.scene, view.camera);
      image = view.renderer.domElement.toDataURL('image/png');
    }

    return {
      company,
      options,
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
    };
  };

  /** Frozen copy of what is on screen, for the client link. */
  const buildShare = async () => {
    const designId = gettingDesignID();
    const view = designId ? getThreeDViewOnly(designId, gettingVersionID()) : null;
    if (!estimate || !designId || !view?.scene) throw new Error('Design not ready');
    const info = await quotationInfo(designId);
    return {
      model: await exportSceneForShare(
        view.scene,
        store.getState().data.objects as MeshObjectData[]
      ),
      pdf: quotationPdfBlob(estimate, info),
      total: priceQuote(estimate, options).total,
      company: info.company?.name || info.companyName || '',
    };
  };

  const handleDownload = async () => {
    const designId = gettingDesignID();
    if (!estimate || !designId || downloading) return;
    setDownloading(true);
    try {
      downloadQuotationPdf(estimate, await quotationInfo(designId));
    } catch (err) {
      console.error('Quotation PDF failed:', err);
      notify('Could not create the quotation. Please try again.');
    } finally {
      setDownloading(false);
    }
  };

  /** BOQ: one line per cabinet plus material summary, as Excel or PDF. */
  const handleBoq = async (format: 'xlsx' | 'pdf') => {
    const designId = gettingDesignID();
    if (!designId || downloading) return;
    setDownloading(true);
    try {
      const [designRes, orgRes] = await Promise.all([
        commonService.get(API_ENDPOINT.GET_DESIGN_DETAILS(designId)).catch(() => null),
        commonService.get(API_ENDPOINT.GET_ORGANIZATION_DETAILS).catch(() => null),
      ]);
      const d = (designRes?.status === 200 ? designRes.data : {}) as Record<string, string>;
      const o = (orgRes?.status === 200 ? orgRes.data : {}) as Record<string, string>;
      const info = {
        companyName: o.company_name || o.display_name,
        designName: d.design_name,
        customerName: d.customer_name || d.customer_company,
        number: d.project_code || `D-${designId.slice(0, 6).toUpperCase()}`,
      };
      const boq = buildBoq(objects, sheet, options);
      if (format === 'xlsx') downloadBoqExcel(boq, info);
      else downloadBoqPdf(boq, info);
    } catch (err) {
      console.error('BOQ failed:', err);
      notify('Could not create the BOQ. Please try again.');
    } finally {
      setDownloading(false);
    }
  };

  /** Stickers for every board part: size, material, edge banding and a QR code. */
  const handleLabels = async () => {
    const designId = gettingDesignID();
    if (!designId || downloading) return;
    setDownloading(true);
    try {
      const res = await commonService.get(API_ENDPOINT.GET_DESIGN_DETAILS(designId)).catch(() => null);
      const d = (res?.status === 200 ? res.data : {}) as Record<string, string>;
      // Let the button show "Preparing" before the QR codes are drawn.
      await new Promise((r) => setTimeout(r, 30));
      const number = d.project_code || `D-${designId.slice(0, 6).toUpperCase()}`;
      const done = downloadLabelsPdf(objects, {
        designName: d.design_name,
        customerName: d.customer_name,
        number,
      });
      if (!done) notify('No board parts to label yet.');
      // The printed parts become the list the shop floor scans (Production → Track).
      else
        commonService
          .put(API_ENDPOINT.PRODUCTION_PARTS(designId), {
            project_number: number,
            parts: panelParts(objects).map((p) => ({
              no: p.no,
              name: p.name,
              cabinet: p.cabinet,
              size: `${p.length} x ${p.width} x ${p.thickness}`,
              material: p.material,
            })),
          })
          .catch((err: unknown) => console.error('Saving production parts failed:', err));
    } catch (err) {
      console.error('Labels PDF failed:', err);
      notify('Could not create the labels. Please try again.');
    } finally {
      setDownloading(false);
    }
  };

  const handleCsv = () => {
    if (!estimate) return;
    // The BOM makes Excel read the file as UTF-8.
    const blob = new Blob(['\ufeff' + cutListCsv(estimate.cutList)], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `cut-list-${(gettingDesignID() || 'design').slice(0, 8)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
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
              <h3>{money.format(quote?.total ?? estimate.total)}</h3>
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

          {!isEmpty && (
            <div className={styles.tabs} role="tablist">
              {(['price', 'cut'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  className={styles.tab}
                  onClick={() => setTab(t)}
                >
                  {t === 'price' ? 'Price' : 'Cut list'}
                </button>
              ))}
            </div>
          )}

          <div className={styles.body}>
            {tab === 'cut' &&
              estimate.cutList.map((g) => (
                <section key={g.key}>
                  <span className={styles.section}>
                    <LuLayers aria-hidden="true" /> {g.material}
                    {g.thickness ? ` · ${g.thickness} mm` : ''}
                  </span>
                  <table className={styles.cutTable}>
                    <thead>
                      <tr>
                        <th>Part</th>
                        <th>Length × Width (mm)</th>
                        <th>Qty</th>
                      </tr>
                    </thead>
                    <tbody>
                      {g.parts.map((p) => (
                        <tr key={`${p.name}|${p.length}|${p.width}`}>
                          <td title={p.name}>{p.name}</td>
                          <td>
                            {p.length} × {p.width}
                          </td>
                          <td>{p.qty}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              ))}

            {isEmpty && <p className={styles.empty}>Add furniture to the room to see its price.</p>}

            {tab === 'price' && estimate.sheetLines.length > 0 && (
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
                          {l.sheets} sheet{l.sheets === 1 ? '' : 's'} ×{' '}
                          {l.rate ? money.format(l.rate) : '—'}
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

            {tab === 'price' && estimate.pieceLines.length > 0 && (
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

          {tab === 'price' && !isEmpty && quote && (
            <div className={styles.totals}>
              <div>
                <span>Subtotal{options.margin > 0 ? ` (incl. ${options.margin}% margin)` : ''}</span>
                <span>{money.format(quote.subtotal)}</span>
              </div>
              {quote.discount > 0 && (
                <div>
                  <span>Discount ({quote.discountRate}%)</span>
                  <span>− {money.format(quote.discount)}</span>
                </div>
              )}
              {quote.gst > 0 && (
                <div>
                  <span>GST ({quote.gstRate}%)</span>
                  <span>{money.format(quote.gst)}</span>
                </div>
              )}
              <div className={styles.grand}>
                <span>Total</span>
                <span>{money.format(quote.total)}</span>
              </div>
            </div>
          )}

          {tab === 'price' && !isEmpty && (
            <div className={styles.quoteOptions}>
              <button
                type="button"
                className={styles.optionsToggle}
                aria-expanded={showOptions}
                onClick={() => setShowOptions((v) => !v)}
              >
                Quotation options {showOptions ? '▴' : '▾'}
              </button>
              {showOptions && (
                <>
                  <div className={styles.optionGrid}>
                    {(
                      [
                        ['margin', 'Margin %', 500],
                        ['discount', 'Discount %', 100],
                        ['gst', 'GST %', 28],
                        ['validDays', 'Valid (days)', 365],
                      ] as const
                    ).map(([key, label, max]) => (
                      <label key={key}>
                        <span>{label}</span>
                        <input
                          type="number"
                          min={0}
                          max={max}
                          step={key === 'validDays' ? 1 : 0.5}
                          value={options[key]}
                          onChange={(e) =>
                            changeOptions({
                              [key]: Math.min(Math.max(Number(e.target.value) || 0, 0), max),
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <label className={styles.termsField}>
                    <span>Terms (one per line)</span>
                    <textarea
                      rows={5}
                      value={options.terms}
                      onChange={(e) => changeOptions({ terms: e.target.value })}
                    />
                  </label>
                  <button
                    type="button"
                    className={styles.resetTerms}
                    onClick={() => changeOptions({ terms: DEFAULT_TERMS })}
                  >
                    Reset terms
                  </button>
                  <p className={styles.optionsNote}>
                    Company name, logo, address and bank details come from Settings → Billing
                    details.
                  </p>
                </>
              )}
            </div>
          )}

          {tab === 'price' && estimate.missingPrices > 0 && (
            <button type="button" className={styles.warn} onClick={() => router.push('/material')}>
              <LuTriangleAlert aria-hidden="true" />
              {estimate.missingPrices} material{estimate.missingPrices === 1 ? ' has' : 's have'} no
              price. Set it in Materials →
            </button>
          )}

          {tab === 'cut' && estimate.cutList.length > 0 && (
            <button type="button" className={styles.download} onClick={handleCsv}>
              <LuFileDown aria-hidden="true" />
              Download cut list (CSV)
            </button>
          )}

          {tab === 'cut' && estimate.cutList.length > 0 && (
            <button
              type="button"
              className={styles.download}
              onClick={handleLabels}
              disabled={downloading}
            >
              {downloading ? (
                <LuLoaderCircle className={styles.spin} aria-hidden="true" />
              ) : (
                <LuTag aria-hidden="true" />
              )}
              {downloading ? 'Preparing labels…' : 'Download panel labels (PDF)'}
            </button>
          )}

          {tab === 'price' && !isEmpty && (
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

          {tab === 'price' && !isEmpty && (
            <div className={styles.boqRow}>
              <button
                type="button"
                className={styles.download}
                onClick={() => handleBoq('xlsx')}
                disabled={downloading}
              >
                <LuSheet aria-hidden="true" />
                BOQ (Excel)
              </button>
              <button
                type="button"
                className={styles.download}
                onClick={() => handleBoq('pdf')}
                disabled={downloading}
              >
                <LuFileDown aria-hidden="true" />
                BOQ (PDF)
              </button>
            </div>
          )}

          {tab === 'price' && !isEmpty && (
            <ShareLinks
              designId={gettingDesignID() || ''}
              disabled={downloading}
              build={buildShare}
            />
          )}

          <p className={styles.note}>
            {tab === 'price'
              ? 'Approximate. The exact sheet count comes from nesting.'
              : 'Finished sizes from the 3D model. Check edge banding allowance before cutting.'}
          </p>
        </div>
      )}
    </>
  );
}

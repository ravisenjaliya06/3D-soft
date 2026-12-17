import { API_ENDPOINT } from '@/services/ApiEndPoints';
import commonService from '@/services/CommonService';
import type React from 'react';
import { useRef, useState } from 'react';
import { LuDownload, LuFileSpreadsheet, LuUpload, LuX } from 'react-icons/lu';
import { toast } from 'react-toastify';
import * as XLSX from 'xlsx';
import styles from './PriceImport.module.css';

/** One price-list row sent to the server. */
interface PriceRow {
  name: string;
  company?: string;
  sell_price?: string | number;
  default_cost?: string | number;
  default_tax_rate?: string | number;
}

type Change = { from: number; to: number };
interface ResultLine {
  row: number;
  name: string;
  id?: string;
  material?: string;
  type?: string;
  company?: string;
  count?: number;
  reason?: string;
  changes?: Record<string, Change>;
}
interface ImportResult {
  applied: boolean;
  updated: ResultLine[];
  unchanged: ResultLine[];
  not_found: ResultLine[];
  ambiguous: ResultLine[];
}

/** Header words a supplier sheet may use for each column (lower case). */
const COLUMNS: Record<keyof PriceRow, string[]> = {
  name: ['name', 'material', 'material name', 'item', 'item name', 'product', 'product name', 'description'],
  company: ['company', 'brand', 'make', 'supplier', 'manufacturer'],
  sell_price: ['sell price', 'selling price', 'sale price', 'price', 'rate', 'mrp', 'unit price', 'sp'],
  default_cost: ['cost', 'cost price', 'purchase price', 'buy price', 'net rate', 'dealer price', 'cp'],
  default_tax_rate: ['gst', 'gst %', 'gst%', 'gst rate', 'tax', 'tax %', 'tax%', 'tax rate'],
};

const FIELD_LABEL: Record<string, string> = {
  sell_price: 'Sell price',
  default_cost: 'Cost',
  default_tax_rate: 'GST %',
};

const clean = (v: unknown) =>
  String(v ?? '')
    .toLowerCase()
    .replace(/[()₹.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Finds the header row (first of the top 15 rows with a name column) and maps the columns. */
function readRows(sheet: XLSX.WorkSheet): PriceRow[] {
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true });
  for (let h = 0; h < Math.min(grid.length, 15); h++) {
    const header = (grid[h] ?? []).map(clean);
    const col: Partial<Record<keyof PriceRow, number>> = {};
    (Object.keys(COLUMNS) as (keyof PriceRow)[]).forEach((key) => {
      const i = header.findIndex((cell) => COLUMNS[key].includes(cell));
      if (i >= 0) col[key] = i;
    });
    const hasPrice =
      col.sell_price !== undefined || col.default_cost !== undefined || col.default_tax_rate !== undefined;
    if (col.name === undefined || !hasPrice) continue;

    return grid
      .slice(h + 1)
      .map((cells) => {
        const at = (key: keyof PriceRow) => (col[key] === undefined ? undefined : cells[col[key]!]);
        return {
          name: String(at('name') ?? '').trim(),
          company: String(at('company') ?? '').trim() || undefined,
          sell_price: at('sell_price') as string | number | undefined,
          default_cost: at('default_cost') as string | number | undefined,
          default_tax_rate: at('default_tax_rate') as string | number | undefined,
        };
      })
      .filter((r) => r.name);
  }
  return [];
}

/** Empty sheet with the columns the import understands. */
function downloadTemplate() {
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Name', 'Company', 'Sell price', 'Cost', 'GST %'],
    ['Example: White 18mm MR Ply', 'Example: Century', 2850, 2400, 18],
  ]);
  sheet['!cols'] = [{ wch: 34 }, { wch: 18 }, { wch: 12 }, { wch: 12 }, { wch: 8 }];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Price list');
  XLSX.writeFile(book, 'Phinx-price-list-template.xlsx');
}

const money = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 2 });

interface PriceImportProps {
  /** Called after prices were saved, to reload the table. */
  onApplied: () => void;
}

/**
 * Supplier price list import: pick an Excel / CSV file, see what changes, then apply.
 * Rows are matched to materials by name (and company when the sheet has one).
 */
export const PriceImport: React.FC<PriceImportProps> = ({ onApplied }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<PriceRow[]>([]);
  const [result, setResult] = useState<ImportResult | null>(null);

  const reset = () => {
    setFileName('');
    setRows([]);
    setResult(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const close = () => {
    if (busy) return;
    setOpen(false);
    reset();
  };

  const send = async (list: PriceRow[], apply: boolean) => {
    const response = await commonService.post(API_ENDPOINT.IMPORT_MATERIAL_PRICES, { rows: list, apply });
    return response?.data as ImportResult;
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setResult(null);
    try {
      const book = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const parsed = book.SheetNames.flatMap((n) => readRows(book.Sheets[n]));
      setFileName(file.name);
      setRows(parsed);
      if (!parsed.length) {
        toast.error('No price rows found. The sheet needs a Name column and a Price / Cost / GST column.');
        return;
      }
      setResult(await send(parsed, false));
    } catch {
      toast.error('Could not read this file. Use .xlsx, .xls or .csv.');
    } finally {
      setBusy(false);
    }
  };

  const handleApply = async () => {
    if (!result?.updated.length) return;
    setBusy(true);
    try {
      const done = await send(rows, true);
      toast.success(`${done.updated.length} material price${done.updated.length === 1 ? '' : 's'} updated.`);
      onApplied();
      setOpen(false);
      reset();
    } catch {
      toast.error('Prices could not be saved. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className={styles.trigger} onClick={() => setOpen(true)} title="Import supplier price list">
        <LuFileSpreadsheet aria-hidden="true" />
        Import prices
      </button>

      {open && (
        <div className={styles.overlay} onClick={close}>
          <div className={styles.dialog} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className={styles.head}>
              <div>
                <h3>Import price list</h3>
                <p>Upload the supplier Excel. Prices are matched to your materials by name.</p>
              </div>
              <button type="button" className={styles.iconBtn} onClick={close} aria-label="Close">
                <LuX />
              </button>
            </div>

            <div className={styles.pick}>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFile}
                hidden
              />
              <button
                type="button"
                className={styles.primary}
                onClick={() => fileRef.current?.click()}
                disabled={busy}
              >
                <LuUpload aria-hidden="true" />
                {fileName ? 'Choose another file' : 'Choose Excel / CSV'}
              </button>
              <button type="button" className={styles.link} onClick={downloadTemplate}>
                <LuDownload aria-hidden="true" />
                Sample sheet
              </button>
              {fileName && (
                <span className={styles.fileName}>
                  {fileName} · {rows.length} rows
                </span>
              )}
            </div>

            <p className={styles.hint}>
              Columns read: <b>Name</b> (required), Company / Brand, Sell price / Price / Rate / MRP, Cost /
              Purchase price, GST %. Empty cells keep the old value.
            </p>

            {busy && <p className={styles.hint}>Working…</p>}

            {result && !busy && (
              <>
                <div className={styles.counts}>
                  <span className={styles.good}>{result.updated.length} to update</span>
                  <span>{result.unchanged.length} same price</span>
                  <span className={styles.warn}>{result.not_found.length} not found</span>
                  {result.ambiguous.length > 0 && (
                    <span className={styles.warn}>{result.ambiguous.length} more than one match</span>
                  )}
                </div>

                {result.updated.length > 0 && (
                  <div className={styles.tableWrap}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th>Material</th>
                          <th>Company</th>
                          <th>Change</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.updated.map((l) => (
                          <tr key={`${l.row}-${l.id ?? ''}`}>
                            <td>
                              {l.material}
                              <small>{l.type}</small>
                            </td>
                            <td>{l.company || '-'}</td>
                            <td>
                              {Object.entries(l.changes ?? {}).map(([field, c]) => (
                                <div key={field}>
                                  {FIELD_LABEL[field] ?? field}: <s>{money(c.from)}</s> → <b>{money(c.to)}</b>
                                </div>
                              ))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {(result.not_found.length > 0 || result.ambiguous.length > 0) && (
                  <details className={styles.missing}>
                    <summary>Rows not used</summary>
                    <ul>
                      {result.not_found.map((l) => (
                        <li key={`n${l.row}`}>
                          Row {l.row}: {l.name} — {l.reason ?? 'no material with this name'}
                        </li>
                      ))}
                      {result.ambiguous.map((l) => (
                        <li key={`a${l.row}`}>
                          Row {l.row}: {l.name} — {l.count} materials have this name (add a Company column)
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </>
            )}

            <div className={styles.foot}>
              <button type="button" className={styles.secondary} onClick={close} disabled={busy}>
                Cancel
              </button>
              <button
                type="button"
                className={styles.primary}
                onClick={handleApply}
                disabled={busy || !result?.updated.length}
              >
                Apply {result?.updated.length ? `${result.updated.length} ` : ''}price{' '}
                {result?.updated.length === 1 ? 'change' : 'changes'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

import { Estimate } from './estimate';

/** Choices for the client quotation, kept in this browser for the next quotation. */
export interface QuoteOptions {
  /** Added to every rate; the client sees only the final rate. */
  margin: number;
  discount: number;
  /** GST on the amount after discount; split in CGST and SGST. 0 = no GST. */
  gst: number;
  validDays: number;
  terms: string;
}

export const DEFAULT_TERMS = [
  '50% advance with the order, balance before delivery.',
  'Delivery within 30 working days from order confirmation and final measurements.',
  'Prices include material, hardware and fitting. Transport, civil, electrical and plumbing work are extra.',
  '1 year warranty on hardware against manufacturing defects.',
  'Colour and texture of laminates may vary slightly from the picture.',
].join('\n');

export const DEFAULT_QUOTE_OPTIONS: QuoteOptions = {
  margin: 0,
  discount: 0,
  gst: 18,
  validDays: 15,
  terms: DEFAULT_TERMS,
};

const KEY = 'phinx-quote-options';

export function loadQuoteOptions(): QuoteOptions {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { ...DEFAULT_QUOTE_OPTIONS, ...saved };
  } catch {
    return DEFAULT_QUOTE_OPTIONS;
  }
}

export function saveQuoteOptions(options: QuoteOptions) {
  try {
    localStorage.setItem(KEY, JSON.stringify(options));
  } catch {
    /* private mode: the options just are not remembered */
  }
}

const pct = (v: number, max = 100) => Math.min(Math.max(Number(v) || 0, 0), max);

/** The estimate as the client sees it: margin in the rates, then discount and GST. */
export function priceQuote(estimate: Estimate, options: QuoteOptions) {
  const up = 1 + pct(options.margin, 500) / 100;
  const sheetLines = estimate.sheetLines.map((l) => ({
    ...l,
    rate: l.rate * up,
    amount: l.amount * up,
  }));
  const pieceLines = estimate.pieceLines.map((l) => ({
    ...l,
    rate: l.rate * up,
    amount: l.amount * up,
  }));
  const subtotal = estimate.subtotal * up;
  const discountRate = pct(options.discount);
  const discount = (subtotal * discountRate) / 100;
  const taxable = subtotal - discount;
  const gstRate = pct(options.gst, 28);
  const gst = (taxable * gstRate) / 100;
  return {
    sheetLines,
    pieceLines,
    subtotal,
    discountRate,
    discount,
    taxable,
    gstRate,
    gst,
    total: taxable + gst,
  };
}
export type PricedQuote = ReturnType<typeof priceQuote>;

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven',
  'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const upTo99 = (n: number) =>
  n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
const upTo999 = (n: number) =>
  [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : '', upTo99(n % 100)].filter(Boolean).join(' ');

/** Indian style: 12,34,567 -> "Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven". */
export function rupeesInWords(amount: number) {
  let n = Math.round(Math.max(amount, 0));
  if (n === 0) return 'Rupees Zero only';
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7);
  n %= 1e7;
  const lakh = Math.floor(n / 1e5);
  n %= 1e5;
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  if (crore) parts.push(`${crore >= 1000 ? crore : upTo999(crore)} Crore`);
  if (lakh) parts.push(`${upTo99(lakh)} Lakh`);
  if (thousand) parts.push(`${upTo99(thousand)} Thousand`);
  if (n) parts.push(upTo999(n));
  return `Rupees ${parts.join(' ')} only`;
}

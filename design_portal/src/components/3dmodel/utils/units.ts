/**
 * Unit used to *show* sizes (item list, distance lines). Inputs, saved data, the cut
 * list and quotations stay in mm, so manufacturing sizes never depend on this choice.
 */
export type DisplayUnit = 'mm' | 'inch' | 'feet';

export const DISPLAY_UNITS: DisplayUnit[] = ['mm', 'inch', 'feet'];

const KEY = 'phinx-display-unit';
const MM_PER_INCH = 25.4;

export const getDisplayUnit = (): DisplayUnit => {
  try {
    const unit = localStorage.getItem(KEY) as DisplayUnit;
    return DISPLAY_UNITS.includes(unit) ? unit : 'mm';
  } catch {
    return 'mm';
  }
};

export const setDisplayUnit = (unit: DisplayUnit) => {
  try {
    localStorage.setItem(KEY, unit);
  } catch {
    // Storage blocked: the choice just won't be remembered.
  }
};

const bare = (mm: number, unit: DisplayUnit) => {
  if (unit === 'mm') return String(Math.round(mm));
  const inches = Math.round((mm / MM_PER_INCH) * 10) / 10;
  if (unit === 'inch') return `${inches}"`;
  const feet = Math.floor(inches / 12);
  return `${feet}' ${Math.round((inches - feet * 12) * 10) / 10}"`;
};

export const formatLength = (mm: number, unit = getDisplayUnit()) =>
  unit === 'mm' ? `${bare(mm, unit)} mm` : bare(mm, unit);

export const formatSize = (mm: number[], unit = getDisplayUnit()) =>
  mm.map((n) => bare(n, unit)).join(' × ') + (unit === 'mm' ? ' mm' : '');

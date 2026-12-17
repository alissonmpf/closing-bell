import { locale } from './i18n.ts';

const percentFormat = new Intl.NumberFormat(locale, { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const priceFormat = new Intl.NumberFormat(locale, { style: 'currency', currency: 'BRL' });
const moneyFormat = new Intl.NumberFormat(locale, { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 });
const pointsFormat = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const countFormat = new Intl.NumberFormat(locale);
const dateFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const longDateFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export const percent = (n: number | null) => (n === null ? '–' : percentFormat.format(n));
export const price = (n: number) => priceFormat.format(n);
export const money = (n: number) => moneyFormat.format(n);
export const points = (n: number) => pointsFormat.format(n);
export const count = (n: number) => countFormat.format(n);
export const date = (iso: string) => dateFormat.format(new Date(iso));
export const longDate = (iso: string) => longDateFormat.format(new Date(iso));

// The diverging color scale has three steps each way from a neutral band of ±0.5%.
const STEPS = [0.005, 0.02, 0.04];
export const LEGEND = [-0.04, -0.02, -0.005, 0.005, 0.02, 0.04];

/** -3 to 3: how far a change sits from zero on the color scale. */
export function step(change: number | null) {
  if (change === null) return 0;
  const size = STEPS.filter((s) => Math.abs(change) >= s).length;
  return Math.sign(change) * size;
}

export const tone = (change: number | null) => (change === null || Math.abs(change) < 0.00005 ? 'flat' : change > 0 ? 'up' : 'down');

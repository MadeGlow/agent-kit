/** Integer USD cents as "$X.XX" (e.g. 4500 -> "$45.00"). Non-numbers render as "price not listed". */
export function formatPrice(cents: unknown): string {
  if (typeof cents !== 'number' || !Number.isFinite(cents)) return 'price not listed';
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.round(cents));
  const dollars = Math.floor(abs / 100).toLocaleString('en-US');
  const rest = String(abs % 100).padStart(2, '0');
  return `${sign}$${dollars}.${rest}`;
}

/** Minutes as "45 min" or "1 h 30 min". Non-numbers render as an empty string. */
export function formatDuration(minutes: unknown): string {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes <= 0) return '';
  const m = Math.round(minutes);
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r} min`;
  return r === 0 ? `${h} h` : `${h} h ${r} min`;
}

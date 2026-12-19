const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const day = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });
const fullDate = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function money(value: number | null, signed = false): string {
  if (value === null) return 'Unavailable';
  const sign = value < 0 ? '−' : signed && value > 0 ? '+' : '';
  return sign + dollars.format(Math.abs(value) / 100);
}

export function stamp(at: number, includeYear = false): string {
  return `${(includeYear ? fullDate : day).format(at)} ${new Date(at).toISOString().slice(11, 16)}`;
}

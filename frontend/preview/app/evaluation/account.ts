// Fixed hypothetical account. All monetary fields are integer USD cents.
export const opening = 5_000_000;
export const firstSlot = Date.UTC(2025, 0, 15);
export const interval = 6 * 60 * 60 * 1000;
export const dailyLimit = 100_000;
export const overallLimit = 200_000;

export type Mark = Readonly<{
  at: number;
  reset: boolean;
  balance: number | null;
  floating: number | null;
  booked: number | null;
  unbooked: number | null;
}>;

export type Breach = Readonly<{ at: number; equity: number; headroom: number }>;
type Gap = Readonly<{ at: number; reason: string }>;
export type Loss = Readonly<{
  base: number | null;
  limit: number;
  floor: number | null;
  consumed: number | null;
  headroom: number | null;
  state: 'above' | 'at-limit' | 'breach' | 'unknown';
  firstBreach: Breach | null;
}>;

export type Frame = Mark & Readonly<{
  realized: number | null;
  equity: number | null;
  daily: Loss;
  overall: Loss;
  issue: string | null;
  firstGap: Gap | null;
  status: 'above' | 'at-limit' | 'breach' | 'incomplete';
}>;

// Reserve enough integer range for two independently valued marks and a limit.
export function cents(value: number | null, cost = false): number | null {
  if (value === null || !Number.isSafeInteger(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER / 8) return null;
  return cost && value < 0 ? null : value;
}

function valuation(mark: Mark | null, at: number) {
  const absent = { balance: null, floating: null, booked: null, unbooked: null, realized: null, equity: null };
  if (!mark) return { ...absent, issue: 'Missing scheduled mark' };
  if (mark.at !== at) return { ...absent, issue: 'Timestamp does not match the scheduled slot' };
  const balance = cents(mark.balance);
  const floating = cents(mark.floating);
  const booked = cents(mark.booked, true);
  const unbooked = cents(mark.unbooked, true);
  const realized = balance === null ? null : balance - opening;
  const values = { balance, floating, booked, unbooked, realized, equity: null };
  if (balance === null) return { ...values, issue: 'Balance unavailable' };
  if (floating === null) return { ...values, issue: 'Floating P&L unavailable' };
  if (booked === null || unbooked === null) return { ...values, issue: 'Cost evidence incomplete' };
  if (at === firstSlot && (balance !== opening || floating !== 0 || booked !== 0 || unbooked !== 0)) {
    return { ...absent, issue: 'Opening mark conflicts with account terms' };
  }
  // Balance already includes booked costs. Estimates are per mark, not changes.
  return { ...values, equity: balance + floating - unbooked, issue: null };
}

export function loss(base: number | null, limit: number, equity: number | null, at: number, first: Breach | null): Loss {
  const floor = base === null ? null : base - limit;
  const consumed = base === null || equity === null ? null : Math.max(0, base - equity);
  const headroom = floor === null || equity === null ? null : equity - floor;
  const state = headroom === null ? 'unknown' : headroom < 0 ? 'breach' : headroom === 0 ? 'at-limit' : 'above';
  const breach = equity !== null && headroom !== null && headroom < 0 ? { at, equity, headroom } : null;
  return { base, limit, floor, consumed, headroom, state, firstBreach: first ?? breach };
}

export function evaluate(marks: readonly (Mark | null)[]): Frame[] {
  let dayBase: number | null = null;
  let dayBreach: Breach | null = null;
  let overallBreach: Breach | null = null;
  let firstGap: Gap | null = null;
  // Iterate expected slots, including holes. A missing midnight mark must still
  // expire yesterday's baseline. Never sort observations into a plausible history.
  return Array.from({ length: Math.max(1, marks.length) }, (_, index): Frame => {
    const at = firstSlot + interval * index;
    const mark = marks[index];
    const value = valuation(mark, at);
    const midnight = new Date(at).getUTCHours() === 0;
    const reset = midnight && mark?.reset === true && value.equity !== null;
    if (midnight) dayBase = reset ? value.equity : null;
    const issue = value.issue ?? (midnight && !reset ? 'UTC reset unconfirmed'
      : !midnight && mark?.reset ? 'Unexpected reset outside midnight UTC' : null);
    if (issue && !firstGap) firstGap = { at, reason: issue };

    const daily = loss(dayBase, dailyLimit, value.equity, at, dayBreach);
    const overall = loss(opening, overallLimit, value.equity, at, overallBreach);
    dayBreach = daily.firstBreach;
    overallBreach = overall.firstBreach;
    const status = dayBreach || overallBreach ? 'breach'
      : firstGap ? 'incomplete'
      : daily.state === 'at-limit' || overall.state === 'at-limit' ? 'at-limit' : 'above';
    return { ...value, at, reset, issue, daily, overall, firstGap, status };
  });
}

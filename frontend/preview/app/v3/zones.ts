import type { Candle } from './cases';

// Pinned source and the exact slice of the indicator are in docs/v3-zone-inspection.md.
// Indices refer to the closed prefix, never to a wall clock or an external feed.
export type Zone = Readonly<{
  side: 'demand' | 'supply';
  formation: 'reversal' | 'continuation';
  origin: number;
  confirmed: number;
  bottom: number;
  top: number;
  departing: boolean;
  tap: number | null;
  invalid: 'invalid-wick' | 'invalid-close' | null;
}>;

export type Liquidity = Readonly<{
  pivot: number;
  known: number;
  level: number;
  anchorBar: number;
  anchor: number;
  count: number;
  broken: number | null;
  swept: number | null;
  withinEntryDistance: boolean;
}>;

const direction = (bar: Candle) => Math.sign(bar.close - bar.open);
const strength = 2;

// Pine 506–605, 665–674, 3666–3713. An interruption replaces the origin,
// so only the final uninterrupted departure run can confirm on this close.
export function confirmedZones(bars: readonly Candle[]): Zone[] {
  const confirmed = bars.length - 1;
  const move = direction(bars[confirmed]);
  if (!move) return [];
  let origin = confirmed - 1;
  while (origin >= 0 && direction(bars[origin]) === move) origin--;
  if (origin < 1 || direction(bars[origin]) !== -move) return [];

  const start = bars[origin];
  const demand = move > 0;
  const beyond = (bar: Candle) => demand ? bar.close > start.high : bar.close < start.low;
  if (!beyond(bars[confirmed]) || bars.slice(origin + 1, confirmed).some(beyond)) return [];
  const approach = bars.slice(Math.max(0, origin - 20), origin).reverse().find(direction);
  if (!approach) return [];

  const run = bars.slice(origin);
  const standard: Zone = {
    side: demand ? 'demand' : 'supply',
    formation: direction(approach) === move ? 'continuation' : 'reversal',
    origin, confirmed, departing: true, tap: null, invalid: null,
    bottom: demand ? Math.min(...run.map(b => b.low)) : start.low,
    top: demand ? start.high : Math.max(...run.map(b => b.high)),
  };
  // Only inspect standard bounds. An accuracy sibling can still block a later route.
  const accuracy = demand ? run[1].high < start.high : run[1].low > start.low;
  return accuracy ? [standard, demand ? { ...standard, top: start.open } : { ...standard, bottom: start.open }] : [standard];
}

// Pine 1666–1676, 3593–3633. A distal wick takes priority even during departure.
export function onReturn(zone: Zone, bar: Candle, index: number): Zone {
  if (zone.invalid || index <= zone.confirmed) return zone;
  const demand = zone.side === 'demand';
  if (demand ? bar.low < zone.bottom : bar.high > zone.top) return { ...zone, invalid: 'invalid-wick' };
  if (zone.departing && direction(bar) === (demand ? 1 : -1)) return zone;
  const reached = demand ? bar.low <= zone.top : bar.high >= zone.bottom;
  if (!reached) return { ...zone, departing: false };
  const invalidClose = demand ? bar.close <= zone.top : bar.close >= zone.bottom;
  return invalidClose
    ? { ...zone, departing: false, invalid: 'invalid-close' }
    : { ...zone, departing: false, tap: zone.tap ?? index };
}

// Pine 1195–1276. The pivot price comes from the centre, the anchor from
// the opposite leg. A pivot needs two closed candles to its right.
function pivotLeg(bars: readonly Candle[], pivot: number, demand: boolean) {
  const level = demand ? bars[pivot].low : bars[pivot].high;
  for (let i = pivot - strength; i <= pivot + strength; i++) {
    if (demand ? bars[i].low < level : bars[i].high > level) return null;
  }
  const opposite = (i: number) => direction(bars[i]) === (demand ? -1 : 1);
  let first = pivot;
  while (first >= pivot - strength && !opposite(first)) first--;
  if (first < pivot - strength) return null;

  const extreme = (i: number) => demand ? bars[i].high : bars[i].low;
  let anchorBar = first;
  let count = 0;
  for (let i = first; i >= 0 && count < 20 && opposite(i); i--) {
    if (demand ? extreme(i) > extreme(anchorBar) : extreme(i) < extreme(anchorBar)) anchorBar = i;
    count++;
  }
  return count < 2 ? null : { level, anchorBar, anchor: extreme(anchorBar), count };
}

// Pine 786–815, 1439–1545. One pivot per side per bar. Recheck from newest
// to oldest on these short fixtures, including breaks before pivot recognition.
export function primaryLiquidity(zone: Zone, bars: readonly Candle[]): Liquidity | null {
  const demand = zone.side === 'demand';
  for (let pivot = bars.length - 1 - strength; pivot > zone.origin && pivot >= strength; pivot--) {
    const leg = pivotLeg(bars, pivot, demand);
    if (!leg) continue;
    const { level, anchor } = leg;
    const distance = demand ? level - zone.top : zone.bottom - level;
    const move = Math.max(0, demand ? anchor - zone.bottom : zone.top - anchor);
    // Tenths of a tick keep the 30% boundary and observation-only 0.5 tick exact.
    if (distance <= 0 || distance * 10 > move * 3 + 5) continue;
    let broken: number | null = null;
    let swept: number | null = null;
    for (let i = pivot + 1; i < bars.length; i++) {
      const bar = bars[i];
      if (broken === null && (demand ? bar.high > anchor : bar.low < anchor)) broken = i;
      if (broken !== null && (demand ? bar.low < level : bar.high > level)) {
        swept = i;
        break;
      }
    }
    return { ...leg, pivot, known: pivot + strength, broken, swept, withinEntryDistance: distance * 10 <= move * 3 };
  }
  return null;
}

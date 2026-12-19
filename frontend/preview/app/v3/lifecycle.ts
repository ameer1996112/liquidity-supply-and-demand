import type { Candle } from './cases';
import { confirmedZones, onReturn, primaryLiquidity, type Liquidity, type Zone } from './zones';

export type State =
  | 'forming' | 'fresh' | 'pivot' | 'broken' | 'unordered' | 'armed' | 'tapped'
  | 'invalid-wick' | 'invalid-close' | 'expired-route' | 'rejected'
  | 'ambiguous-route' | 'ambiguous-break' | 'ambiguous-touch'
  | 'geometry' | 'distance' | 'observed';

type Plan = Readonly<{ side: 'long' | 'short'; bar: number; price: number; stop: number; target: number }>;
type Exit = Readonly<{ bar: number; kind: 'stop' | 'target' | 'ambiguous' }>;

export type Frame = Readonly<{
  zone: Zone | null;
  liquidity: Liquidity | null;
  state: State;
  observed: number | null;
  plan: Plan | null;
  exit: Exit | null;
}>;

const empty: Frame = { zone: null, liquidity: null, state: 'forming', observed: null, plan: null, exit: null };

// Pine 1565–1631, 1678–1738. Evaluate after all zones have processed this
// candle. A newly tapped opposing zone can block only a previously armed route.
function decide(zone: Zone, liquidity: Liquidity | null, others: Zone[], bar: Candle, index: number): State {
  if (zone.invalid) return zone.invalid;
  const demand = zone.side === 'demand';
  const touched = zone.tap !== null;
  if (!liquidity) return touched ? 'rejected' : 'fresh';
  const { broken, swept, level } = liquidity;
  if (broken === null) return touched ? 'rejected' : 'pivot';
  if (swept === null) return touched ? 'rejected' : 'broken';
  if (broken >= swept) return touched ? 'ambiguous-break' : 'unordered';

  if (index > swept && (zone.tap === null || zone.tap === index) &&
      others.some(z => z.side !== zone.side && z.tap === index &&
        (demand ? z.bottom > zone.top : z.top < zone.bottom))) {
    return touched ? 'ambiguous-route' : 'expired-route';
  }
  if (zone.tap === null) return 'armed';

  // Geometry can arm the setup, but cannot satisfy the separate strict
  // sweep < engagement test frozen at the tap (Pine 2168–2200).
  if (swept === zone.tap) {
    const proven = demand ? bar.open >= level && level > zone.top : bar.open <= level && level < zone.bottom;
    return proven ? 'geometry' : 'ambiguous-touch';
  }
  return liquidity.withinEntryDistance ? 'tapped' : 'distance';
}

// Pine 124–125, 2653–2660, 3438–3465. Only a conditional DIR_CLOSE plan.
// The whole candle can intersect a level, including on the observation bar.
function crossing(plan: Plan, bar: Candle, index: number): Exit | null {
  const long = plan.side === 'long';
  const stop = long ? bar.low <= plan.stop : bar.high >= plan.stop;
  const target = long ? bar.high >= plan.target : bar.low <= plan.target;
  if (!stop && !target) return null;
  return { bar: index, kind: stop && target ? 'ambiguous' : stop ? 'stop' : 'target' };
}

function inspect(zone: Zone, liquidity: Liquidity | null, others: Zone[], bar: Candle, index: number): Frame {
  const state = decide(zone, liquidity, others, bar, index);
  const frame = { ...empty, zone, liquidity, state };
  const demand = zone.side === 'demand';
  const directional = demand ? bar.close > bar.open && bar.close > zone.top : bar.close < bar.open && bar.close < zone.bottom;
  if (!directional) return frame;
  // Pine 2340–2351, 2996–3013. Shadow diagnostics are never selections.
  if (state === 'geometry' || state === 'distance') return { ...frame, observed: index };
  if (state !== 'tapped') return frame;
  const sign = demand ? 1 : -1;
  const plan: Plan = {
    side: demand ? 'long' : 'short', bar: index, price: bar.close,
    stop: bar.close - sign * 100, target: bar.close + sign * 200,
  };
  return { ...frame, state: 'observed', observed: index, plan, exit: crossing(plan, bar, index) };
}

// One first standard zone, through its first decision. Do not let subsequent
// candles rescue a rejected setup or change a recorded price. Only conditional
// level crossings continue after the first qualifying directional observation.
export function replay(input: readonly Candle[]): Frame[] {
  const bars: Candle[] = [];
  let others: Zone[] = [];
  let frame = empty;
  return input.map((bar, index) => {
    bars.push(bar);
    if (frame.plan) {
      if (!frame.exit) frame = { ...frame, exit: crossing(frame.plan, bar, index) };
      return frame;
    }
    const zone = frame.zone;
    if (!zone) {
      const [first] = confirmedZones(bars);
      if (first) frame = { ...empty, zone: first, state: 'fresh' };
      return frame;
    }
    // Failing the tighter distance check disqualifies selection but does not
    // end an armed attempt's observation window (Pine 3796–3806).
    const awaitingClose = frame.state === 'tapped' || (frame.state === 'distance' && frame.observed === null);
    if (zone.invalid || frame.state === 'expired-route' || (zone.tap !== null && !awaitingClose)) return frame;

    // Pine 3574–3713. Refresh before engagement, freeze at first touch,
    // process all returns before routes, then add newly confirmed zones.
    const liquidity = zone.tap === null ? primaryLiquidity(zone, bars) : frame.liquidity;
    others = others.map(z => onReturn(z, bar, index));
    frame = inspect(onReturn(zone, bar, index), liquidity, others, bar, index);
    others.push(...confirmedZones(bars).filter(z => z.side !== zone.side));
    return frame;
  });
}

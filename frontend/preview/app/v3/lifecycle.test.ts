import { describe, expect, it } from 'vitest';
import { clock, scenarios, type Candle } from './cases';
import { replay } from './lifecycle';
import { confirmedZones } from './zones';

const { demand, supply } = scenarios;
const last = (bars: readonly Candle[]) => replay(bars).at(-1)!;
const through = (index: number, changes: Partial<Candle>) => [
  ...demand.bars.slice(0, index), { ...demand.bars[index], ...changes },
];

describe('confirmed five-minute V3 evidence', () => {
  it('freezes standard demand from the origin and departure, then records the first long close', () => {
    const frames = replay(demand.bars);
    expect(frames[1].zone).toBeNull();
    expect(frames[2].zone).toMatchObject({
      side: 'demand', origin: 1, confirmed: 2, formation: 'reversal', bottom: 108460, top: 108510,
    });
    expect(frames[7].liquidity).toBeNull();
    expect(frames[8].liquidity).toMatchObject({
      pivot: 6, anchorBar: 5, anchor: 108695, level: 108535, count: 2, broken: null, swept: null,
    });
    expect(frames[9].liquidity?.broken).toBe(9);
    expect(frames[10].liquidity?.swept).toBeNull();
    expect(frames[11].liquidity?.swept).toBe(11);
    expect(frames[11].state).toBe('armed');
    expect(frames.slice(0, 12).every(f => f.plan === null && f.zone?.tap == null)).toBe(true);
    expect(frames[12].zone?.tap).toBe(12);
    expect(frames[12].plan).toEqual({ side: 'long', bar: 12, price: 108578, stop: 108478, target: 108778 });
    expect(frames[12].exit).toBeNull();
    expect(clock(13)).toBe('09:05');
  });

  it('independently identifies supply, a low break, a high sweep and a short observation', () => {
    const frame = last(supply.bars);
    expect(frame.zone).toMatchObject({ side: 'supply', origin: 1, confirmed: 2, bottom: 108522, top: 108592, tap: 12 });
    expect(frame.liquidity).toMatchObject({ pivot: 6, level: 108492, anchor: 108314, broken: 9, swept: 11 });
    expect(frame.plan).toEqual({ side: 'short', bar: 12, price: 108454, stop: 108554, target: 108254 });
    expect(frame.exit).toBeNull();
  });

  it.each([
    ['early', 'rejected', 4],
    ['wick', 'invalid-wick', null],
    ['edge', 'invalid-close', null],
    ['unclear', 'ambiguous-touch', 11],
    ['geometry', 'geometry', 11],
    ['simultaneous', 'ambiguous-break', 9],
  ] as const)('%s never produces a selected plan or fill', (name, state, tap) => {
    const frame = last(scenarios[name].bars);
    expect(frame.state).toBe(state);
    expect(frame.zone?.tap).toBe(tap);
    expect(frame.plan).toBeNull();
    expect(frame.exit).toBeNull();
    expect(frame).not.toHaveProperty('fill');
  });

  it('keeps the setup geometry exception separate from strict common entry order', () => {
    const geometry = last(scenarios.geometry.bars);
    expect(geometry.liquidity).toMatchObject({ broken: 9, swept: 11 });
    expect(geometry.observed).toBe(11);
    expect(last(scenarios.unclear.bars).observed).toBeNull();
    expect(last(scenarios.simultaneous.bars).liquidity).toMatchObject({ broken: 9, swept: 9 });
  });

  it('does not choose which level was reached first or rewrite the observation', () => {
    const frames = replay(scenarios.both.bars);
    expect(frames[12].exit).toBeNull();
    expect(frames[13].exit).toEqual({ bar: 13, kind: 'ambiguous' });
    expect(frames[13].plan).toEqual(frames[12].plan);
  });

  it.each(Object.values(scenarios))('never rewrites a prefix of $name with later candles', ({ bars }) => {
    const frames = replay(bars);
    expect(frames).toHaveLength(bars.length);
    for (let n = 0; n <= bars.length; n++) {
      expect(replay(bars.slice(0, n))).toEqual(frames.slice(0, n));
    }
    expect(replay([...bars, { open: 108500, high: 109000, low: 108000, close: 108500 }]).slice(0, -1)).toEqual(frames);
  });
});

describe('boundaries in the pinned rules', () => {
  it('requires an approach, an uninterrupted departure and a strict confirmation', () => {
    expect(last(demand.bars.slice(1, 3)).zone).toBeNull();
    expect(last(through(2, { close: 108510 })).zone).toBeNull();
    const doji = { ...demand.bars[2], close: 108480 };
    expect(last([...demand.bars.slice(0, 2), doji, demand.bars[3]]).zone).toBeNull();
    const inside = through(2, { high: 108504, low: 108473, close: 108500 });
    expect(confirmedZones([...inside, demand.bars[3]])).toMatchObject([
      { top: 108510, bottom: 108470, confirmed: 3 }, { top: 108500, bottom: 108470, confirmed: 3 },
    ]);
    const rebase = { open: 108500, high: 108506, low: 108475, close: 108480 };
    expect(last([...inside, rebase, demand.bars[3]]).zone).toMatchObject({
      origin: 3, confirmed: 4, top: 108506, bottom: 108475, formation: 'continuation',
    });
  });

  it('ignores a departing overlap at the distal boundary but invalidates one tick beyond', () => {
    expect(last(through(3, { low: 108460 })).state).toBe('fresh');
    expect(last(through(3, { low: 108459 })).state).toBe('invalid-wick');
    expect(last(through(12, { low: 108460 })).state).toBe('observed');
    expect(last(through(12, { low: 108510 })).zone?.tap).toBe(12);
    expect(last(through(12, { low: 108511 })).zone?.tap).toBeNull();
  });

  it('accepts tied pivot lows but requires a two-candle leg and strict crossings', () => {
    expect(last(through(8, { low: 108535 })).liquidity?.pivot).toBe(6);
    expect(last(through(8, { low: 108534 })).liquidity).toBeNull();
    expect(last([...through(5, { open: 108600 }), ...demand.bars.slice(6, 9)]).liquidity).toBeNull();
    expect(last(through(9, { high: 108695, close: 108690 })).liquidity?.broken).toBeNull();
    expect(last(through(11, { low: 108535 })).liquidity?.swept).toBeNull();
  });

  it('reveals an earlier anchor break only when the pivot is known', () => {
    const frames = replay([...through(7, { high: 108700 }), demand.bars[8]]);
    expect(frames[7].liquidity).toBeNull();
    expect(frames[8].liquidity).toMatchObject({ pivot: 6, known: 8, broken: 7 });
  });

  it('replaces even an armed sequence only once a newer supported pivot is confirmed', () => {
    const frames = replay([
      ...demand.bars.slice(0, 12),
      { open: 108555, high: 108590, low: 108525, close: 108580 },
      { open: 108580, high: 108595, low: 108535, close: 108593 },
      demand.bars[12],
    ]);
    expect(frames[12]).toMatchObject({ state: 'armed', liquidity: { pivot: 6, swept: 11 } });
    expect(frames[13]).toMatchObject({ state: 'pivot', liquidity: { pivot: 11, known: 13, broken: null } });
    expect(frames[14]).toMatchObject({ state: 'rejected', plan: null });
  });

  it('allows half a tick for observation only', () => {
    const nearLimit = (low: number) => last([
      ...through(6, { low, close: 108590 }), { ...demand.bars[7], open: 108590, low: 108585 },
      ...demand.bars.slice(8),
    ]);
    expect(nearLimit(108580).state).toBe('observed');
    expect(nearLimit(108581)).toMatchObject({ state: 'distance', observed: 12, plan: null });
    expect(nearLimit(108582).liquidity).toBeNull();
  });

  it('records a delayed diagnostic close without promoting an out-of-distance tap', () => {
    const bars = [
      ...through(6, { low: 108581, close: 108590 }), { ...demand.bars[7], open: 108590, low: 108585 },
      ...demand.bars.slice(8, 12), { ...demand.bars[12], close: 108542 }, demand.bars[12],
    ];
    const frames = replay(bars);
    expect(frames[12]).toMatchObject({ state: 'distance', observed: null, plan: null });
    expect(frames[13]).toMatchObject({ state: 'distance', observed: 13, plan: null });
  });

  it('retains the first tap during a delayed response and fails closed on an adverse close', () => {
    const wait = through(12, { close: 108544 });
    expect(last(wait).state).toBe('tapped');
    expect(last([...wait, demand.bars[12]])).toMatchObject({ zone: { tap: 12 }, observed: 13 });
    expect(last([...wait, scenarios.edge.bars[12]])).toMatchObject({ state: 'invalid-close', plan: null });
    expect(last([...scenarios.early.bars, ...demand.bars.slice(5)])).toMatchObject({ state: 'rejected', plan: null });
  });

  it('distinguishes a prior opposing tap from simultaneous taps on an armed route', () => {
    const blocked = through(12, { high: 108630, low: 108525 });
    expect(last(blocked).state).toBe('expired-route');
    expect(last([...blocked, demand.bars[12]]).plan).toBeNull();
    expect(last(through(12, { high: 108630 })).state).toBe('ambiguous-route');
  });

  it('applies the supply geometry exception only from the matching side', () => {
    const overlap = (open: number) => last([
      ...supply.bars.slice(0, 11), { open, high: 108535, low: 108387, close: 108450 },
    ]);
    expect(overlap(108492)).toMatchObject({ state: 'geometry', observed: 11, plan: null });
    expect(overlap(108493)).toMatchObject({ state: 'ambiguous-touch', observed: null });
  });

  it('checks inclusive levels in both directions and freezes the first crossing', () => {
    const next = { open: 108540, high: 108554, low: 108478, close: 108510 };
    for (const bars of [demand.bars, supply.bars]) {
      expect(last([...bars, next, scenarios.both.bars[13]]).exit).toEqual({ bar: 13, kind: 'stop' });
    }
    expect(last([...demand.bars, { ...next, low: 108510, high: 108778 }]).exit?.kind).toBe('target');
    expect(last([...supply.bars, { ...next, high: 108540, low: 108254 }]).exit?.kind).toBe('target');
    expect(last(through(12, { low: 108478 })).exit).toEqual({ bar: 12, kind: 'stop' });
  });
});

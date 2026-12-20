import { describe, expect, it } from 'vitest';
import { lifecycles } from './cases';
import { replay, type Frame, type LifecycleEvent } from './replay';

// Literal expectations are calculated by hand, in USD cents.
const trade: readonly LifecycleEvent[] = lifecycles.complete.events;
const [open, rejected, accepted, entry, mark, exit] = lifecycles.complete.events;
const later = (hour: number) => Date.UTC(2025, 0, 15, hour);

const money = (frame: Frame) => ({
  balance: frame.balance, equity: frame.equity, floating: frame.floating, unbooked: frame.unbooked,
  realized: frame.realized, daily: frame.daily.headroom, overall: frame.overall.headroom,
});
const last = (events: readonly LifecycleEvent[]) => replay(events).at(-1)!;
const run = (change: (events: LifecycleEvent[]) => void) => {
  const events = [...trade];
  change(events);
  return replay(events);
};

describe('complete synthetic lifecycle', () => {
  const frames = replay(trade);

  it.each([
    ['opening', 0, 5_000_000, 5_000_000, 0, 0, 0, 100_000, 200_000],
    ['rejection', 1, 5_000_000, 5_000_000, 0, 0, 0, 100_000, 200_000],
    ['acceptance', 2, 5_000_000, 5_000_000, 0, 0, 0, 100_000, 200_000],
    ['entry fill', 3, 4_999_800, null, null, null, -200, null, null],
    ['floating mark', 4, 4_999_800, 4_998_500, -1100, 200, -200, 98_500, 198_500],
    ['exit fill', 5, 4_997_000, 4_997_000, 0, 0, -3000, 97_000, 197_000],
  ] as const)('%s', (_, index, balance, equity, floating, unbooked, realized, daily, overall) => {
    expect(money(frames[index])).toEqual({ balance, equity, floating, unbooked, realized, daily, overall });
  });

  it('connects the plan, both fills and the costs to the result', () => {
    expect(frames.map(frame => frame.plannedLoss)).toEqual([null, null, 2500, 2500, 2500, 2500]);
    expect(frames.map(frame => frame.position)).toEqual(['none', 'none', 'none', 'open', 'open', 'closed']);
    expect(frames[5]).toMatchObject({
      pricePnl: -2600, booked: 400, pastStop: 100, beyondPlan: 500, firstGap: null, firstRefusal: null,
      entry: { signalId: 'synthetic-lifecycle-accepted', price: 108_520, units: 10_000 },
      exit: { price: 108_260, units: 10_000 },
      daily: { firstBreach: null }, overall: { firstBreach: null },
    });
  });

  it('shows nothing from the exit before it is recorded', () => {
    for (const frame of frames.slice(0, 5)) {
      expect(frame).toMatchObject({ exit: null, pricePnl: null, pastStop: null, beyondPlan: null });
    }
  });

  it('replays every prefix identically', () => {
    for (let count = 1; count <= trade.length; count++) {
      expect(replay(trade.slice(0, count))).toEqual(frames.slice(0, count));
    }
  });

  it('does not let later events rewrite earlier frames or mutate inputs', () => {
    const before = JSON.stringify(trade);
    const changed = run(events => { events[5] = { ...exit, price: 90_000 }; });
    expect(changed.slice(0, 5)).toEqual(frames.slice(0, 5));
    expect(replay(trade)).toEqual(frames);
    expect(JSON.stringify(trade)).toBe(before);
  });
});

describe('rejected and unmatched signals', () => {
  const untouched = { entry: null, exit: null, position: 'none', balance: 5_000_000, equity: 5_000_000, booked: 0, realized: 0 };

  it.each([
    ['a rejected signal', [open, rejected, { ...entry, signalId: rejected.id }], 'Fill claims a rejected signal'],
    ['an unknown signal', [open, accepted, { ...entry, signalId: 'unknown' }], 'Fill has no earlier signal decision'],
    ['a later decision', [open, { ...entry, at: rejected.at }, accepted], 'Fill has no earlier signal decision'],
  ] as const)('never fills %s', (_, events, reason) => {
    const frames = replay(events);
    for (const frame of frames) expect(frame).toMatchObject(untouched);
    expect(frames.at(-1)!.firstRefusal?.reason).toBe(reason);
  });

  it('cannot create a position through later marks or exits', () => {
    const frames = replay([open, rejected, { ...entry, signalId: rejected.id }, mark, exit]);
    expect(frames.map(frame => frame.refusal)).toEqual([
      null, null, 'Fill claims a rejected signal', 'No open position to value', 'No open position to close',
    ]);
    for (const frame of frames) expect(frame).toMatchObject(untouched);
  });

  it('cannot reuse the accepted signal ID to revive a rejection', () => {
    const frame = last([open, rejected, { ...accepted, id: rejected.id }, { ...entry, signalId: rejected.id }]);
    expect(frame).toMatchObject(untouched);
    expect(frame.decisions).toHaveLength(1);
  });
});

describe('conflicting events change nothing', () => {
  it.each([
    ['a repeated entry ID', entry, 'Event ID was already recorded'],
    ['a second entry', { ...entry, id: 'second', at: mark.at }, 'An entry fill is already recorded'],
    ['an earlier timestamp', { ...mark, id: 'late', at: later(8) }, 'Event is out of time order'],
    ['another position', { ...exit, entryId: 'other' }, 'Exit fill does not match the open position'],
    ['a partial exit', { ...exit, units: 5000 }, 'Exit size does not match the open position'],
    ['a second opening', { ...open, id: 'again', at: mark.at }, 'Account is already open'],
  ] as const)('refuses %s', (_, event, reason) => {
    const frame = last([open, rejected, accepted, entry, event]);
    expect(frame.refusal).toBe(reason);
    expect(frame).toMatchObject({ position: 'open', balance: 4_999_800, booked: 200, equity: null, exit: null });
  });

  it('keeps one trade and one booking after the exit', () => {
    const frame = last([...trade, { ...entry, id: 'again', at: later(11) }]);
    expect(frame).toMatchObject({ refusal: 'An entry fill is already recorded', balance: 4_997_000, position: 'closed' });
  });

  it('refuses an opening that conflicts with the account terms', () => {
    const frames = run(events => { events[0] = { ...open, balance: 4_000_000 }; });
    expect(frames[0].refusal).toBe('Opening balance conflicts with account terms');
    for (const frame of frames) expect(frame).toMatchObject({ entry: null, balance: null, equity: null });
  });
});

describe('missing evidence stays unavailable', () => {
  it.each([
    ['quote', { bid: null }, 'Floating P&L unavailable'],
    ['cost', { exitCost: null }, 'Exit cost evidence incomplete'],
    ['fractional quote', { bid: 108_410.5 }, 'Floating P&L unavailable'],
    ['negative cost', { exitCost: -1 }, 'Exit cost evidence incomplete'],
  ] as const)('withholds equity for a mark with a missing or invalid %s', (_, change, reason) => {
    const frames = run(events => { events[4] = { ...mark, ...change }; });
    expect(frames[4]).toMatchObject({ equity: null, issue: reason });
    expect(frames[4].daily.headroom).toBeNull();
    expect(frames[4].overall.headroom).toBeNull();
    // The later exit is complete evidence; the gap stays on the record.
    expect(frames[5]).toMatchObject({ equity: 4_997_000, firstGap: { reason, at: mark.at } });
  });

  it.each([
    ['entry price', 3, { price: null }],
    ['entry size', 3, { units: null }],
    ['entry commission', 3, { commission: null }],
    ['exit price', 5, { price: null }],
    ['exit commission', 5, { commission: null }],
    ['exit size', 5, { units: null }],
  ] as const)('never invents a result without the %s', (_, index, change) => {
    const frames = run(events => { events[index] = { ...events[index], ...change } as LifecycleEvent; });
    expect(frames[5]).toMatchObject({ equity: null, beyondPlan: null });
    expect(frames[5].daily.headroom).toBeNull();
    expect(frames[5].firstGap).not.toBeNull();
    if (!('units' in change) || index !== 3) expect(frames[5].exit).not.toBeNull();
  });

  it('keeps the position unresolved when the exit size is unknown', () => {
    const frame = run(events => { events[5] = { ...exit, units: null }; })[5];
    expect(frame).toMatchObject({ position: 'unknown', balance: null, realized: null, floating: null, pricePnl: null });
  });

  it('does not derive planned risk without a usable stop', () => {
    for (const stop of [null, 108_520, 109_000]) {
      const frames = run(events => { events[2] = { ...accepted, plan: { ...accepted.plan, stop } } as LifecycleEvent; });
      expect(frames[5]).toMatchObject({ plannedLoss: null, beyondPlan: null, balance: 4_997_000 });
    }
  });

  it('keeps the account unavailable without an opening balance', () => {
    for (const frame of run(events => { events[0] = { ...open, balance: null }; })) {
      expect(frame).toMatchObject({ balance: null, equity: null, realized: null });
    }
  });

  it('withholds daily room without a confirmed reset, or after the day ends', () => {
    const unconfirmed = run(events => { events[0] = { ...open, reset: false }; })[5];
    expect([unconfirmed.daily.headroom, unconfirmed.overall.headroom]).toEqual([null, 197_000]);
    const overnight = run(events => { events[5] = { ...exit, at: Date.UTC(2025, 0, 16, 1) }; })[5];
    expect([overnight.daily.headroom, overnight.overall.headroom]).toEqual([null, 197_000]);
    expect(overnight.firstGap?.reason).toBe('UTC reset unconfirmed');
  });
});

it('retains a daily loss breach at the exit that caused it', () => {
  // (0.98000 − 1.08520) × 10,000 = −$1,052, less $4 commission.
  const frame = last([open, rejected, accepted, entry, mark, { ...exit, price: 98_000 }]);
  expect(frame).toMatchObject({ balance: 4_894_400, daily: { headroom: -5600, firstBreach: { at: exit.at } } });
  expect(frame.overall).toMatchObject({ headroom: 94_400, firstBreach: null });
});

it.each([
  ['complete', 4_997_000, 4_997_000],
  ['rejected', 5_000_000, 5_000_000],
  ['quote', 4_997_000, 4_997_000],
  ['cost', null, null],
] as const)('ends the %s case with the expected balance and equity', (id, balance, equity) => {
  expect(last(lifecycles[id].events)).toMatchObject({ balance, equity });
});

import { describe, expect, it } from 'vitest';
import { lifecycles } from './cases';
import { replay, type Frame, type LifecycleEvent } from './replay';

// Literal expectations are calculated by hand, in USD cents.
const RUN = 'synthetic-eurusd-lifecycle.v2.a';
const trade: readonly LifecycleEvent[] = lifecycles.a.events;
const [open, rejected, accepted, entry, mark, exit] = trade as [
  Extract<LifecycleEvent, { kind: 'opening' }>, Extract<LifecycleEvent, { kind: 'decision' }>,
  Extract<LifecycleEvent, { kind: 'decision'; outcome: 'accepted' }>, Extract<LifecycleEvent, { kind: 'entry' }>,
  Extract<LifecycleEvent, { kind: 'mark' }>, Extract<LifecycleEvent, { kind: 'exit' }>,
];
const day = (date: number, hour: number, minute = 0) => Date.UTC(2025, 0, date, hour, minute);

const money = (frame: Frame) => ({
  balance: frame.balance, equity: frame.equity, floating: frame.floating, unbooked: frame.unbooked,
  realized: frame.realized, daily: frame.daily.headroom, overall: frame.overall.headroom,
});
const ledger = ({ balance, booked, position, entry: filled, exit: closed, decisions }: Frame) =>
  ({ balance, booked, position, entry: filled, exit: closed, decisions });
const play = (events: readonly LifecycleEvent[]) => replay({ id: RUN, events });
const last = (events: readonly LifecycleEvent[]) => play(events).at(-1)!;
const run = (change: (events: LifecycleEvent[]) => void) => {
  const events = [...trade];
  change(events);
  return play(events);
};
const unknownRoom = (frame: Frame) => {
  expect([frame.daily.headroom, frame.overall.headroom]).toEqual([null, null]);
  expect([frame.daily.consumed, frame.overall.consumed]).toEqual([null, null]);
  expect([frame.daily.state, frame.overall.state]).toEqual(['unknown', 'unknown']);
  expect(frame.firstGap).not.toBeNull();
};

describe('short direction', () => {
  // The same fixture mirrored around the entry: stop above, valued at the ask.
  const sell = { ...accepted, side: 'sell', plan: { ...accepted.plan, stop: 108_720 } } as const;
  const filled = { ...entry };
  const valued = { kind: 'mark', runId: RUN, id: mark.id, at: mark.at, entryId: entry.id, ask: 108_620, exitCost: 250 } as const;
  const closed = { ...exit, price: 108_770 };

  it('mirrors the long arithmetic', () => {
    const frames = play([open, rejected, sell, filled, valued, closed]);
    expect(frames[4]).toMatchObject({
      direction: 'short', floating: -1_000, equity: 4_998_500,
      quote: { markId: mark.id, entryId: entry.id, at: mark.at, ask: 108_620 },
    });
    expect(frames[5]).toMatchObject({
      position: 'closed', plannedGross: 2_000, plannedLoss: 2_500, pricePnl: -2_500, grossLoss: 2_500,
      totalLoss: 3_000, pastStop: 500, beyondPlan: 500, balance: 4_997_000,
    });
  });

  it('never uses the other side of a quote', () => {
    const bidOnly = last([open, rejected, sell, filled, { ...mark, bid: 108_420 }]);
    expect([bidOnly.floating, bidOnly.equity, bidOnly.issue]).toEqual([null, null, 'Floating P&L unavailable']);
    const askOnly = last([open, rejected, accepted, entry, valued]);
    expect([askOnly.floating, askOnly.equity, askOnly.issue]).toEqual([null, null, 'Floating P&L unavailable']);
  });

  it.each([0, -10_000, 1_500, 10_000.5, Number.NaN, Infinity, 100_001_000])(
    'refuses a short fill of %s units without touching the ledger', units => {
      const sold = play([open, rejected, sell, { ...filled, units }]);
      expect(sold[3].refusal).toBe('Fill size is invalid');
      expect(ledger(sold[3])).toEqual(ledger(sold[2]));
      const bought = play([open, rejected, sell, filled, valued, { ...closed, units }]);
      expect(bought[5].refusal).toBe('Fill size is invalid');
      expect(ledger(bought[5])).toEqual(ledger(bought[4]));
    },
  );

  it('plans no loss for a stop on the winning side', () => {
    const wrong = last([open, { ...sell, plan: { ...sell.plan, stop: 108_320 } }]);
    expect([wrong.direction, wrong.plannedGross, wrong.plannedLoss]).toEqual(['short', null, null]);
  });

  it('gets no direction from a rejected signal', () => {
    expect(last([open, rejected]).direction).toBeNull();
    expect(last([open, rejected, accepted]).direction).toBe('long');
  });
});

describe('explicitly invalid values never reach the ledger', () => {
  const sell = { ...accepted, side: 'sell', plan: { ...accepted.plan, stop: 108_720 } } as const;
  const valued = { kind: 'mark', runId: RUN, id: mark.id, at: mark.at, entryId: entry.id, ask: 108_620, exitCost: 250 } as const;
  const long = [open, rejected, accepted, entry, mark, exit] as const;
  const short = [open, rejected, sell, entry, valued, { ...exit, price: 108_770 }] as const;

  /** The event at `index` is refused and the ledger stays as the step before left it. */
  const refused = (events: readonly LifecycleEvent[], index: number, change: object, reason: string) => {
    const frames = play(events.slice(0, index + 1).map((event, i) =>
      i === index ? { ...event, ...change } as LifecycleEvent : event));
    expect(frames[index].refusal).toBe(reason);
    expect(ledger(frames[index])).toEqual(ledger(frames[index - 1]));
    expect([frames[index].daily.headroom, frames[index].overall.headroom]).toEqual([null, null]);
  };

  it.each([0, -10_000, 1_500, 10_000.5, Number.NaN, Infinity, 100_001_000])('refuses a long fill of %s units', units => {
    refused(long, 3, { units }, 'Fill size is invalid');
    refused(long, 5, { units }, 'Fill size is invalid');
  });

  it.each([0, -1, 108_520.5, Number.NaN, Infinity, -Infinity, 10_000_001])('refuses %s as an ask price', ask => {
    refused(long, 3, { price: ask }, 'Ask price is invalid');
    refused(short, 4, { ask }, 'Ask price is invalid');
    refused(short, 5, { price: ask }, 'Ask price is invalid');
  });

  it.each([
    ['long entry', long, 3, { price: null }],
    ['short mark', short, 4, { ask: null }],
    ['short exit', short, 5, { price: null }],
  ] as const)('keeps an absent ask on the %s as missing evidence', (_, events, index, change) => {
    const frame = play(events.slice(0, index + 1).map((event, i) =>
      i === index ? { ...event, ...change } as LifecycleEvent : event))[index];
    expect(frame).toMatchObject({ refusal: null, equity: null });
    expect(frame.issue).not.toBeNull();
  });
});

describe('complete synthetic lifecycle', () => {
  const frames = play(trade);

  it.each([
    ['opening', 0, 5_000_000, 5_000_000, 0, 0, 0, 100_000, 200_000],
    ['rejection', 1, 5_000_000, 5_000_000, 0, 0, 0, 100_000, 200_000],
    ['acceptance', 2, 5_000_000, 5_000_000, 0, 0, 0, 100_000, 200_000],
    ['entry fill', 3, 4_999_750, null, null, null, -250, null, null],
    ['floating mark', 4, 4_999_750, 4_998_500, -1000, 250, -250, 98_500, 198_500],
    ['exit fill', 5, 4_997_000, 4_997_000, 0, 0, -3000, 97_000, 197_000],
  ] as const)('%s', (_, index, balance, equity, floating, unbooked, realized, daily, overall) => {
    expect(money(frames[index])).toEqual({ balance, equity, floating, unbooked, realized, daily, overall });
  });

  it('splits planned and realized loss into gross and costs', () => {
    expect(frames.map(frame => [frame.plannedGross, frame.plannedCosts, frame.plannedLoss])).toEqual([
      [null, null, null], [null, null, null],
      ...Array.from({ length: 4 }, () => [2000, 500, 2500]),
    ]);
    expect(frames[5]).toMatchObject({
      grossLoss: 2500, booked: 500, totalLoss: 3000, pastStop: 500, beyondPlan: 500,
      position: 'closed', firstGap: null, firstRefusal: null,
      entry: { signalId: accepted.id, price: 108_520, units: 10_000 },
      exit: { price: 108_270, units: 10_000 },
      daily: { firstBreach: null }, overall: { firstBreach: null },
    });
  });

  it('carries one versioned run ID and links the mark to its fill', () => {
    expect(trade.map(event => event.runId)).toEqual(Array(6).fill(RUN));
    expect(frames.map(frame => frame.runId)).toEqual(Array(6).fill(RUN));
    expect(new Set(Object.values(lifecycles).map(item => item.id)).size).toBe(4);
    for (const item of Object.values(lifecycles)) {
      expect(item.id).toMatch(/^synthetic-eurusd-lifecycle\.v2\.[a-d]$/);
      expect(item.events.every(event => event.runId === item.id)).toBe(true);
    }
    expect(frames[4].quote).toEqual({ markId: mark.id, entryId: entry.id, at: mark.at, bid: 108_420 });
  });

  it('keeps the quote on its own step only', () => {
    expect(frames.map(frame => frame.quote?.bid ?? null)).toEqual([null, null, null, null, 108_420, null]);
  });

  it('shows nothing from the exit before it is recorded', () => {
    for (const frame of frames.slice(0, 5)) {
      expect(frame).toMatchObject({
        exit: null, grossLoss: null, totalLoss: null, pastStop: null, beyondPlan: null,
      });
    }
  });

  it('replays every prefix identically', () => {
    for (let count = 1; count <= trade.length; count++) {
      expect(play(trade.slice(0, count))).toEqual(frames.slice(0, count));
    }
  });

  it('does not let later events rewrite earlier frames or mutate inputs', () => {
    const before = JSON.stringify(trade);
    const changed = run(events => { events[5] = { ...exit, price: 90_000 }; });
    expect(changed.slice(0, 5)).toEqual(frames.slice(0, 5));
    expect(play(trade)).toEqual(frames);
    expect(JSON.stringify(trade)).toBe(before);
  });
});

describe('rejected and unmatched signals', () => {
  it.each([
    ['a rejected signal', [open, rejected, { ...entry, signalId: rejected.id }], 'Fill claims a rejected signal'],
    ['an unknown signal', [open, accepted, { ...entry, signalId: 'unknown' }], 'Fill has no earlier signal decision'],
    ['a later decision', [open, { ...entry, at: rejected.at }, accepted], 'Fill has no earlier signal decision'],
  ] as const)('never fills %s', (_, events, reason) => {
    const frames = play(events);
    for (const frame of frames) {
      expect(frame).toMatchObject({
        entry: null, exit: null, position: 'none', balance: 5_000_000, equity: 5_000_000, booked: 0, realized: 0,
      });
    }
    expect(frames.at(-1)!.firstRefusal?.reason).toBe(reason);
  });

  it('cannot create a position through later marks or exits', () => {
    const frames = play([open, rejected, { ...entry, signalId: rejected.id }, mark, exit]);
    expect(frames.map(frame => frame.refusal)).toEqual([
      null, null, 'Fill claims a rejected signal', 'No open position to value', 'No open position to close',
    ]);
    for (const frame of frames) expect(frame).toMatchObject({ entry: null, position: 'none', quote: null, booked: 0 });
    for (const frame of frames.slice(2)) unknownRoom(frame);
  });

  it('cannot reuse the accepted signal ID to revive a rejection', () => {
    const frame = last([open, rejected, { ...accepted, id: rejected.id }, { ...entry, signalId: rejected.id }]);
    expect(frame).toMatchObject({ entry: null, position: 'none' });
    expect(frame.decisions).toHaveLength(1);
  });
});

describe('conflicting events', () => {
  const held = [open, rejected, accepted, entry, mark] as const;

  it.each([
    ['a repeated entry ID', { ...entry, at: mark.at }, 'Event ID was already recorded'],
    ['a second entry', { ...entry, id: 'second', at: mark.at }, 'An entry fill is already recorded'],
    ['an earlier timestamp', { ...mark, id: 'late', at: day(15, 8) }, 'Event is out of time order'],
    ['a mark for another fill', { ...mark, id: 'other', entryId: 'other' }, 'Mark does not match the open position'],
    ['an exit for another fill', { ...exit, entryId: 'other' }, 'Exit fill does not match the open position'],
    ['a partial exit', { ...exit, units: 5000 }, 'Exit size does not match the open position'],
    ['a second opening', { ...open, id: 'again', at: mark.at }, 'Account is already open'],
    ['another run', { ...exit, runId: 'synthetic-eurusd-lifecycle.v2.c' }, 'Event belongs to a different run'],
    ['an earlier run version', { ...exit, runId: 'synthetic-eurusd-lifecycle.v1.a' }, 'Event belongs to a different run'],
  ] as const)('refuses %s without touching the ledger', (_, event, reason) => {
    const frames = play([...held, event]);
    const frame = frames[5];
    expect(frame.refusal).toBe(reason);
    expect(ledger(frame)).toEqual(ledger(frames[4]));
    expect(frame).toMatchObject({ equity: null, quote: null, firstGap: { reason }, firstRefusal: { reason } });
    unknownRoom(frame);
    // Frames before the conflict keep their confirmed room.
    expect(frames[4].daily.headroom).toBe(98_500);
  });

  it('keeps headroom unknown after a conflict while the ledger carries on', () => {
    const frames = play([...held, { ...exit, id: 'partial', at: mark.at, units: 5000 }, exit]);
    expect(frames[6]).toMatchObject({ refusal: null, position: 'closed', balance: 4_997_000, totalLoss: 3000 });
    unknownRoom(frames[6]);
    expect(frames[6].firstGap?.reason).toBe('Exit size does not match the open position');
  });

  it('keeps one trade and one booking after the exit', () => {
    const frame = last([...trade, { ...entry, id: 'again', at: day(15, 11) }]);
    expect(frame).toMatchObject({ refusal: 'An entry fill is already recorded', balance: 4_997_000, position: 'closed' });
    unknownRoom(frame);
  });

  it('refuses an opening that conflicts with the account terms', () => {
    const frames = run(events => { events[0] = { ...open, balance: 4_000_000 }; });
    expect(frames[0].refusal).toBe('Opening balance conflicts with account terms');
    for (const frame of frames) expect(frame).toMatchObject({ entry: null, balance: null, equity: null });
  });

  // (0.98000 − 1.08520) × 10,000 = −$1,052, less $5 commission.
  const breaching = { ...exit, price: 98_000 };

  it('preserves a confirmed breach through a later conflict', () => {
    const frames = play([open, rejected, accepted, entry, mark, breaching, { ...entry, id: 'again', at: day(15, 11) }]);
    expect(frames[5]).toMatchObject({ balance: 4_894_300, daily: { headroom: -5700, firstBreach: { at: exit.at } } });
    expect(frames[5].overall).toMatchObject({ headroom: 94_300, firstBreach: null });
    expect(frames[6].daily.firstBreach).toEqual(frames[5].daily.firstBreach);
    unknownRoom(frames[6]);
  });

  it('does not confirm a new breach from disputed evidence', () => {
    const frame = last([...held, { ...mark, id: 'other', entryId: 'other' }, breaching]);
    expect(frame).toMatchObject({ equity: 4_894_300, daily: { firstBreach: null }, overall: { firstBreach: null } });
    unknownRoom(frame);
  });

  it('cannot mix the evidence of two runs', () => {
    const other = lifecycles.c.events;
    const mixed = play(trade.flatMap((event, index) => other[index] ? [event, other[index]] : [event]));
    expect(mixed.filter(frame => !frame.refusal).map(frame => frame.event)).toEqual(trade);
    expect(mixed.filter(frame => frame.refusal).map(frame => frame.refusal))
      .toEqual(Array(6).fill('Event belongs to a different run'));
    expect(mixed.at(-1)!.balance).toBe(4_997_000);
    for (const frame of replay({ id: 'synthetic-eurusd-lifecycle.v2.c', events: trade })) {
      expect(frame).toMatchObject({ balance: null, entry: null, equity: null, quote: null });
    }
  });
});

describe('daily baseline after midnight', () => {
  it.each([
    ['a refused duplicate', { ...rejected, at: day(16, 1) }],
    ['an event from another run', { ...rejected, id: 'other', runId: 'other', at: day(16, 1) }],
    ['an accepted decision', { ...rejected, id: 'next', at: day(16, 1) }],
  ] as const)('expires on %s', (_, event) => {
    const frame = last([open, rejected, event]);
    expect(frame.daily).toMatchObject({ base: null, floor: null, headroom: null });
    expect(frame.firstGap).not.toBeNull();
  });

  it('stays expired when a later event is dated back before midnight', () => {
    const frame = last([open, rejected, { ...rejected, at: day(16, 1) }, accepted]);
    expect(frame.daily).toMatchObject({ base: null, headroom: null });
  });

  it('withholds daily room only, for an accepted exit on the next day', () => {
    const frame = run(events => { events[5] = { ...exit, at: day(16, 1) }; })[5];
    expect([frame.daily.headroom, frame.overall.headroom]).toEqual([null, 197_000]);
    expect(frame.firstGap?.reason).toBe('UTC reset unconfirmed');
  });
});

describe('missing evidence stays unavailable', () => {
  it.each([
    ['quote', { bid: null }, 'Floating P&L unavailable', null],
    ['cost', { exitCost: null }, 'Exit cost evidence incomplete', 108_420],
    ['fractional quote', { bid: 108_420.5 }, 'Floating P&L unavailable', null],
    ['negative cost', { exitCost: -1 }, 'Exit cost evidence incomplete', 108_420],
  ] as const)('withholds equity for a mark with a missing or invalid %s', (_, change, reason, bid) => {
    const frames = run(events => { events[4] = { ...mark, ...change }; });
    expect(frames[4]).toMatchObject({ equity: null, issue: reason, quote: { bid } });
    expect([frames[4].daily.headroom, frames[4].overall.headroom]).toEqual([null, null]);
    // The later exit is complete evidence; the gap stays on the record.
    expect(frames[5]).toMatchObject({ equity: 4_997_000, firstGap: { reason, at: mark.at } });
    expect(frames[5].daily.headroom).toBe(97_000);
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
  });

  it('keeps the position unresolved when the exit size is unknown', () => {
    const frame = run(events => { events[5] = { ...exit, units: null }; })[5];
    expect(frame).toMatchObject({ position: 'unknown', balance: null, realized: null, floating: null, totalLoss: null });
  });

  it('does not total a plan without a usable stop or cost', () => {
    for (const stop of [null, 108_520, 109_000]) {
      const frame = run(events => { events[2] = { ...accepted, plan: { ...accepted.plan, stop } }; })[5];
      expect(frame).toMatchObject({ plannedGross: null, plannedCosts: 500, plannedLoss: null, beyondPlan: null });
    }
    const frame = run(events => { events[2] = { ...accepted, plan: { ...accepted.plan, costs: null } }; })[5];
    expect(frame).toMatchObject({ plannedGross: 2000, plannedCosts: null, plannedLoss: null, beyondPlan: null });
  });

  it('keeps the account unavailable without an opening balance', () => {
    for (const frame of run(events => { events[0] = { ...open, balance: null }; })) {
      expect(frame).toMatchObject({ balance: null, equity: null, realized: null });
    }
  });

  it('withholds daily room without a confirmed reset', () => {
    const frame = run(events => { events[0] = { ...open, reset: false }; })[5];
    expect([frame.daily.headroom, frame.overall.headroom]).toEqual([null, 197_000]);
  });
});

it.each([
  ['a', 4_997_000, 4_997_000, 97_000],
  ['b', 5_000_000, 5_000_000, null],
  ['c', 4_997_000, 4_997_000, 97_000],
  ['d', null, null, null],
] as const)('ends run %s with the expected balance, equity and daily room', (key, balance, equity, room) => {
  const frame = replay(lifecycles[key]).at(-1)!;
  expect(frame).toMatchObject({ balance, equity });
  expect(frame.daily.headroom).toBe(room);
});

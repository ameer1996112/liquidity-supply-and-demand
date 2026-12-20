import { describe, expect, it } from 'vitest';
import { runs, type Evidence, type Run, type RunKey } from './cases';
import { replayRun, type Snapshot } from './join';

// Expected values are written by hand in cents and 0.00001 price units. None is
// computed by the code under test.
const clockAt = (hour: number, minute = 0, second = 0) => Date.UTC(2025, 0, 15, hour, minute, second);
const latest = (run: Run) => replayRun(run, run.candles.length);
const steps = (run: Run) => run.candles.map((_, index) => replayRun(run, index + 1));
const refusals = (snapshot: Snapshot) => snapshot.journal.filter(row => row.kind === 'Refused evidence').map(row => row.detail);
const titles = (snapshot: Snapshot, step: number) => snapshot.journal.filter(row => row.step === step).map(row => row.title);

/** Replaces fields on the event of one kind, or on the decision with one ID. */
const edit = (run: Run, match: string, change: Record<string, unknown>): Run => ({
  ...run,
  events: run.events.map(event => event.kind === match || event.id === match ? { ...event, ...change } as Evidence : event),
});
const requote = (run: Run, id: string, change: Record<string, unknown>): Run => ({
  ...run, quotes: run.quotes.map(quote => quote.id === `synthetic-replay-quote-${id}` ? { ...quote, ...change } : quote),
});
const recandle = (run: Run, index: number, change: Record<string, unknown>): Run => ({
  ...run, candles: run.candles.map((candle, i) => i === index ? { ...candle, ...change } : candle),
});

describe('acceptance scenario', () => {
  const [decided, held, closed] = [13, 14, 15].map(count => replayRun(runs.a, count));

  it('records the decision at the observation close without a fill', () => {
    expect(decided.asOf).toBe(clockAt(9, 5));
    expect(decided.observation).toMatchObject({ state: 'observed', plan: { price: 108_578, stop: 108_478 } });
    expect(decided.account).toMatchObject({
      entry: null, exit: null, position: 'none', balance: 5_000_000, equity: 5_000_000,
      plannedGross: 1_000, plannedCosts: 500, plannedLoss: 1_500,
    });
    expect(decided.account.daily.headroom).toBe(100_000);
    expect(decided.account.overall.headroom).toBe(200_000);
  });

  it('values the open position from that close quote', () => {
    expect(held.account).toMatchObject({
      position: 'open', balance: 4_999_750, floating: -500, unbooked: 250, equity: 4_999_000, realized: -250,
      entry: { price: 108_578, units: 10_000 }, exit: null,
      quote: { bid: 108_528, at: clockAt(9, 10) },
    });
  });

  it('closes at the authored exit for a $20 realized loss', () => {
    expect(closed.account).toMatchObject({
      position: 'closed', exit: { price: 108_428 }, balance: 4_998_000, equity: 4_998_000,
      realized: -2_000, totalLoss: 2_000, booked: 500, beyondPlan: 500, pastStop: 500, firstGap: null,
    });
    expect(closed.account.daily.headroom).toBe(98_000);
    expect(closed.account.overall.headroom).toBe(198_000);
    expect(closed.observation.exit).toEqual({ bar: 14, kind: 'stop' });
  });

  it('explains each zone step at the candle where it became known', () => {
    expect(titles(closed, 3)).toEqual(['Zone formation', 'Zone confirmation']);
    expect(titles(closed, 9)).toEqual(['Liquidity pivot confirmed', 'Sell rejected']);
    expect(titles(closed, 10)).toEqual(['Liquidity break']);
    expect(titles(closed, 12)).toEqual(['Sweep']);
    expect(titles(closed, 13)).toEqual(['First touch', 'Directional close observed', 'Buy accepted']);
    expect(titles(closed, 14)).toEqual(['Entry fill', 'Floating mark']);
    expect(titles(closed, 15)).toEqual(['Exit fill', 'Conditional level contact']);
  });

  it('takes the result from the evidence, not from the scenario', () => {
    // A different quoted exit inside the same candle: $15.80 gross plus $5.
    const moved = edit(requote(runs.a, 'exit', { bid: 108_420 }), 'exit', { price: 108_420 });
    expect(latest(moved).account).toMatchObject({ balance: 4_997_920, realized: -2_080 });
  });

  it('never turns a level contact into an exit', () => {
    const unfilled = { ...runs.a, events: runs.a.events.filter(event => event.kind !== 'exit') };
    const end = latest(unfilled);
    expect(end.observation.exit?.kind).toBe('stop');
    expect(end.account).toMatchObject({ position: 'open', exit: null, equity: null, floating: null, quote: null });
    expect(end.account.daily.headroom).toBeNull();
    expect(titles(end, 15)).toContain('No quote at candle close');
  });

  it('never fills from the V3 observation alone', () => {
    const observedOnly = { ...runs.a, events: runs.a.events.slice(0, 1), quotes: [] };
    for (const snapshot of steps(observedOnly)) {
      expect(snapshot.account).toMatchObject({ entry: null, exit: null, balance: 5_000_000 });
    }
    expect(latest(observedOnly).observation.state).toBe('observed');
  });
});

describe('future information', () => {
  const keys = Object.keys(runs) as RunKey[];
  const visible = ({ more: _more, ...rest }: Snapshot) => rest;

  it.each(keys)('run %s is the same at each step when nothing later exists', key => {
    const run = runs[key];
    run.candles.forEach((candle, index) => {
      const close = candle.openAt + 300_000;
      const truncated: Run = {
        ...run,
        candles: run.candles.slice(0, index + 1),
        quotes: run.quotes.filter(quote => quote.at <= close),
        events: run.events.filter(event => event.at <= close),
      };
      expect(visible(latest(truncated))).toEqual(visible(replayRun(run, index + 1)));
    });
  });

  it('ignores changes to later candles, quotes and fills', () => {
    const changed = edit(requote(recandle(runs.a, 14, { open: 1, high: 9, low: 1, close: 2 }), 'exit', { bid: 1 }), 'exit', { price: 1 });
    for (let count = 1; count <= 14; count++) {
      expect(replayRun(changed, count)).toEqual(replayRun(runs.a, count));
    }
  });

  it('gives the same snapshot after moving forward and back', () => {
    const first = replayRun(runs.a, 9);
    latest(runs.a);
    expect(replayRun(runs.a, 9)).toEqual(first);
  });

  it('refuses an acceptance dated before the observation closed', () => {
    const early = edit(runs.a, 'synthetic-replay-accepted-buy', { at: clockAt(9, 4, 59) });
    expect(refusals(latest(early))).toEqual([
      'V3 had recorded no directional observation at this time.', 'Fill has no earlier signal decision.',
      'No open position to value.', 'No open position to close.',
    ]);
    expect(latest(early).account.entry).toBeNull();
  });
});

describe('rejected signals', () => {
  it.each(['b', 'f', 'g', 'h'] as const)('run %s never records a fill', key => {
    for (const snapshot of steps(runs[key])) {
      expect(snapshot.account).toMatchObject({ entry: null, exit: null, position: 'none', balance: 5_000_000 });
    }
  });

  it('refuses a fill claiming the rejected early touch', () => {
    const end = latest(runs.b);
    expect(end.observation.state).toBe('rejected');
    expect(refusals(end)).toEqual(['Fill claims a rejected signal.']);
    expect(end.account.daily.headroom).toBeNull();
  });

  it('refuses an acceptance and a fill after invalidation', () => {
    const end = replayRun(runs.g, 14);
    expect(end.observation.state).toBe('invalid-wick');
    expect(refusals(end)).toEqual([
      'V3 had recorded no directional observation at this time.', 'Fill has no earlier signal decision.',
    ]);
  });

  it('shows the supply zone with a short observation and no fill', () => {
    const end = latest(runs.f);
    expect(end.observation).toMatchObject({ state: 'observed', zone: { side: 'supply' }, plan: { side: 'short' } });
    expect(end.account.decisions.map(decision => decision.outcome)).toEqual(['rejected']);
  });

  it('refuses a long acceptance of a short observation', () => {
    const forced: Run = {
      ...runs.f,
      events: [runs.f.events[0], { ...runs.a.events.find(event => event.kind === 'decision' && event.outcome === 'accepted')!, runId: runs.f.id }],
    };
    expect(refusals(latest(forced))).toEqual(['Only a long observation can be accepted.']);
  });
});

describe('same-bar geometry exception', () => {
  // Candle 12 opens on the sweep level, then sweeps and touches the zone.
  const end = latest(runs.h);

  it('keeps the diagnostic close but fails the strict entry', () => {
    expect(end.observation).toMatchObject({
      state: 'geometry', observed: 11, plan: null, exit: null, zone: { tap: 11 }, liquidity: { swept: 11 },
    });
    expect(titles(end, 12)).toContain('Geometry exception');
    expect(end.journal.map(row => row.title)).not.toContain('Directional close observed');
  });

  it('refuses the claimed acceptance and fill, leaving no fill or position', () => {
    expect(refusals(end)).toEqual([
      'V3 recorded a diagnostic close only and strict entry did not qualify.', 'Fill has no earlier signal decision.',
    ]);
    for (const snapshot of steps(runs.h)) {
      expect(snapshot.account).toMatchObject({
        entry: null, exit: null, position: 'none', balance: 5_000_000, booked: 0, decisions: [],
      });
    }
  });

  it('claims a fill that only the failed strict entry disqualifies', () => {
    // The fill matches its quote, the quote sits inside the following candle,
    // and both claims are dated after the diagnostic close.
    const [, decision, fill] = runs.h.events;
    expect(runs.h.quotes).toEqual([
      { runId: runs.h.id, id: 'synthetic-replay-quote-entry', at: clockAt(9, 0, 1), bid: 108_546, ask: 108_554 },
    ]);
    expect(runs.h.candles[12]).toMatchObject({ openAt: clockAt(9), low: 108_530, high: 108_575 });
    expect(decision).toMatchObject({ outcome: 'accepted', at: clockAt(9), plan: { entry: 108_554 } });
    expect(fill).toMatchObject({ kind: 'entry', at: clockAt(9, 0, 1), price: 108_554 });
  });
});

describe('ambiguous candle ordering', () => {
  it('leaves the outcome unknown when one candle spans stop and target', () => {
    const end = latest(runs.c);
    expect(end.observation.exit).toEqual({ bar: 13, kind: 'ambiguous' });
    expect(end.account).toMatchObject({ exit: null, realized: -250, equity: null, floating: null, totalLoss: null });
    expect(end.account.daily.headroom).toBeNull();
    expect(end.account.overall.headroom).toBeNull();
  });
});

describe('invalid evidence', () => {
  it('refuses an exit price its quote does not support and keeps the ledger', () => {
    const end = latest(runs.d);
    expect(refusals(end)).toEqual(['Exit fill price does not match its quote.']);
    expect(end.account).toMatchObject({ exit: null, balance: 4_999_750, realized: -250, equity: null });
    expect(end.account.daily.headroom).toBeNull();
  });

  const entryCases: [string, Run, string][] = [
    ['quote outside its candle', requote(runs.a, 'entry', { bid: 108_600 }), 'Quote conflicts with its candle.'],
    ['crossed quote', requote(runs.a, 'entry', { ask: 108_569 }), 'Quote is crossed.'],
    ['quote from another run', requote(runs.a, 'entry', { runId: runs.b.id }), 'Quote belongs to a different run.'],
    ['quote at another time', requote(runs.a, 'entry', { at: clockAt(9, 5, 2) }), 'Quote time does not match the evidence.'],
    ['no quote', edit(runs.a, 'entry', { quoteId: 'absent' }), 'No quote supports this evidence.'],
    ['fill at the signal instant', edit(requote(runs.a, 'entry', { at: clockAt(9, 5) }), 'entry', { at: clockAt(9, 5) }),
      'Fill is not later than its signal.'],
    ['event from another run', edit(runs.a, 'entry', { runId: runs.b.id }), 'Event belongs to a different run.'],
  ];

  it.each(entryCases)('refuses an entry with %s', (_, run, reason) => {
    const end = latest(run);
    expect(refusals(end)[0]).toBe(reason);
    expect(end.account).toMatchObject({ entry: null, balance: 5_000_000 });
  });

  it('requires a close-stamped quote to equal the candle close', () => {
    const off = edit(requote(runs.a, 'mark', { bid: 108_527 }), 'mark', { bid: 108_527 });
    expect(refusals(replayRun(off, 14))).toEqual(['Quote conflicts with its candle.']);
    expect(replayRun(off, 14).account.equity).toBeNull();
  });

  it('refuses planned levels that differ from the observation', () => {
    const wrong = edit(runs.a, 'synthetic-replay-accepted-buy', { plan: { entry: 108_578, stop: 108_468, units: 10_000, costs: 500 } });
    expect(refusals(latest(wrong))[0]).toBe('Planned levels conflict with the V3 observation.');
    expect(latest(wrong).account.entry).toBeNull();
  });

  it.each([
    ['from another run', { runId: runs.b.id }, 'Candle belongs to a different run at candle 14'],
    ['out of sequence', { openAt: clockAt(9, 10) }, 'Candle is missing or out of sequence at candle 14'],
    ['with a high below its close', { high: 108_500 }, 'Candle prices are inconsistent at candle 14'],
    ['with a fractional price', { low: 108_515.5 }, 'Candle price is invalid at candle 14'],
  ])('stops before a candle %s', (_, change, reason) => {
    const end = latest(recandle(runs.a, 13, change));
    expect(end).toMatchObject({ blocked: reason, more: false });
    expect(end.candles).toHaveLength(13);
    expect(end.account.entry).toBeNull();
  });
});

describe('missing costs', () => {
  it('leaves balance, result and room unavailable without an exit commission', () => {
    expect(latest(runs.e).account).toMatchObject({ balance: null, equity: null, realized: null, totalLoss: null });
    expect(latest(runs.e).account.daily.headroom).toBeNull();
  });

  it('leaves the balance unavailable without an entry commission', () => {
    expect(replayRun(edit(runs.a, 'entry', { commission: null }), 14).account).toMatchObject({ balance: null, equity: null });
  });

  it('leaves the planned total unavailable without planned costs', () => {
    const unpriced = edit(runs.a, 'synthetic-replay-accepted-buy', { plan: { entry: 108_578, stop: 108_478, units: 10_000, costs: null } });
    expect(latest(unpriced).account).toMatchObject({ plannedGross: 1_000, plannedCosts: null, plannedLoss: null });
  });
});

it('uses one versioned run ID across candles, quotes and events', () => {
  for (const [key, run] of Object.entries(runs)) {
    expect(run.id).toBe(`synthetic-eurusd-replay.v1.${key}`);
    for (const item of [...run.candles, ...run.quotes, ...run.events]) expect(item.runId).toBe(run.id);
  }
});

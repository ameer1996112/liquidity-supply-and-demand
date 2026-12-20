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
    // Run F's authored reason changed, so only it has a new version.
    expect(run.id).toBe(`synthetic-eurusd-replay.v${key === 'f' ? 2 : 1}.${key}`);
    for (const item of [...run.candles, ...run.quotes, ...run.events]) expect(item.runId).toBe(run.id);
  }
});

describe('short trade, Run I', () => {
  // Sells 10,000 EUR at the bid, is valued and bought back at the ask. A
  // 0.00001 move is 10 cents, and each fill costs 250 cents.
  const [decided, held, closed] = [13, 14, 15].map(count => replayRun(runs.i, count));

  it('records the short decision at the observation close without a fill', () => {
    expect(decided.observation).toMatchObject({
      state: 'observed', zone: { side: 'supply' }, plan: { side: 'short', price: 108_454, stop: 108_554, target: 108_254 },
    });
    expect(decided.account).toMatchObject({
      direction: 'short', position: 'none', entry: null, balance: 5_000_000, equity: 5_000_000,
      plannedGross: 1_000, plannedCosts: 500, plannedLoss: 1_500,
    });
    expect([decided.account.daily.headroom, decided.account.overall.headroom]).toEqual([100_000, 200_000]);
    expect(titles(decided, 13)).toEqual(['First touch', 'Directional close observed', 'Sell accepted']);
  });

  it('gains as the ask falls below the entry bid', () => {
    expect(held.account).toMatchObject({
      position: 'open', balance: 4_999_750, floating: 1_000, unbooked: 250, equity: 5_000_500, realized: -250,
      entry: { price: 108_454, units: 10_000 }, exit: null, quote: { ask: 108_354, at: clockAt(9, 10) },
    });
    expect([held.account.daily.headroom, held.account.daily.consumed, held.account.overall.headroom])
      .toEqual([100_500, 0, 200_500]);
    expect(held.journal.find(row => row.title === 'Floating mark')?.detail).toBe('Exit-side ask 1.08354.');
  });

  it('buys back past the stop and loses $5 more than planned', () => {
    expect(closed.account).toMatchObject({
      position: 'closed', exit: { price: 108_604 }, balance: 4_998_000, equity: 4_998_000, floating: 0,
      pricePnl: -1_500, grossLoss: 1_500, booked: 500, totalLoss: 2_000, realized: -2_000,
      plannedLoss: 1_500, pastStop: 500, beyondPlan: 500, firstGap: null, firstRefusal: null,
    });
    expect([closed.account.daily.headroom, closed.account.overall.headroom]).toEqual([98_000, 198_000]);
    expect(closed.observation.exit).toEqual({ bar: 14, kind: 'stop' });
  });

  it('lists the quote behind each fill and mark with the side it used', () => {
    expect(closed.quoteEvidence.map(({ role, pricedAt, quote: { bid, ask } }) => [role, pricedAt, bid, ask])).toEqual([
      ['entry', 'bid', 108_454, 108_462], ['mark', 'ask', 108_346, 108_354], ['exit', 'ask', 108_596, 108_604],
    ]);
    expect(decided.quoteEvidence).toEqual([]);
    expect(held.quoteEvidence).toHaveLength(2);
    expect(latest(runs.a).quoteEvidence.map(item => item.pricedAt)).toEqual(['ask', 'bid', 'bid']);
  });

  /** Run I marked at `ask`, with the second candle closing at the matching bid. */
  const marked = (ask: number) => edit(
    requote(recandle(runs.i, 13, {
      high: Math.max(108_470, ask - 8), low: Math.min(108_340, ask - 8), close: ask - 8,
    }), 'short-mark', { bid: ask - 8, ask }),
    'mark', { ask },
  );

  it.each([
    ['favorable', 108_254, 2_000, 5_001_500],
    ['unchanged', 108_454, 0, 4_999_500],
    ['adverse', 108_504, -500, 4_999_000],
    ['adverse past the stop', 108_604, -1_500, 4_998_000],
  ])('values a %s move at the ask', (_, ask, floating, equity) => {
    expect(replayRun(marked(ask), 14).account).toMatchObject({ floating, equity, firstRefusal: null });
  });

  it('realizes a favorable exit as profit, inside plan', () => {
    const target = edit(
      requote(recandle(runs.i, 14, { high: 108_350, low: 108_240, close: 108_250 }), 'short-exit',
        { bid: 108_246, ask: 108_254 }),
      'exit', { price: 108_254 },
    );
    expect(latest(target).account).toMatchObject({
      position: 'closed', pricePnl: 2_000, realized: 1_500, balance: 5_001_500, pastStop: 0, beyondPlan: 0,
    });
    expect([latest(target).account.daily.headroom, latest(target).account.overall.headroom]).toEqual([101_500, 201_500]);
  });

  it('is the same at each step whatever comes later', () => {
    const changed = edit(
      requote(recandle(runs.i, 14, { open: 1, high: 9, low: 1, close: 2 }), 'short-exit', { bid: 1, ask: 2 }),
      'exit', { price: 2 },
    );
    for (let count = 1; count <= 14; count++) expect(replayRun(changed, count)).toEqual(replayRun(runs.i, count));
    for (let count = 1; count <= 12; count++) expect(replayRun(runs.i, count).account.direction).toBeNull();
  });
});

describe('short signals and evidence that are refused', () => {
  const sellId = 'synthetic-replay-accepted-sell';
  const noFill = (run: Run) => {
    for (const snapshot of steps(run)) {
      expect(snapshot.account).toMatchObject({ entry: null, exit: null, position: 'none', balance: 5_000_000 });
      expect(snapshot.quoteEvidence).toEqual([]);
    }
  };

  it('never fills a rejected short signal', () => {
    const rejected = edit(runs.i, sellId, { outcome: 'rejected' });
    noFill(rejected);
    expect(latest(rejected).account.direction).toBeNull();
    expect(refusals(latest(rejected))[0]).toBe('Fill claims a rejected signal.');
  });

  it('refuses a short fill that claims the rejected early buy', () => {
    const claimed = edit(runs.i, 'entry', { signalId: 'synthetic-replay-rejected-early-buy' });
    noFill(claimed);
    expect(refusals(latest(claimed))[0]).toBe('Fill claims a rejected signal.');
  });

  it('refuses a short acceptance of a long observation', () => {
    const forced = edit(runs.a, 'synthetic-replay-accepted-buy', { side: 'sell' });
    noFill(forced);
    expect(refusals(latest(forced))[0]).toBe('Only a short observation can be accepted.');
  });

  it('refuses a short acceptance before the observation closed', () => {
    const early = edit(runs.i, sellId, { at: clockAt(9, 4, 59) });
    noFill(early);
    expect(refusals(latest(early))[0]).toBe('V3 had recorded no directional observation at this time.');
  });

  it.each([
    ['is crossed', { ask: 108_453 }, 'Quote is crossed'],
    ['has a bid outside its candle', { bid: 108_000 }, 'Quote conflicts with its candle'],
    ['belongs to another run', { runId: runs.a.id }, 'Quote belongs to a different run'],
    ['is stamped at another time', { at: clockAt(9, 5, 2) }, 'Quote time does not match the evidence'],
    ['is missing', { id: 'elsewhere' }, 'No quote supports this evidence'],
    ['has no bid', { bid: null }, 'Entry fill price does not match its quote'],
  ])('refuses the short entry when its quote %s', (_, change, reason) => {
    const bad = requote(runs.i, 'short-entry', change);
    noFill(bad);
    expect(refusals(latest(bad))[0]).toBe(`${reason}.`);
  });

  it('refuses a short entry priced at the ask', () => {
    const wrong = edit(runs.i, 'entry', { price: 108_462 });
    noFill(wrong);
    expect(refusals(latest(wrong))[0]).toBe('Entry fill price does not match its quote.');
  });

  it.each([
    ['is priced at the bid', edit(runs.i, 'exit', { price: 108_596 }), 'Exit fill price does not match its quote'],
    ['has a crossed quote', requote(runs.i, 'short-exit', { ask: 108_595 }), 'Quote is crossed'],
    ['has no ask', requote(runs.i, 'short-exit', { ask: null }), 'Exit fill price does not match its quote'],
    ['has no bid to check the ask', requote(runs.i, 'short-exit', { bid: null }), 'Quote has no bid to check its ask against'],
  ])('keeps the short open and headroom unknown when its exit %s', (_, bad, reason) => {
    const end = latest(bad);
    expect(refusals(end)).toEqual([`${reason}.`]);
    expect(end.account).toMatchObject({ position: 'open', exit: null, balance: 4_999_750, equity: null });
    expect([end.account.daily.headroom, end.account.overall.headroom]).toEqual([null, null]);
    expect(end.quoteEvidence.map(item => item.role)).toEqual(['entry', 'mark']);
  });

  it('never values a short from the bid', () => {
    const bidOnly = edit(runs.i, 'mark', { ask: undefined, bid: 108_346 });
    const held = replayRun(bidOnly, 14);
    expect(held.account).toMatchObject({ position: 'open', floating: null, equity: null, quote: { ask: null } });
    expect(held.account.firstGap?.reason).toBe('Floating P&L unavailable');
    expect(held.account.daily.headroom).toBeNull();
  });

  it.each([
    ['no quote at the close', { ...runs.i, events: runs.i.events.filter(event => event.kind !== 'mark') }, 14],
    ['no ask on the mark', edit(requote(runs.i, 'short-mark', { ask: null }), 'mark', { ask: null }), 14],
    ['no exit cost on the mark', edit(runs.i, 'mark', { exitCost: null }), 14],
    ['no entry commission', edit(runs.i, 'entry', { commission: null }), 14],
    ['no exit commission', edit(runs.i, 'exit', { commission: null }), 15],
    ['no exit price', edit(requote(runs.i, 'short-exit', { ask: null }), 'exit', { price: null }), 15],
  ])('leaves figures unavailable with %s', (_, missing, count) => {
    const end = replayRun(missing, count);
    expect(end.account.equity).toBeNull();
    expect([end.account.daily.headroom, end.account.overall.headroom]).toEqual([null, null]);
    expect(end.account.firstGap).not.toBeNull();
  });
});

// Values no price or size can take. Each is stated, so none of them is missing evidence.
const unusableBids = (valid: number) => [
  ['not a number', Number.NaN], ['fractional', valid + 0.5], ['infinite', Infinity], ['negatively infinite', -Infinity],
] as const;
const unusableSizes = [
  ['zero', 0], ['negative', -10_000], ['not a micro lot', 1_500], ['fractional', 10_000.5], ['not a number', Number.NaN],
  ['infinite', Infinity], ['negatively infinite', -Infinity], ['above the limit', 100_001_000],
] as const;

/** Every quote-backed record of one run: which side prices it and the valid bid behind it. */
const supported = [
  ['long entry, priced at the ask', runs.a, 'entry', 'entry', 14, 108_570],
  ['long mark, priced at the bid', runs.a, 'mark', 'mark', 14, 108_528],
  ['long exit, priced at the bid', runs.a, 'exit', 'exit', 15, 108_428],
  ['short entry, priced at the bid', runs.i, 'short-entry', 'entry', 14, 108_454],
  ['short mark, priced at the ask', runs.i, 'short-mark', 'mark', 14, 108_346],
  ['short exit, priced at the ask', runs.i, 'short-exit', 'exit', 15, 108_596],
] as const;

describe.each(supported)('unusable supporting bid, %s', (_, run, quote, kind, count, valid) => {
  it.each(unusableBids(valid))('refuses a bid that is %s', (_, bid) => {
    // A fill or mark that states the bid as its own price states the same unusable value.
    const bad = requote(run, quote, { bid });
    const priced = run.events.find(event => event.kind === kind)!;
    const claims = priced.kind === 'mark' ? priced.bid === valid : 'price' in priced && priced.price === valid;
    const end = replayRun(claims ? edit(bad, kind, { [kind === 'mark' ? 'bid' : 'price']: bid }) : bad, count);
    expect(refusals(end)[0]).toBe('Quote bid is not a valid price.');
    expect(end.quoteEvidence.map(item => item.role)).not.toContain(kind);
    const before = replayRun(run, count).account;
    if (kind === 'entry') {
      expect(end.account).toMatchObject({ entry: null, position: 'none', balance: 5_000_000, booked: 0 });
    } else {
      expect(end.account).toMatchObject({ entry: before.entry, exit: null, position: 'open', balance: 4_999_750, booked: 250 });
      expect(end.account.equity).toBeNull();
    }
    expect([end.account.daily.headroom, end.account.overall.headroom]).toEqual([null, null]);
  });
});

describe.each(unusableSizes)('short fill size that is %s', (_, units) => {
  it('refuses the entry, booking no commission and opening no position', () => {
    const bad = edit(runs.i, 'entry', { units });
    expect(refusals(latest(bad))[0]).toBe('Fill size is invalid.');
    for (const snapshot of steps(bad)) {
      expect(snapshot.account).toMatchObject({ entry: null, exit: null, position: 'none', balance: 5_000_000, booked: 0 });
      expect(snapshot.quoteEvidence).toEqual([]);
    }
  });

  it('refuses the exit, keeping the confirmed short and balance', () => {
    const end = latest(edit(runs.i, 'exit', { units }));
    expect(refusals(end)).toEqual(['Fill size is invalid.']);
    expect(end.account).toMatchObject({
      entry: { units: 10_000 }, exit: null, position: 'open', balance: 4_999_750, booked: 250, equity: null,
    });
    expect([end.account.daily.headroom, end.account.overall.headroom]).toEqual([null, null]);
    expect(end.quoteEvidence.map(item => item.role)).toEqual(['entry', 'mark']);
  });
});

describe('missing short fill size stays missing evidence', () => {
  it('records the entry and its commission without a size', () => {
    const end = replayRun(edit(runs.i, 'entry', { units: null }), 14);
    expect(refusals(end)).toEqual([]);
    expect(end.account).toMatchObject({ entry: { units: null }, position: 'open', balance: 4_999_750, booked: 250 });
    expect(end.account.firstGap?.reason).toBe('Entry fill evidence incomplete');
  });

  it('records the exit and leaves the position and result unresolved', () => {
    const end = latest(edit(runs.i, 'exit', { units: null }));
    expect(refusals(end)).toEqual([]);
    expect(end.account).toMatchObject({ exit: { units: null }, position: 'unknown', balance: null, booked: 500 });
  });
});

describe('legacy Run F', () => {
  it('says why its short signal is rejected without denying short execution', () => {
    const [decision] = latest(runs.f).account.decisions;
    expect(decision).toMatchObject({ outcome: 'rejected', side: 'sell' });
    expect(decision.reason).toBe(
      'Rejected as authored by this legacy fixture, which predates short execution. Run I shows a complete short trade.',
    );
    expect(runs.f.id).toBe('synthetic-eurusd-replay.v2.f');
  });
});

const unusableAsks = unusableBids;

/** Every quote-backed record: whether its own price is the ask, and the valid ask behind it. */
const asked = [
  ['long entry, priced at the ask', runs.a, 'entry', 'entry', 14, 108_578, true],
  ['long mark, priced at the bid', runs.a, 'mark', 'mark', 14, 108_536, false],
  ['long exit, priced at the bid', runs.a, 'exit', 'exit', 15, 108_436, false],
  ['short entry, priced at the bid', runs.i, 'short-entry', 'entry', 14, 108_462, false],
  ['short mark, priced at the ask', runs.i, 'short-mark', 'mark', 14, 108_354, true],
  ['short exit, priced at the ask', runs.i, 'short-exit', 'exit', 15, 108_604, true],
] as const;

describe.each(asked)('unusable ask, %s', (_, run, quote, kind, count, valid, priced) => {
  it.each(unusableAsks(valid))('refuses an ask that is %s before the ledger changes', (_, ask) => {
    const bad = requote(run, quote, { ask });
    // A record priced at the ask states the same unusable value as its own price.
    const stated = priced ? edit(bad, kind, { [kind === 'mark' ? 'ask' : 'price']: ask }) : bad;
    const end = replayRun(stated, count);
    expect(refusals(end)[0]).toBe(priced ? 'Ask price is invalid.' : 'Quote ask is not a valid price.');
    expect(end.quoteEvidence.map(item => item.role)).not.toContain(kind);
    const before = replayRun(run, count).account;
    if (kind === 'entry') {
      expect(end.account).toMatchObject({ entry: null, position: 'none', balance: 5_000_000, booked: 0 });
    } else {
      expect(end.account).toMatchObject({ entry: before.entry, exit: null, position: 'open', balance: 4_999_750, booked: 250 });
      expect(end.account.equity).toBeNull();
    }
    expect([end.account.daily.headroom, end.account.overall.headroom]).toEqual([null, null]);
  });
});

describe.each(asked.filter(record => !record[6]))('absent ask, %s', (_, run, quote, _kind, count) => {
  it('is still accepted where nothing is priced from it', () => {
    const end = replayRun(requote(run, quote, { ask: null }), count);
    expect(refusals(end)).toEqual([]);
    expect(end.account).toEqual(replayRun(run, count).account);
  });
});

describe.each(unusableSizes)('long fill size that is %s', (_, units) => {
  it('refuses the entry, booking no commission and opening no position', () => {
    const bad = edit(runs.a, 'entry', { units });
    expect(refusals(latest(bad))[0]).toBe('Fill size is invalid.');
    for (const snapshot of steps(bad)) {
      expect(snapshot.account).toMatchObject({ entry: null, exit: null, position: 'none', balance: 5_000_000, booked: 0 });
      expect(snapshot.quoteEvidence).toEqual([]);
    }
  });

  it('refuses the exit, keeping the confirmed long and balance', () => {
    const end = latest(edit(runs.a, 'exit', { units }));
    expect(refusals(end)).toEqual(['Fill size is invalid.']);
    expect(end.account).toMatchObject({
      entry: { units: 10_000 }, exit: null, position: 'open', balance: 4_999_750, booked: 250, equity: null,
    });
    expect([end.account.daily.headroom, end.account.overall.headroom]).toEqual([null, null]);
    expect(end.quoteEvidence.map(item => item.role)).toEqual(['entry', 'mark']);
  });
});

describe('missing long fill size stays missing evidence', () => {
  it('records the entry and its commission without a size', () => {
    const end = replayRun(edit(runs.a, 'entry', { units: null }), 14);
    expect(refusals(end)).toEqual([]);
    expect(end.account).toMatchObject({ entry: { units: null }, position: 'open', balance: 4_999_750, booked: 250 });
    expect(end.account.firstGap?.reason).toBe('Entry fill evidence incomplete');
  });

  it('records the exit and leaves the position and result unresolved', () => {
    const end = latest(edit(runs.a, 'exit', { units: null }));
    expect(refusals(end)).toEqual([]);
    expect(end.account).toMatchObject({ exit: { units: null }, position: 'unknown', balance: null, booked: 500 });
  });
});

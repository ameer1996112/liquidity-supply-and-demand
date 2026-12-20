// Authored synthetic evidence for one EUR/USD 5-minute session. Candles are bid
// prices in integer 0.00001 USD per EUR, money is integer USD cents. Every
// candle, quote and event carries its run's versioned ID. Fills are written
// here as hypothetical execution evidence; nothing derives them from V3.
import type { LifecycleEvent } from '../lifecycle/replay';
import { scenarios, type Candle } from '../v3/cases';

export const interval = 5 * 60 * 1000;
export const sessionStart = Date.UTC(2025, 0, 15, 8);

export type RunCandle = Candle & Readonly<{ runId: string; openAt: number }>;
export type Quote = Readonly<{ runId: string; id: string; at: number; bid: number | null; ask: number | null }>;
/** A ledger event. Fills and marks name the quote that supports them. */
export type Evidence = LifecycleEvent & Readonly<{ quoteId?: string }>;
export type Run = Readonly<{
  id: string;
  name: string;
  candles: readonly RunCandle[];
  quotes: readonly Quote[];
  events: readonly Evidence[];
}>;

const at = (hour: number, minute = 0, second = 0) => Date.UTC(2025, 0, 15, hour, minute, second);
const bar = (open: number, high: number, low: number, close: number): Candle => ({ open, high, low, close });

type Unrun<T> = T extends unknown ? Omit<T, 'runId'> : never;

const account = { kind: 'opening', id: 'synthetic-replay-opening', at: at(0), balance: 5_000_000, reset: true } as const;
const earlySell = {
  kind: 'decision', id: 'synthetic-replay-rejected-sell', at: at(8, 45), side: 'sell', outcome: 'rejected',
  reason: 'No confirmed supply zone supports a sell.',
} as const;
const buy = {
  kind: 'decision', id: 'synthetic-replay-accepted-buy', at: at(9, 5), side: 'buy', outcome: 'accepted',
  reason: 'Accepted by the fixture after the V3 long observation. No strategy guard was evaluated.',
  plan: { entry: 108_578, stop: 108_478, units: 10_000, costs: 500 },
} as const;
const entry = {
  kind: 'entry', id: 'synthetic-replay-entry', at: at(9, 5, 1), signalId: buy.id, quoteId: 'synthetic-replay-quote-entry',
  price: 108_578, units: 10_000, commission: 250,
} as const;
const mark = {
  kind: 'mark', id: 'synthetic-replay-mark', at: at(9, 10), entryId: entry.id, quoteId: 'synthetic-replay-quote-mark',
  bid: 108_528, exitCost: 250,
} as const;
const exit = {
  kind: 'exit', id: 'synthetic-replay-exit', at: at(9, 12), entryId: entry.id, quoteId: 'synthetic-replay-quote-exit',
  price: 108_428, units: 10_000, commission: 250,
} as const;

const entryQuote = { id: entry.quoteId, at: entry.at, bid: 108_570, ask: 108_578 };
const markQuote = { id: mark.quoteId, at: mark.at, bid: 108_528, ask: 108_536 };
const exitQuote = { id: exit.quoteId, at: exit.at, bid: 108_428, ask: 108_436 };

// The V3 demand case through its observation candle, then two later candles.
const demand = scenarios.demand.bars;
const floating = bar(108_575, 108_586, 108_515, 108_528);
const stopped = bar(108_528, 108_534, 108_415, 108_436);
const trade = [...demand, floating, stopped];
const quotes = [entryQuote, markQuote, exitQuote];
const complete = [account, earlySell, buy, entry, mark, exit];

function run(
  name: string, key: string, bars: readonly Candle[],
  quoted: readonly Omit<Quote, 'runId'>[], events: readonly Unrun<Evidence>[],
): Run {
  const id = `synthetic-eurusd-replay.v1.${key}`;
  return {
    id, name,
    candles: bars.map((candle, index) => ({ ...candle, runId: id, openAt: sessionStart + index * interval })),
    quotes: quoted.map(quote => ({ ...quote, runId: id })),
    events: events.map(event => ({ ...event, runId: id }) as Evidence),
  };
}

export const runs = {
  /** Complete hypothetical trade: the acceptance scenario. */
  a: run('Run A', 'a', trade, quotes, complete),
  /** A fill claims a signal that was rejected after an early touch. */
  b: run('Run B', 'b', [...scenarios.early.bars, bar(108_532, 108_560, 108_520, 108_545)],
    [{ id: entry.quoteId, at: at(8, 25, 1), bid: 108_530, ask: 108_538 }],
    [
      account,
      {
        kind: 'decision', id: 'synthetic-replay-rejected-buy', at: at(8, 25), side: 'buy', outcome: 'rejected',
        reason: 'The first touch came before an ordered break and sweep.',
      },
      { ...entry, at: at(8, 25, 1), signalId: 'synthetic-replay-rejected-buy', price: 108_538 },
    ]),
  /** The candle after entry spans both levels and no timestamped exit exists. */
  c: run('Run C', 'c', scenarios.both.bars, [entryQuote], [account, earlySell, buy, entry]),
  /** The exit fill states a price that its quote does not support. */
  d: run('Run D', 'd', trade, quotes, [account, earlySell, buy, entry, mark, { ...exit, price: 108_478 }]),
  /** The exit fill has no commission. */
  e: run('Run E', 'e', trade, quotes, [account, earlySell, buy, entry, mark, { ...exit, commission: null }]),
  /** A supply zone. The hypothetical ledger is long only. */
  f: run('Run F', 'f', scenarios.supply.bars, [], [
    account,
    {
      kind: 'decision', id: 'synthetic-replay-rejected-short', at: at(9, 5), side: 'sell', outcome: 'rejected',
      reason: 'Short execution is not modelled by this hypothetical account.',
    },
  ]),
  /** The zone is invalidated, yet an acceptance and a fill are claimed. */
  g: run('Run G', 'g', [...scenarios.wick.bars, floating], [entryQuote], [account, earlySell, buy, entry]),
  /**
   * Sweep and touch share a candle. V3 keeps a diagnostic close but the strict
   * entry fails, yet an acceptance and an otherwise valid fill are claimed.
   */
  h: run('Run H', 'h', [...scenarios.geometry.bars, bar(108_554, 108_575, 108_530, 108_560)],
    [{ id: entry.quoteId, at: at(9, 0, 1), bid: 108_546, ask: 108_554 }],
    [
      account,
      { ...buy, at: at(9), plan: { entry: 108_554, stop: 108_454, units: 10_000, costs: 500 } },
      { ...entry, at: at(9, 0, 1), price: 108_554 },
    ]),
} satisfies Record<string, Run>;

export type RunKey = keyof typeof runs;

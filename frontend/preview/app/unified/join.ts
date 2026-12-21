// Joins one run's candles, quotes and ledger evidence at a closed-candle cursor.
// V3 rules stay in ../v3 and money stays in ../lifecycle/replay. Only candles up
// to the cursor, and events dated no later than its close, reach either one.
import { price as ledgerPrice, replay as account, type Direction, type Frame as Account } from '../lifecycle/replay';
import { eventNames } from '../lifecycle/dashboard';
import { clock as barClock, price } from '../v3/cases';
import { explain } from '../v3/inspector';
import { replay as observe, type Frame as Observation } from '../v3/lifecycle';
import { interval, sessionStart, type Evidence, type Quote, type Run, type RunCandle } from './cases';

export const closeOf = (candle: RunCandle) => candle.openAt + interval;

export type JournalRow = Readonly<{
  /** Number of closed candles at which this row becomes known. */
  step: number;
  at: number;
  kind: 'V3 observation' | 'Hypothetical decision' | 'Hypothetical fill' | 'Quote evidence' | 'Account' | 'Refused evidence';
  title: string;
  detail: string;
  account: Account;
}>;

export type QuoteEvidence = Readonly<{
  role: 'entry' | 'mark' | 'exit';
  eventId: string;
  quote: Quote;
  /** The side this fill or valuation takes its price from. */
  pricedAt: 'bid' | 'ask';
}>;

/** A long buys to open and sells to close. A short does the reverse. */
const priceSide = (kind: QuoteEvidence['role'], direction: Direction | null) =>
  (kind === 'entry') === (direction === 'short') ? 'bid' : 'ask';

export type Snapshot = Readonly<{
  runId: string;
  candles: readonly RunCandle[];
  asOf: number;
  observation: Observation;
  account: Account;
  journal: readonly JournalRow[];
  /** The quotes behind the fills and marks the ledger accepted, in ledger order. */
  quoteEvidence: readonly QuoteEvidence[];
  /** Why the replay cannot advance past these candles, if it cannot. */
  blocked: string | null;
  more: boolean;
}>;

function candleIssue(candle: RunCandle, index: number, runId: string): string | null {
  const { open, high, low, close } = candle;
  if (candle.runId !== runId) return 'Candle belongs to a different run';
  if (candle.openAt !== sessionStart + index * interval) return 'Candle is missing or out of sequence';
  if (![open, high, low, close].every(value => Number.isSafeInteger(value) && value > 0)) return 'Candle price is invalid';
  if (low > Math.min(open, close) || high < Math.max(open, close)) return 'Candle prices are inconsistent';
  return null;
}

/** Cross-checks an event against V3 knowledge and quotes at its own time. */
function evidenceIssue(
  run: Run, candles: readonly RunCandle[], observations: readonly Observation[], event: Evidence,
  direction: Direction | null,
): string | null {
  if (event.kind === 'opening') return null;
  if (event.kind === 'decision') {
    if (event.outcome !== 'accepted') return null;
    const known = observations[candles.findLastIndex(candle => closeOf(candle) <= event.at)];
    const seen = known?.plan;
    if (!seen) {
      return known?.observed != null
        ? 'V3 recorded a diagnostic close only and strict entry did not qualify'
        : 'V3 had recorded no directional observation at this time';
    }
    const wanted = event.side === 'sell' ? 'short' : 'long';
    if (seen.side !== wanted) return `Only a ${wanted} observation can be accepted`;
    const { entry, stop } = event.plan;
    return (entry !== null && entry !== seen.price) || (stop !== null && stop !== seen.stop)
      ? 'Planned levels conflict with the V3 observation' : null;
  }
  if (event.kind === 'entry') {
    const signal = run.events.find(item => item.kind === 'decision' && item.id === event.signalId);
    if (signal && event.at <= signal.at) return 'Fill is not later than its signal';
  }
  const quote = run.quotes.find(item => item.id === event.quoteId);
  if (!quote) return 'No quote supports this evidence';
  if (quote.runId !== run.id) return 'Quote belongs to a different run';
  if (quote.at !== event.at) return 'Quote time does not match the evidence';
  const candle = candles.find(item => item.openAt < quote.at && quote.at <= closeOf(item));
  if (!candle) return 'No candle covers the quote';
  const { bid, ask } = quote;
  // The bid ties the quote to its candle, and NaN or a fraction would pass the range check.
  if (bid !== null && ledgerPrice(bid) === null) return 'Quote bid is not a valid price';
  if (ask !== null && ledgerPrice(ask) === null) return 'Quote ask is not a valid price';
  if (bid !== null && (bid < candle.low || bid > candle.high || (quote.at === closeOf(candle) && bid !== candle.close))) {
    return 'Quote conflicts with its candle';
  }
  if (bid !== null && ask !== null && ask < bid) return 'Quote is crossed';
  const side = priceSide(event.kind, direction);
  const claimed = event.kind === 'mark' ? event[side] ?? null : event.price;
  if (claimed === null) return null;
  if (claimed !== quote[side]) return `${eventNames[event.kind]} price does not match its quote`;
  // Candles are bid prices, so only the bid ties a short's ask to its candle.
  return direction === 'short' && side === 'ask' && bid === null
    ? 'Quote has no bid to check its ask against' : null;
}

type Note = Pick<JournalRow, 'title' | 'detail'>;

/** What became known at this close that was not known at the previous one. */
function observed(before: Observation | undefined, now: Observation, index: number): Note[] {
  const notes: Note[] = [];
  const note = (title: string, detail: string) => notes.push({ title, detail });
  const { zone, liquidity, state, plan, exit } = now;
  const candle = (i: number) => `Candle ${i + 1} (${barClock(i)})`;
  if (!zone) return notes;
  const demand = zone.side === 'demand';
  const side = demand ? 'demand' : 'supply';
  if (!before?.zone) {
    note('Zone formation', `${candle(zone.origin)} is the origin of a ${side} ${zone.formation} zone, `
      + `${price(zone.bottom)} – ${price(zone.top)}.`);
    note('Zone confirmation', `${candle(zone.confirmed)} closed ${demand ? 'above the origin high' : 'below the origin low'}.`);
  }
  // A newer pivot can replace the one on record before the first touch.
  const same = before?.liquidity?.pivot === liquidity?.pivot;
  if (liquidity) {
    if (!same) {
      note('Liquidity pivot confirmed', `${candle(liquidity.pivot)} ${demand ? 'low' : 'high'} ${price(liquidity.level)} `
        + `survived two later closes. Anchor ${price(liquidity.anchor)}.`);
    }
    if (liquidity.broken !== null && !(same && before?.liquidity?.broken != null)) {
      note('Liquidity break', `${candle(liquidity.broken)} traded ${demand ? 'above' : 'below'} the anchor ${price(liquidity.anchor)}.`);
    }
    if (liquidity.swept !== null && !(same && before?.liquidity?.swept != null)) {
      note('Sweep', `${candle(liquidity.swept)} traded ${demand ? 'below' : 'above'} the pivot level ${price(liquidity.level)}.`);
    }
  }
  if (zone.tap !== null && before?.zone?.tap == null) {
    note('First touch', `${candle(zone.tap)} was the first return into the zone.`);
  }
  // These states are outcomes. The others are described by the rows above.
  const outcomes = ['unordered', 'rejected', 'invalid-wick', 'invalid-close', 'expired-route',
    'ambiguous-route', 'ambiguous-break', 'ambiguous-touch', 'geometry', 'distance'];
  if (state !== before?.state && outcomes.includes(state)) {
    const [title, detail] = explain({ ...now, exit: null });
    note(title, detail);
  }
  if (plan && !before?.plan) {
    note('Directional close observed', `${candle(index)} closed at ${price(plan.price)}. An observation, not a fill.`);
  }
  if (exit && !before?.exit) {
    note('Conditional level contact', exit.kind === 'ambiguous'
      ? `${candle(exit.bar)} spans both stop and target. Their order is unknown and no exit is inferred.`
      : `${candle(exit.bar)} reaches the conditional ${exit.kind}. A level contact, not a fill.`);
  }
  return notes;
}

function recorded(frame: Account): Pick<JournalRow, 'kind' | 'title' | 'detail'> {
  const { event, refusal, issue } = frame;
  if (refusal) return { kind: 'Refused evidence', title: `${eventNames[event.kind]} refused`, detail: `${refusal}.` };
  const detail = (text: string) => issue ? `${text} ${issue}.` : text;
  switch (event.kind) {
    case 'opening':
      return { kind: 'Account', title: eventNames.opening, detail: detail('Hypothetical account opened.') };
    case 'decision':
      return {
        kind: 'Hypothetical decision',
        title: `${event.side === 'buy' ? 'Buy' : 'Sell'} ${event.outcome}`,
        detail: event.reason,
      };
    case 'mark': {
      const side = frame.direction === 'short' ? 'ask' : 'bid';
      const value = frame.quote?.[side];
      return {
        kind: 'Quote evidence', title: eventNames.mark,
        detail: detail(value == null ? '' : `Exit-side ${side} ${price(value)}.`).trim(),
      };
    }
    default: {
      const fill = event.kind === 'entry' ? frame.entry! : frame.exit!;
      const at = fill.price === null ? 'an unavailable price' : price(fill.price);
      return { kind: 'Hypothetical fill', title: eventNames[event.kind], detail: detail(`Authored fill at ${at}.`) };
    }
  }
}

export function replayRun(run: Run, count: number): Snapshot {
  const requested = run.candles.slice(0, Math.max(1, count));
  const bad = requested.findIndex((candle, index) => candleIssue(candle, index, run.id) !== null);
  const candles = bad < 0 ? requested : requested.slice(0, bad);
  const blocked = bad < 0 ? null : `${candleIssue(requested[bad], bad, run.id)} at candle ${bad + 1}`;
  if (!candles.length) throw new Error(blocked ?? 'Run has no candles');
  const observations = observe(candles);

  const events: Evidence[] = [];
  // Stand-ins for a quote that was never authored. They carry no price.
  const gaps = new Set<Evidence>();
  const verify = (event: Evidence, direction: Direction | null) =>
    gaps.has(event) ? null : evidenceIssue(run, candles, observations, event, direction);
  const settle = () => account({ id: run.id, events }, verify);
  let frames: Account[] = [];
  let next = 0;
  const journal: JournalRow[] = [];

  candles.forEach((candle, index) => {
    const close = closeOf(candle);
    const known = frames.length;
    // Authored order is kept: an earlier-dated event after a later one is refused.
    while (next < run.events.length && run.events[next].at <= close) events.push(run.events[next++]);
    frames = settle();
    const last = frames.at(-1);
    // An open position is valued at each close by that close's quote, or not at all.
    if (last?.position === 'open' && !frames.some(frame => frame.quote?.at === close)) {
      const gap: Evidence = {
        kind: 'mark', runId: run.id, id: `no-quote-${close}`, at: close, entryId: last.entry!.id, bid: null, exitCost: null,
      };
      gaps.add(gap);
      events.push(gap);
      frames = settle();
    }
    const current = frames.at(-1);
    if (!current) throw new Error('Run has no account evidence');

    const rows: JournalRow[] = observed(observations[index - 1], observations[index], index)
      .map(note => ({ ...note, kind: 'V3 observation', step: index + 1, at: close, account: current }));
    for (const frame of frames.slice(known)) {
      const gap = gaps.has(frame.event);
      rows.push({
        ...(gap
          ? { kind: 'Quote evidence', title: 'No quote at candle close', detail: 'The open position is not valued.' }
          : recorded(frame)),
        step: index + 1, at: frame.event.at, account: frame,
      });
    }
    // Display order only. At the same instant the observation precedes the ledger.
    journal.push(...rows.sort((a, b) => a.at - b.at));
  });

  const last = frames.at(-1)!;
  // Only accepted events: verification has already tied each to its own quote.
  const quoteEvidence: QuoteEvidence[] = frames.flatMap(({ event, refusal, direction }) => {
    if (refusal || gaps.has(event) || (event.kind !== 'entry' && event.kind !== 'mark' && event.kind !== 'exit')) return [];
    const quote = run.quotes.find(item => item.id === (event as Evidence).quoteId)!;
    return [{ role: event.kind, eventId: event.id, quote, pricedAt: priceSide(event.kind, direction) }];
  });
  return {
    runId: run.id,
    candles,
    asOf: closeOf(candles.at(-1)!),
    observation: observations.at(-1)!,
    account: gaps.has(last.event) ? { ...last, quote: null } : last,
    journal,
    quoteEvidence,
    blocked,
    more: !blocked && candles.length < run.candles.length,
  };
}

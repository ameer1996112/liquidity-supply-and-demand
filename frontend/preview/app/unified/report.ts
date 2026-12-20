// A JSON record of what one replay step knows. It is built from the snapshot
// alone, which holds nothing later than its candle, and contains no clock time,
// locale or environment detail, so a run and candle always give the same bytes.
// Money is integer USD cents, prices are decimal strings, null is unavailable.
import { cents } from '../evaluation/account';
import { price } from '../v3/cases';
import { explain } from '../v3/inspector';
import { price as ledgerPrice, size as ledgerSize, type Frame as Account } from '../lifecycle/replay';
import { interval } from './cases';
import { pineSource, sources } from './identity';
import { closeOf, type JournalRow, type Snapshot } from './join';

const iso = (at: number) => new Date(at).toISOString();
const quoted = (value: number | null) => value === null ? null : price(value);
/** Engine candle indices are zero-based. The page and this report count from one. */
const number = (index: number | null) => index === null ? null : index + 1;

const general = [
  'Synthetic authored evidence. No market data, broker or strategy guard is involved.',
  'Fills are hypothetical and are not broker executions.',
  'Strategy observations come from a repository reconstruction. No Pine parity, profitability or live-readiness is claimed.',
  'Crossings between recorded valuations cannot be ruled out.',
  'One direction per trade, long or short, with one entry and one full exit.',
  'A null value is unavailable, never zero.',
  'Source digests are pinned values checked by the test suite. No git revision is recorded and the report is not signed.',
];

function atCandle({ observation, account }: Snapshot): string[] {
  const notes: string[] = [];
  const { firstRefusal, firstGap, position, equity } = account;
  if (account.direction === 'short') {
    notes.push('Conditional levels are checked against bid candles, while a short exits at the ask. '
      + 'A crossing by the ask alone is not observed.');
  }
  if (observation.exit?.kind === 'ambiguous') {
    notes.push('Exit order is unknown: one candle spans both conditional levels.');
  }
  if (position === 'open' && equity === null) {
    notes.push('The open position has no equity at this candle.');
  }
  if (firstRefusal) {
    notes.push(`Evidence was refused at ${iso(firstRefusal.at)}: ${firstRefusal.reason}. `
      + 'The confirmed ledger is unchanged, and loss headroom and breach history are unknown.');
  } else if (firstGap) {
    notes.push(`Account history is incomplete from ${iso(firstGap.at)}: ${firstGap.reason}.`);
  }
  return notes;
}

function strategy({ observation, journal }: Snapshot) {
  const { zone, liquidity, plan, exit, state } = observation;
  const [title, explanation] = explain(observation);
  return {
    state,
    title,
    explanation,
    zone: zone && {
      side: zone.side,
      formation: zone.formation,
      bottom: price(zone.bottom),
      top: price(zone.top),
      originCandle: number(zone.origin),
      confirmedCandle: number(zone.confirmed),
      firstTouchCandle: number(zone.tap),
      invalidation: zone.invalid,
    },
    liquidity: liquidity && {
      pivotCandle: number(liquidity.pivot),
      level: price(liquidity.level),
      anchor: price(liquidity.anchor),
      breakCandle: number(liquidity.broken),
      sweepCandle: number(liquidity.swept),
    },
    conditionalPlan: plan && {
      side: plan.side,
      observationCandle: number(plan.bar),
      price: price(plan.price),
      stop: price(plan.stop),
      target: price(plan.target),
    },
    levelContact: exit && { candle: number(exit.bar), result: exit.kind },
    observations: rows(journal, 'V3 observation').map(({ step, at, title, detail }) => ({
      candle: step, at: iso(at), title, detail,
    })),
  };
}

const rows = (journal: readonly JournalRow[], kind: JournalRow['kind']) => journal.filter(row => row.kind === kind);

function fills({ entry, exit }: Account) {
  const record = (role: 'entry' | 'exit', fill: NonNullable<Account['exit']>) => ({
    role,
    id: fill.id,
    at: iso(fill.at),
    price: quoted(fill.price),
    units: fill.units,
    commissionCents: fill.commission,
  });
  return [
    ...entry ? [{ ...record('entry', entry), signalId: entry.signalId }] : [],
    ...exit ? [record('exit', exit)] : [],
  ];
}

/** The quote behind each accepted fill and mark. A price the ledger cannot use is null. */
function quotes({ quoteEvidence }: Snapshot) {
  return quoteEvidence.map(({ role, eventId, quote, pricedAt }) => ({
    role,
    eventId,
    quoteId: quote.id,
    at: iso(quote.at),
    bid: quoted(ledgerPrice(quote.bid)),
    ask: quoted(ledgerPrice(quote.ask)),
    pricedAt,
  }));
}

/** The accepted decision's terms under the ledger's own rules: unusable is null, never zero. */
function plannedTrade({ plan }: Account) {
  return plan && {
    units: ledgerSize(plan.units),
    entry: quoted(ledgerPrice(plan.entry)),
    stop: quoted(ledgerPrice(plan.stop)),
    costsCents: cents(plan.costs, true),
  };
}

function headroom({ base, limit, floor, consumed, headroom, state, firstBreach }: Account['daily']) {
  return {
    baselineCents: base,
    limitCents: limit,
    floorCents: floor,
    consumedCents: consumed,
    headroomCents: headroom,
    state,
    firstBreach: firstBreach && {
      at: iso(firstBreach.at), equityCents: firstBreach.equity, headroomCents: firstBreach.headroom,
    },
  };
}

export function report(snapshot: Snapshot) {
  const { runId, candles, asOf, account, journal } = snapshot;
  const candle = candles[candles.length - 1];
  const note = (item: Account['firstGap']) => item && { at: iso(item.at), reason: item.reason };
  return {
    format: 'tradeops.synthetic-replay-report',
    formatVersion: 3,
    synthetic: true,
    identity: {
      producer: sources.producer,
      reconstruction: sources.reconstruction,
      pineSource,
      fixture: { id: runId, files: sources.fixture },
    },
    run: { id: runId, instrument: 'EUR/USD', timeframe: '5m' },
    selectedCandle: {
      number: candles.length,
      openedAt: iso(closeOf(candle) - interval),
      closedAt: iso(asOf),
      open: price(candle.open),
      high: price(candle.high),
      low: price(candle.low),
      close: price(candle.close),
    },
    units: { money: 'integer USD cents', price: 'USD per EUR', size: 'EUR' },
    strategy: strategy(snapshot),
    decisions: account.decisions.map(decision => ({
      id: decision.id,
      at: iso(decision.at),
      side: decision.side,
      outcome: decision.outcome,
      reason: decision.reason,
    })),
    direction: account.direction,
    plannedTrade: plannedTrade(account),
    refusedEvidence: rows(journal, 'Refused evidence').map(({ step, at, title, detail }) => ({
      candle: step, at: iso(at), title, reason: detail,
    })),
    hypotheticalFills: fills(account),
    quoteEvidence: quotes(snapshot),
    position: account.position,
    valuationQuote: account.quote && {
      markId: account.quote.markId,
      fillId: account.quote.entryId,
      at: iso(account.quote.at),
      ...account.direction === 'short'
        ? { ask: quoted(account.quote.ask ?? null) } : { bid: quoted(account.quote.bid ?? null) },
    },
    account: {
      balanceCents: account.balance,
      equityCents: account.equity,
      floatingPnlCents: account.floating,
      realizedPnlCents: account.realized,
    },
    costs: {
      plannedCents: account.plannedCosts,
      bookedCents: account.booked,
      outstandingCents: account.unbooked,
    },
    loss: {
      planned: { grossCents: account.plannedGross, totalCents: account.plannedLoss },
      realized: { grossCents: account.grossLoss, totalCents: account.totalLoss },
      exitPastStopCents: account.pastStop,
      beyondPlanCents: account.beyondPlan,
    },
    headroom: { daily: headroom(account.daily), overall: headroom(account.overall) },
    completeness: {
      breachHistory: account.firstGap ? 'unknown' : 'no gap recorded',
      firstGap: note(account.firstGap),
      firstRefusal: note(account.firstRefusal),
      valuationGaps: rows(journal, 'Quote evidence')
        .filter(row => row.title === 'No quote at candle close')
        .map(row => ({ candle: row.step, at: iso(row.at) })),
    },
    limitations: { general, atSelectedCandle: atCandle(snapshot) },
  };
}

export const serialize = (snapshot: Snapshot) => `${JSON.stringify(report(snapshot), null, 2)}\n`;

export const reportName = ({ runId, candles }: Snapshot) => `${runId}-candle-${candles.length}.json`;

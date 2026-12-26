// The same authored run with a higher commission on each fill. Only commission
// fields differ, and both sides pass through the same join and ledger at the
// same candle, so strategy evidence, quotes, fills, sizes and planned risk are
// shared. Money is integer USD cents and null is unavailable.
import { cents } from '../evaluation/account';
import { difference } from '../evaluation/comparison';
import { price } from '../v3/cases';
import type { Evidence, Run } from './cases';
import { comparisonSources, pineSource, sources } from './identity';
import { replayRun, type Snapshot } from './join';

/** Hypothetical extra commission on each entry fill and each exit fill. */
export const additionalCommission = 250;

// Only a usable commission is raised. Adding to an unusable one could repair it:
// -$2.50 would become a valid zero. A missing one stays missing.
const raised = (value: number | null) => cents(value, true) === null ? value : value! + additionalCommission;

function raise(event: Evidence): Evidence {
  if (event.kind === 'entry' || event.kind === 'exit') return { ...event, commission: raised(event.commission) };
  // While a position is open, the mark states the exit commission still to come.
  // The exit fill replaces that estimate, so it is never charged twice.
  if (event.kind === 'mark') return { ...event, exitCost: raised(event.exitCost) };
  return event;
}

export const adverseRun = (run: Run): Run => ({ ...run, events: run.events.map(raise) });

export const measures = [
  { key: 'startingBalanceCents', label: 'Starting balance', signed: false },
  { key: 'balanceCents', label: 'Balance', signed: false },
  { key: 'floatingPnlCents', label: 'Floating P&L', signed: true },
  { key: 'equityCents', label: 'Equity', signed: false },
  { key: 'plannedLossCents', label: 'Planned loss', signed: false },
  { key: 'grossLossCents', label: 'Gross loss', signed: false },
  { key: 'commissionsCents', label: 'Total commissions', signed: false },
  { key: 'outstandingCommissionCents', label: 'Exit commission still due', signed: false },
  { key: 'realizedLossCents', label: 'Realized loss', signed: false },
  { key: 'beyondPlanCents', label: 'Loss beyond plan', signed: false },
  { key: 'dailyHeadroomCents', label: 'Daily headroom', signed: true },
  { key: 'overallHeadroomCents', label: 'Overall headroom', signed: true },
] as const;

type Figures = Record<typeof measures[number]['key'], number | null>;

function figures({ account, journal }: Snapshot): Figures {
  return {
    // The balance of the accepted account opening, and nothing assumed without one.
    startingBalanceCents: journal.find(row => row.kind === 'Account')?.account.balance ?? null,
    balanceCents: account.balance,
    floatingPnlCents: account.floating,
    equityCents: account.equity,
    plannedLossCents: account.plannedLoss,
    grossLossCents: account.grossLoss,
    commissionsCents: account.booked,
    outstandingCommissionCents: account.unbooked,
    realizedLossCents: account.totalLoss,
    beyondPlanCents: account.beyondPlan,
    dailyHeadroomCents: account.daily.headroom,
    overallHeadroomCents: account.overall.headroom,
  };
}

/** Both sides of one candle. `run` is always the authored run, never an adverse one. */
export function compareCosts(run: Run, count: number) {
  const baseline = replayRun(run, count);
  const adverse = replayRun(adverseRun(run), count);
  const left = figures(baseline);
  const right = figures(adverse);
  return {
    baseline,
    adverse,
    figures: {
      baseline: left,
      adverse: right,
      /** Adverse minus baseline, unavailable if either side is. */
      difference: Object.fromEntries(measures.map(({ key }) => [key, difference(left[key], right[key])])) as Figures,
    },
  };
}

export type Comparison = ReturnType<typeof compareCosts>;

function fills({ baseline, adverse }: Comparison) {
  return (['entry', 'exit'] as const).flatMap(role => {
    const fill = baseline.account[role];
    return fill ? [{
      role,
      id: fill.id,
      at: new Date(fill.at).toISOString(),
      price: fill.price === null ? null : price(fill.price),
      units: fill.units,
      commissionCents: { baseline: fill.commission, adverse: adverse.account[role]!.commission },
    }] : [];
  });
}

// A raised commission can leave the ledger's range while the authored one does
// not, so either side can have a gap the other lacks.
function completeness({ account: { firstGap, firstRefusal } }: Snapshot) {
  const note = (item: typeof firstGap) => item && { at: new Date(item.at).toISOString(), reason: item.reason };
  return {
    breachHistory: firstGap ? 'unknown' : 'no gap recorded',
    firstGap: note(firstGap),
    firstRefusal: note(firstRefusal),
  };
}

/** A JSON record of the comparison at one candle. No clock, locale or environment is read. */
export function comparisonReport(comparison: Comparison) {
  const { baseline: { runId, candles, asOf, account } } = comparison;
  return {
    format: 'tradeops.synthetic-cost-comparison',
    formatVersion: 1,
    synthetic: true,
    identity: {
      producer: comparisonSources,
      reconstruction: sources.reconstruction,
      pineSource,
      fixture: { id: runId, files: sources.fixture },
    },
    run: { id: runId, instrument: 'EUR/USD', timeframe: '5m' },
    selectedCandle: { number: candles.length, closedAt: new Date(asOf).toISOString() },
    units: { money: 'integer USD cents', price: 'USD per EUR', size: 'EUR' },
    assumption: {
      additionalCommissionCents: { perEntryFill: additionalCommission, perExitFill: additionalCommission },
      openPosition: 'The adverse side also raises the exit commission still due by the per-exit amount.',
    },
    direction: account.direction,
    position: account.position,
    fills: fills(comparison),
    ...comparison.figures,
    completeness: { baseline: completeness(comparison.baseline), adverse: completeness(comparison.adverse) },
    limitations: [
      'Synthetic authored evidence. No market data, broker or strategy guard is involved.',
      'The additional commission is a hypothetical assumption, not a broker rate.',
      'Only commissions differ. Spread, slippage, financing and swap costs are not varied.',
      'A null value is unavailable, never zero.',
      'Source digests are pinned values checked by the test suite. No git revision is recorded and the report is not signed.',
    ],
  };
}

export const serializeComparison = (comparison: Comparison) =>
  `${JSON.stringify(comparisonReport(comparison), null, 2)}\n`;

export const comparisonName = ({ baseline: { runId, candles } }: Comparison) =>
  `${runId}-candle-${candles.length}-cost-comparison.json`;

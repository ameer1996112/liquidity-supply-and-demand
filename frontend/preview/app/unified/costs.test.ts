import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cents } from '../evaluation/account';
import { runs, type Evidence, type Run, type RunKey } from './cases';
import { compareCosts, comparisonName, comparisonReport, serializeComparison } from './costs';
import { comparisonSources, pineSource, sources } from './identity';
import { closeOf, replayRun } from './join';
import { report } from './report';

// Expected values are written by hand: integer USD cents and UTC instants.
const at = (run: Run, candle: number) => comparisonReport(compareCosts(run, candle));
const last = (run: Run) => at(run, run.candles.length);
const text = (run: Run, candle: number) => serializeComparison(compareCosts(run, candle));
const keys = Object.keys(runs) as RunKey[];
const everyCandle = keys.flatMap(key => runs[key].candles.map((_, index) => [key, index + 1] as const));

type Figures = ReturnType<typeof at>['baseline'];

const complete = { breachHistory: 'no gap recorded', firstGap: null, firstRefusal: null };
const gap = (at: string, reason: string) => ({ breachHistory: 'unknown', firstGap: { at, reason }, firstRefusal: null });

/** Run A with the commission of one record, or the mark's exit estimate, replaced. */
const stated = (kind: 'entry' | 'mark' | 'exit', value: number | null): Run => ({
  ...runs.a,
  events: runs.a.events.map((event): Evidence => event.kind !== kind ? event
    : event.kind === 'mark' ? { ...event, exitCost: value } : { ...event, commission: value } as Evidence),
});

const flat: Figures = {
  startingBalanceCents: 5_000_000, balanceCents: 5_000_000, equityCents: 5_000_000, floatingPnlCents: 0,
  plannedLossCents: 1_500, grossLossCents: null, commissionsCents: 0, outstandingCommissionCents: 0,
  realizedLossCents: null, beyondPlanCents: null, dailyHeadroomCents: 100_000, overallHeadroomCents: 200_000,
};
const closed: Figures = {
  ...flat, balanceCents: 4_998_000, equityCents: 4_998_000, grossLossCents: 1_500, commissionsCents: 500,
  realizedLossCents: 2_000, beyondPlanCents: 500, dailyHeadroomCents: 98_000, overallHeadroomCents: 198_000,
};
const closedAdverse: Figures = {
  ...closed, balanceCents: 4_997_500, equityCents: 4_997_500, commissionsCents: 1_000,
  realizedLossCents: 2_500, beyondPlanCents: 1_000, dailyHeadroomCents: 97_500, overallHeadroomCents: 197_500,
};

describe.each([
  ['a', 'long', {
    floatingPnlCents: -500, equityCents: 4_999_000, dailyHeadroomCents: 99_000, overallHeadroomCents: 199_000,
  }, {
    floatingPnlCents: -500, equityCents: 4_998_500, dailyHeadroomCents: 98_500, overallHeadroomCents: 198_500,
  }],
  ['i', 'short', {
    floatingPnlCents: 1_000, equityCents: 5_000_500, dailyHeadroomCents: 100_500, overallHeadroomCents: 200_500,
  }, {
    floatingPnlCents: 1_000, equityCents: 5_000_000, dailyHeadroomCents: 100_000, overallHeadroomCents: 200_000,
  }],
] as const)('Run %s, the %s trade', (key, direction, open, openAdverse) => {
  it('is identical on both sides before any fill', () => {
    const decided = at(runs[key], 13);
    expect(decided.direction).toBe(direction);
    expect(decided.fills).toEqual([]);
    expect(decided.baseline).toEqual(flat);
    expect(decided.adverse).toEqual(flat);
  });

  it('charges one extra entry commission and estimates one extra exit commission while open', () => {
    const held = at(runs[key], 14);
    const booked = { plannedLossCents: 1_500, outstandingCommissionCents: 250, commissionsCents: 250 };
    expect(held.baseline).toEqual({ ...flat, ...booked, balanceCents: 4_999_750, ...open });
    expect(held.adverse).toEqual({
      ...flat, balanceCents: 4_999_500, commissionsCents: 500, outstandingCommissionCents: 500, ...openAdverse,
    });
  });

  it('closes with the expected comparison', () => {
    const report = at(runs[key], 15);
    expect(report.baseline).toEqual(closed);
    expect(report.adverse).toEqual(closedAdverse);
    expect(report.difference).toEqual({
      startingBalanceCents: 0, balanceCents: -500, equityCents: -500, floatingPnlCents: 0, plannedLossCents: 0,
      grossLossCents: 0, commissionsCents: 500, outstandingCommissionCents: 0, realizedLossCents: 500,
      beyondPlanCents: 500, dailyHeadroomCents: -500, overallHeadroomCents: -500,
    });
    expect(report.fills.map(fill => [fill.role, fill.units, fill.commissionCents])).toEqual([
      ['entry', 10_000, { baseline: 250, adverse: 500 }],
      ['exit', 10_000, { baseline: 250, adverse: 500 }],
    ]);
  });
});

describe('rejected signals and refused claims', () => {
  it.each(['b', 'f', 'g', 'h'] as const)('run %s never fills and never costs more', key => {
    runs[key].candles.forEach((_, index) => {
      const report = at(runs[key], index + 1);
      expect(report.fills).toEqual([]);
      expect(report.adverse).toEqual(report.baseline);
      expect(report.adverse.commissionsCents).toBe(0);
      expect(report.adverse.balanceCents).toBe(5_000_000);
    });
  });

  it.each(['b', 'g', 'h'] as const)('run %s keeps headroom unavailable on both sides', key => {
    const { baseline, adverse, difference, completeness } = last(runs[key]);
    expect([baseline.dailyHeadroomCents, adverse.dailyHeadroomCents, difference.dailyHeadroomCents])
      .toEqual([null, null, null]);
    expect(completeness.baseline.firstRefusal).not.toBeNull();
    expect(completeness.adverse.firstRefusal).toEqual(completeness.baseline.firstRefusal);
  });

  it('adds nothing for the rejected signal that precedes the accepted one', () => {
    expect(at(runs.a, 10).adverse).toEqual({ ...flat, plannedLossCents: null });
  });
});

describe('missing or unusable evidence', () => {
  it('leaves an unknown exit order unavailable (run C)', () => {
    const { baseline, adverse, difference } = last(runs.c);
    for (const side of [baseline, adverse, difference]) {
      expect([side.equityCents, side.floatingPnlCents, side.realizedLossCents, side.dailyHeadroomCents])
        .toEqual([null, null, null, null]);
    }
    expect([baseline.commissionsCents, adverse.commissionsCents]).toEqual([250, 500]);
    expect([baseline.balanceCents, adverse.balanceCents]).toEqual([4_999_750, 4_999_500]);
  });

  it('adds no commission for a refused exit (run D)', () => {
    const { baseline, adverse, fills } = last(runs.d);
    expect(fills.map(fill => fill.role)).toEqual(['entry']);
    expect([baseline.commissionsCents, adverse.commissionsCents]).toEqual([250, 500]);
    expect([baseline.equityCents, adverse.equityCents]).toEqual([null, null]);
    expect([baseline.realizedLossCents, adverse.realizedLossCents]).toEqual([null, null]);
  });

  it('keeps a missing exit commission missing (run E)', () => {
    const { baseline, adverse, difference, fills } = last(runs.e);
    expect(fills[1].commissionCents).toEqual({ baseline: null, adverse: null });
    for (const side of [baseline, adverse, difference]) {
      expect([side.balanceCents, side.equityCents, side.commissionsCents, side.realizedLossCents,
        side.dailyHeadroomCents, side.overallHeadroomCents]).toEqual([null, null, null, null, null, null]);
    }
    expect([baseline.grossLossCents, adverse.grossLossCents]).toEqual([1_500, 1_500]);
  });

  // Raising an unusable value must not turn it into a usable one: -$2.50 is not $0.00.
  it.each([null, -250, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY])('never repairs a commission of %s', value => {
    for (const kind of ['entry', 'exit'] as const) {
      const report = last(stated(kind, value));
      expect([report.adverse.commissionsCents, report.adverse.balanceCents, report.adverse.equityCents])
        .toEqual([null, null, null]);
      expect([report.baseline.commissionsCents, report.baseline.equityCents]).toEqual([null, null]);
    }
    const held = at(stated('mark', value), 14);
    expect([held.baseline.equityCents, held.adverse.equityCents]).toEqual([null, null]);
    expect([held.baseline.outstandingCommissionCents, held.adverse.outstandingCommissionCents]).toEqual([null, null]);
    expect([held.baseline.dailyHeadroomCents, held.adverse.dailyHeadroomCents]).toEqual([null, null]);
  });

  it('adds $2.50 to a stated zero commission', () => {
    const report = last(stated('entry', 0));
    expect([report.baseline.commissionsCents, report.adverse.commissionsCents]).toEqual([250, 750]);
  });
});

// The ledger takes whole cents up to an eighth of the safe integer range. A
// commission that is usable as authored can leave that range once raised.
describe('commissions at the edge of the ledger range', () => {
  const largest = 1_125_899_906_842_623;
  const fills = [
    ['entry', 0, '2025-01-15T09:05:01.000Z', 'Entry fill evidence incomplete'],
    ['exit', 1, '2025-01-15T09:12:00.000Z', 'Exit fill evidence incomplete'],
  ] as const;

  it('starts from the range the ledger enforces', () => {
    expect([cents(largest, true), cents(largest + 1, true)]).toEqual([largest, null]);
  });

  it.each(fills)('keeps both sides complete when the raised %s commission just fits', (kind, index) => {
    const report = last(stated(kind, largest - 250));
    expect(report.fills[index].commissionCents).toEqual({ baseline: largest - 250, adverse: largest });
    // The stated fill at the limit plus the other fill's raised $5.00.
    expect([report.baseline.commissionsCents, report.adverse.commissionsCents]).toEqual([largest, largest + 500]);
    expect(report.completeness).toEqual({ baseline: complete, adverse: complete });
  });

  it.each(fills.flatMap(fill => [largest - 249, largest].map(value => [...fill, value] as const)))(
    'makes only the adverse side incomplete for an %s commission that leaves the range (%#)',
    (kind, index, at, reason, value) => {
      const report = last(stated(kind, value));
      expect(report.fills[index].commissionCents).toEqual({ baseline: value, adverse: null });
      expect(report.baseline.commissionsCents).toBe(value + 250);
      for (const side of [report.adverse, report.difference]) {
        expect([side.balanceCents, side.equityCents, side.commissionsCents, side.realizedLossCents,
          side.dailyHeadroomCents, side.overallHeadroomCents]).toEqual([null, null, null, null, null, null]);
      }
      expect(report.completeness).toEqual({ baseline: complete, adverse: gap(at, reason) });
    },
  );

  it.each([largest - 249, largest])('records the adverse gap left by an exit estimate of %i', value => {
    const run = stated('mark', value);
    const held = at(run, 14);
    expect([held.baseline.outstandingCommissionCents, held.baseline.equityCents]).toEqual([value, 4_999_250 - value]);
    expect([held.adverse.outstandingCommissionCents, held.adverse.equityCents, held.difference.equityCents])
      .toEqual([null, null, null]);
    const missed = gap('2025-01-15T09:10:00.000Z', 'Exit cost evidence incomplete');
    expect(held.completeness).toEqual({ baseline: complete, adverse: missed });
    // The exit replaces the estimate, so every figure returns. The adverse history stays incomplete.
    const report = at(run, 15);
    expect(report.adverse).toEqual(closedAdverse);
    expect(report.completeness).toEqual({ baseline: complete, adverse: missed });
  });

  it.each(['entry', 'exit'] as const)('leaves both sides incomplete for an %s commission already out of range', kind => {
    const report = last(stated(kind, largest + 1));
    expect([report.baseline.commissionsCents, report.adverse.commissionsCents]).toEqual([null, null]);
    expect(report.completeness.baseline.breachHistory).toBe('unknown');
    expect(report.completeness.adverse).toEqual(report.completeness.baseline);
  });
});

describe('completeness of authored runs', () => {
  it('records each side of a complete and an incomplete run', () => {
    expect(last(runs.a).completeness).toEqual({ baseline: complete, adverse: complete });
    const missing = gap('2025-01-15T09:12:00.000Z', 'Exit fill evidence incomplete');
    expect(last(runs.e).completeness).toEqual({ baseline: missing, adverse: missing });
  });
});

describe('invariants at every candle of every run', () => {
  it.each(everyCandle)('run %s candle %i changes commissions only', (key, candle) => {
    const { baseline, adverse } = compareCosts(runs[key], candle);
    const [left, right] = [baseline.account, adverse.account];
    for (const field of ['direction', 'plannedLoss', 'plannedCosts', 'floating', 'grossLoss', 'position', 'refusal', 'issue'] as const) {
      expect(right[field], field).toEqual(left[field]);
    }
    expect(right.plan).toEqual(left.plan);
    expect(adverse.quoteEvidence).toEqual(baseline.quoteEvidence);
    expect(adverse.candles).toEqual(baseline.candles);
    expect([right.entry?.price, right.entry?.units, right.exit?.price, right.exit?.units])
      .toEqual([left.entry?.price, left.entry?.units, left.exit?.price, left.exit?.units]);

    const report = at(runs[key], candle);
    expect(report.completeness.adverse).toEqual(report.completeness.baseline);
    for (const name of Object.keys(report.baseline) as (keyof Figures)[]) {
      expect(report.adverse[name] === null, name).toBe(report.baseline[name] === null);
    }
    // One $2.50 per accepted fill, plus one for an exit still to be charged.
    const extra = report.difference.equityCents;
    if (extra !== null) expect(extra).toBe(left.position === 'none' ? 0 : -500);
  });

  it.each(keys)('run %s has the existing report figures as its baseline', key => {
    runs[key].candles.forEach((_, index) => {
      const original = report(replayRun(runs[key], index + 1));
      expect(at(runs[key], index + 1).baseline).toMatchObject({
        balanceCents: original.account.balanceCents,
        equityCents: original.account.equityCents,
        floatingPnlCents: original.account.floatingPnlCents,
        plannedLossCents: original.loss.planned.totalCents,
        grossLossCents: original.loss.realized.grossCents,
        commissionsCents: original.costs.bookedCents,
        outstandingCommissionCents: original.costs.outstandingCents,
        realizedLossCents: original.loss.realized.totalCents,
        beyondPlanCents: original.loss.beyondPlanCents,
        dailyHeadroomCents: original.headroom.daily.headroomCents,
        overallHeadroomCents: original.headroom.overall.headroomCents,
      });
    });
  });
});

describe('determinism and lookahead', () => {
  it('leaves the authored run unchanged and never accumulates the extra commission', () => {
    const before = JSON.stringify(runs);
    const first = text(runs.a, 15);
    for (let repeat = 0; repeat < 3; repeat += 1) expect(text(runs.a, 15)).toBe(first);
    expect(JSON.stringify(runs)).toBe(before);
  });

  it.each(keys)('run %s gives the same bytes after rewinding', key => {
    const forward = runs[key].candles.map((_, index) => text(runs[key], index + 1));
    const back = runs[key].candles.map((_, index) => text(runs[key], runs[key].candles.length - index)).reverse();
    expect(back).toEqual(forward);
  });

  it.each(everyCandle)('run %s candle %i uses nothing later than its close', (key, candle) => {
    const run = runs[key];
    const close = closeOf(run.candles[candle - 1]);
    const known: Run = {
      ...run,
      candles: run.candles.slice(0, candle),
      quotes: run.quotes.filter(quote => quote.at <= close),
      events: run.events.filter(event => event.at <= close),
    };
    expect(text(known, candle)).toBe(text(run, candle));
  });
});

describe('comparison evidence', () => {
  it('names the run, candle and assumption', () => {
    expect(at(runs.a, 15)).toMatchObject({
      format: 'tradeops.synthetic-cost-comparison', formatVersion: 1, synthetic: true,
      run: { id: 'synthetic-eurusd-replay.v1.a', instrument: 'EUR/USD', timeframe: '5m' },
      selectedCandle: { number: 15, closedAt: '2025-01-15T09:15:00.000Z' },
      assumption: { additionalCommissionCents: { perEntryFill: 250, perExitFill: 250 } },
    });
    expect(comparisonName(compareCosts(runs.a, 15))).toBe('synthetic-eurusd-replay.v1.a-candle-15-cost-comparison.json');
    expect(text(runs.a, 15).endsWith('}\n')).toBe(true);
  });

  const root = path.resolve(__dirname, '../../../..');
  const pinned: Record<string, string> = { ...comparisonSources, ...sources.reconstruction, ...sources.fixture };

  it.each(Object.keys(comparisonSources))('pins the current digest of %s', file => {
    expect(createHash('sha256').update(readFileSync(path.join(root, file))).digest('hex')).toBe(pinned[file]);
  });

  it('accounts for every local module the comparison imports', () => {
    const presentation = [
      'frontend/preview/app/v3/chart.tsx',
      'frontend/preview/app/evaluation/format.ts',
      'frontend/preview/app/evaluation/summary.tsx',
      'frontend/preview/app/lifecycle/cases.ts',
    ];
    const seen = new Set<string>();
    const visit = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const code = readFileSync(path.join(root, file), 'utf8');
      for (const [, target] of code.matchAll(/(?:from|import)\s*\(?\s*'(\.[^']+)'/g)) {
        if (target.endsWith('.css')) continue;
        const base = path.posix.join(path.posix.dirname(file), target);
        const found = ['.ts', '.tsx'].map(extension => base + extension).find(name => existsSync(path.join(root, name)));
        expect(found, `${file} imports ${target}`).toBeDefined();
        visit(found!);
      }
    };
    visit('frontend/preview/app/unified/costs.ts');
    seen.delete('frontend/preview/app/unified/identity.ts');
    expect([...seen].sort()).toEqual([...Object.keys(pinned), ...presentation].sort());
  });

  it.each(keys)('run %s names the same source at every candle', key => {
    runs[key].candles.forEach((_, index) => {
      expect(at(runs[key], index + 1).identity).toEqual({
        producer: comparisonSources,
        reconstruction: sources.reconstruction,
        pineSource,
        fixture: { id: runs[key].id, files: sources.fixture },
      });
    });
  });
});

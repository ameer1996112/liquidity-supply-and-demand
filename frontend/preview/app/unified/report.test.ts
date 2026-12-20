import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runs, type Run, type RunKey } from './cases';
import { pineSource, sources } from './identity';
import { replayRun } from './join';
import { report, reportName, serialize } from './report';

// Expected values are written by hand: cents, decimal prices and UTC instants.
const at = (run: Run, candle: number) => report(replayRun(run, candle));
const text = (run: Run, candle: number) => serialize(replayRun(run, candle));
const keys = Object.keys(runs) as RunKey[];

describe('Run A, complete hypothetical trade', () => {
  const [decided, held, closed] = [13, 14, 15].map(candle => at(runs.a, candle));

  it('identifies the run and the selected candle', () => {
    expect(closed).toMatchObject({
      format: 'tradeops.synthetic-replay-report', formatVersion: 3, synthetic: true,
      run: { id: 'synthetic-eurusd-replay.v1.a', instrument: 'EUR/USD', timeframe: '5m' },
      selectedCandle: {
        number: 15, openedAt: '2025-01-15T09:10:00.000Z', closedAt: '2025-01-15T09:15:00.000Z',
        open: '1.08528', high: '1.08534', low: '1.08415', close: '1.08436',
      },
    });
    expect(reportName(replayRun(runs.a, 15))).toBe('synthetic-eurusd-replay.v1.a-candle-15.json');
  });

  it('records the decision and no fill at candle 13', () => {
    expect(decided.strategy).toMatchObject({
      state: 'observed', title: 'Long observation',
      zone: { side: 'demand', bottom: '1.08460', top: '1.08510', originCandle: 2, confirmedCandle: 3, firstTouchCandle: 13 },
      liquidity: { pivotCandle: 7, breakCandle: 10, sweepCandle: 12 },
      conditionalPlan: { observationCandle: 13, price: '1.08578', stop: '1.08478', target: '1.08778' },
      levelContact: null,
    });
    expect(decided.decisions.map(({ side, outcome, reason }) => [side, outcome, reason])).toEqual([
      ['sell', 'rejected', 'No confirmed supply zone supports a sell.'],
      ['buy', 'accepted', 'Accepted by the fixture after the V3 long observation. No strategy guard was evaluated.'],
    ]);
    expect(decided.hypotheticalFills).toEqual([]);
    expect(decided.account).toEqual({ balanceCents: 5_000_000, equityCents: 5_000_000, floatingPnlCents: 0, realizedPnlCents: 0 });
    expect(decided.loss.planned).toEqual({ grossCents: 1_000, totalCents: 1_500 });
    expect(decided.costs.plannedCents).toBe(500);
  });

  it('records floating equity at candle 14', () => {
    expect(held.position).toBe('open');
    expect(held.account).toEqual({ balanceCents: 4_999_750, equityCents: 4_999_000, floatingPnlCents: -500, realizedPnlCents: -250 });
    expect(held.costs).toEqual({ plannedCents: 500, bookedCents: 250, outstandingCents: 250 });
    expect(held.valuationQuote).toMatchObject({ bid: '1.08528', at: '2025-01-15T09:10:00.000Z' });
    expect([held.headroom.daily.headroomCents, held.headroom.overall.headroomCents]).toEqual([99_000, 199_000]);
  });

  it('records the $20 realized loss against $15 planned at candle 15', () => {
    expect(closed.hypotheticalFills).toEqual([
      {
        role: 'entry', id: 'synthetic-replay-entry', at: '2025-01-15T09:05:01.000Z', price: '1.08578',
        units: 10_000, commissionCents: 250, signalId: 'synthetic-replay-accepted-buy',
      },
      {
        role: 'exit', id: 'synthetic-replay-exit', at: '2025-01-15T09:12:00.000Z', price: '1.08428',
        units: 10_000, commissionCents: 250,
      },
    ]);
    expect(closed.position).toBe('closed');
    expect(closed.account).toEqual({ balanceCents: 4_998_000, equityCents: 4_998_000, floatingPnlCents: 0, realizedPnlCents: -2_000 });
    expect(closed.loss).toEqual({
      planned: { grossCents: 1_000, totalCents: 1_500 }, realized: { grossCents: 1_500, totalCents: 2_000 },
      exitPastStopCents: 500, beyondPlanCents: 500,
    });
    expect(closed.costs).toEqual({ plannedCents: 500, bookedCents: 500, outstandingCents: 0 });
    expect(closed.headroom.daily).toEqual({
      baselineCents: 5_000_000, limitCents: 100_000, floorCents: 4_900_000, consumedCents: 2_000,
      headroomCents: 98_000, state: 'above', firstBreach: null,
    });
    expect(closed.headroom.overall.headroomCents).toBe(198_000);
    expect(closed.completeness).toEqual({
      breachHistory: 'no gap recorded', firstGap: null, firstRefusal: null, valuationGaps: [],
    });
    expect(closed.limitations.atSelectedCandle).toEqual([]);
    expect(closed.limitations.general).toContain('Fills are hypothetical and are not broker executions.');
  });
});

describe('direction and quote evidence', () => {
  const [decided, held, closed] = [13, 14, 15].map(candle => at(runs.i, candle));

  it('reports the short decision, plan and no evidence before a fill', () => {
    expect(decided).toMatchObject({
      direction: 'short', position: 'none', hypotheticalFills: [], quoteEvidence: [], valuationQuote: null,
      plannedTrade: { units: 10_000, entry: '1.08454', stop: '1.08554', costsCents: 500 },
      loss: { planned: { grossCents: 1_000, totalCents: 1_500 } },
    });
    expect(at(runs.i, 12)).toMatchObject({ direction: null, plannedTrade: null });
  });

  it('values the short at the ask and carries both sides of its quote', () => {
    expect(held.valuationQuote).toEqual({
      markId: 'synthetic-replay-short-mark', fillId: 'synthetic-replay-short-entry',
      at: '2025-01-15T09:10:00.000Z', ask: '1.08354',
    });
    expect(held.quoteEvidence[1]).toEqual({
      role: 'mark', eventId: 'synthetic-replay-short-mark', quoteId: 'synthetic-replay-quote-short-mark',
      at: '2025-01-15T09:10:00.000Z', bid: '1.08346', ask: '1.08354', pricedAt: 'ask',
    });
    expect(held.account).toEqual({
      balanceCents: 4_999_750, equityCents: 5_000_500, floatingPnlCents: 1_000, realizedPnlCents: -250,
    });
    expect(text(runs.i, 14)).not.toMatch(/1\.08604|replay-short-exit/);
  });

  it('reports the closed short and states what the levels cannot see', () => {
    expect(closed.hypotheticalFills.map(fill => [fill.role, fill.price])).toEqual([['entry', '1.08454'], ['exit', '1.08604']]);
    expect(closed.loss).toEqual({
      planned: { grossCents: 1_000, totalCents: 1_500 }, realized: { grossCents: 1_500, totalCents: 2_000 },
      exitPastStopCents: 500, beyondPlanCents: 500,
    });
    expect([closed.headroom.daily.headroomCents, closed.headroom.overall.headroomCents]).toEqual([98_000, 198_000]);
    expect(closed.limitations.atSelectedCandle).toEqual([expect.stringContaining('short exits at the ask')]);
  });

  it('keeps the long report on the bid, with its supporting quotes', () => {
    const long = at(runs.a, 14);
    expect(long.direction).toBe('long');
    expect(long.valuationQuote).toEqual({
      markId: 'synthetic-replay-mark', fillId: 'synthetic-replay-entry', at: '2025-01-15T09:10:00.000Z', bid: '1.08528',
    });
    expect(long.quoteEvidence.map(item => [item.role, item.pricedAt])).toEqual([['entry', 'ask'], ['mark', 'bid']]);
  });

  it.each(['b', 'f', 'g', 'h'] as const)('run %s has no direction or quote evidence', key => {
    runs[key].candles.forEach((_, index) => {
      expect(at(runs[key], index + 1)).toMatchObject({ direction: null, quoteEvidence: [] });
    });
  });
});

describe('rejected Run H', () => {
  const result = at(runs.h, 13);

  it('records both refusals with their reasons and no fill or position', () => {
    expect(result.strategy).toMatchObject({ state: 'geometry', title: 'Geometry exception', conditionalPlan: null });
    expect(result.decisions).toEqual([]);
    expect(result.refusedEvidence).toEqual([
      {
        candle: 12, at: '2025-01-15T09:00:00.000Z', title: 'Signal decision refused',
        reason: 'V3 recorded a diagnostic close only and strict entry did not qualify.',
      },
      { candle: 13, at: '2025-01-15T09:00:01.000Z', title: 'Entry fill refused', reason: 'Fill has no earlier signal decision.' },
    ]);
    expect(result.hypotheticalFills).toEqual([]);
    expect(result).toMatchObject({ position: 'none', account: { balanceCents: 5_000_000 } });
    expect([result.headroom.daily.headroomCents, result.completeness.breachHistory]).toEqual([null, 'unknown']);
    expect(result.limitations.atSelectedCandle).toHaveLength(1);
    expect(result.limitations.atSelectedCandle[0]).toContain('strict entry did not qualify');
  });
});

describe('Run E, missing exit commission', () => {
  const result = at(runs.e, 15);

  it('reports unavailable figures as null, never zero', () => {
    expect(result.hypotheticalFills[1]).toMatchObject({ role: 'exit', price: '1.08428', commissionCents: null });
    expect(result.account).toEqual({ balanceCents: null, equityCents: null, floatingPnlCents: 0, realizedPnlCents: null });
    expect(result.loss).toMatchObject({ realized: { grossCents: 1_500, totalCents: null }, beyondPlanCents: null });
    expect(result.costs.bookedCents).toBeNull();
    expect([result.headroom.daily.headroomCents, result.headroom.overall.headroomCents]).toEqual([null, null]);
    expect(result.limitations.atSelectedCandle).toEqual([
      'Account history is incomplete from 2025-01-15T09:12:00.000Z: Exit fill evidence incomplete.',
    ]);
  });
});

describe('Run C, ambiguous execution', () => {
  const result = at(runs.c, 14);

  it('reports the unknown exit order without inventing a fill or a quote', () => {
    expect(result.strategy.levelContact).toEqual({ candle: 14, result: 'ambiguous' });
    expect(result.hypotheticalFills.map(fill => fill.role)).toEqual(['entry']);
    expect(result).toMatchObject({ position: 'open', valuationQuote: null, account: { equityCents: null, floatingPnlCents: null } });
    expect(result.loss.realized).toEqual({ grossCents: null, totalCents: null });
    expect(result.completeness.valuationGaps).toEqual([{ candle: 14, at: '2025-01-15T09:10:00.000Z' }]);
    expect(result.limitations.atSelectedCandle).toContain('Exit order is unknown: one candle spans both conditional levels.');
    expect(result.limitations.atSelectedCandle).toContain('The open position has no equity at this candle.');
    expect(serialize(replayRun(runs.c, 14))).not.toContain('no-quote-');
  });
});

describe('only evidence known at the selected candle', () => {
  it.each(keys)('run %s gives the same bytes when nothing later exists', key => {
    const run = runs[key];
    run.candles.forEach((candle, index) => {
      const close = candle.openAt + 300_000;
      const truncated: Run = {
        ...run,
        candles: run.candles.slice(0, index + 1),
        quotes: run.quotes.filter(quote => quote.at <= close),
        events: run.events.filter(event => event.at <= close),
      };
      expect(text(run, index + 1)).toBe(text(truncated, truncated.candles.length));
    });
  });

  it('omits every later price, fill and decision at candle 1', () => {
    const first = text(runs.a, 1);
    expect(first).not.toMatch(/1\.08428|1\.08478|1\.08578|accepted|rejected|replay-entry|replay-exit|4998000|4999000/);
    expect(at(runs.a, 1)).toMatchObject({ strategy: { zone: null, observations: [] }, decisions: [], hypotheticalFills: [] });
  });

  it('does not depend on a later candle that the replay refuses', () => {
    const broken: Run = {
      ...runs.a, candles: runs.a.candles.map((candle, index) => index === 13 ? { ...candle, high: 1 } : candle),
    };
    expect(replayRun(broken, 14).blocked).not.toBeNull();
    expect(text(broken, 14)).toBe(text(runs.a, 13));
  });
});

describe('determinism', () => {
  it.each(keys)('run %s repeats byte for byte at every candle, forward and back', key => {
    const run = runs[key];
    const forward = run.candles.map((_, index) => text(run, index + 1));
    const back = run.candles.map((_, index) => text(run, run.candles.length - index)).reverse();
    expect(back).toEqual(forward);
  });

  it('carries no generation time', () => {
    const times = text(runs.a, 15).match(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g)!;
    expect(times.length).toBeGreaterThan(0);
    expect(times.every(time => time.startsWith('2025-01-15T'))).toBe(true);
  });
});

describe('planned trade before any fill', () => {
  const terms = { units: 10_000, entry: '1.08578', stop: '1.08478', costsCents: 500 };

  it('gives size, entry, stop and costs at the decision candle, with no fill', () => {
    expect(at(runs.a, 13).plannedTrade).toEqual(terms);
    expect(at(runs.a, 13).hypotheticalFills).toEqual([]);
    expect(at(runs.a, 15).plannedTrade).toEqual(terms);
  });

  it('gives nothing before the decision is on record', () => {
    for (let candle = 1; candle <= 12; candle += 1) expect(at(runs.a, candle).plannedTrade).toBeNull();
    expect(text(runs.a, 12)).not.toMatch(/1\.08578|1\.08478|"units": 10000/);
  });

  it.each(['b', 'f', 'g', 'h'] as const)('run %s has no planned trade without an accepted decision', key => {
    runs[key].candles.forEach((_, index) => expect(at(runs[key], index + 1).plannedTrade).toBeNull());
  });

  /** Run A with the accepted decision's terms altered, read before any fill. */
  const altered = (plan: object) => at({
    ...runs.a,
    events: runs.a.events.map(event => event.kind === 'decision' && event.outcome === 'accepted'
      ? { ...event, plan: { ...event.plan, ...plan } } : event),
  }, 13);

  it.each([
    ['missing size', { units: null }, { units: null }, null],
    ['size the ledger cannot use', { units: 1_500 }, { units: null }, null],
    ['missing entry', { entry: null }, { entry: null }, null],
    ['missing stop', { stop: null }, { stop: null }, null],
    ['missing costs', { costs: null }, { costsCents: null }, 1_000],
    ['negative costs', { costs: -1 }, { costsCents: null }, 1_000],
    ['stated zero costs', { costs: 0 }, { costsCents: 0 }, 1_000],
  ])('%s', (_, plan, expected, gross) => {
    const result = altered(plan);
    expect(result.plannedTrade).toEqual({ ...terms, ...expected });
    expect(result.loss.planned.grossCents).toBe(gross);
    expect(result.hypotheticalFills).toEqual([]);
  });
});

describe('source identity', () => {
  const root = path.resolve(__dirname, '../../../..');
  const pinned: Record<string, string> = { ...sources.producer, ...sources.reconstruction, ...sources.fixture };
  /** Imported by the hashed files, but nothing in them reaches the report. */
  const presentation = [
    'frontend/preview/app/v3/chart.tsx',
    'frontend/preview/app/evaluation/format.ts',
    'frontend/preview/app/evaluation/summary.tsx',
    'frontend/preview/app/lifecycle/cases.ts',
  ];

  it.each(Object.keys(pinned))('pins the current digest of %s', file => {
    expect(createHash('sha256').update(readFileSync(path.join(root, file))).digest('hex')).toBe(pinned[file]);
  });

  it('accounts for every local module the report code imports', () => {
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
    visit('frontend/preview/app/unified/report.ts');
    seen.delete('frontend/preview/app/unified/identity.ts');
    expect([...seen].sort()).toEqual([...Object.keys(pinned), ...presentation].sort());
  });

  it('pins the committed Pine blob and leaves the owner source unavailable', () => {
    const blob = execFileSync('git', ['rev-parse', `HEAD:${pineSource.path}`], { cwd: root, encoding: 'utf8' });
    expect(blob.trim()).toBe(pineSource.gitBlob);
    expect(pineSource.ownerSource).toBeNull();
  });

  it.each(keys)('run %s names the same source at every candle', key => {
    runs[key].candles.forEach((_, index) => {
      expect(at(runs[key], index + 1).identity).toEqual({
        producer: sources.producer,
        reconstruction: sources.reconstruction,
        pineSource,
        fixture: { id: runs[key].id, files: sources.fixture },
      });
    });
  });
});

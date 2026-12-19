import { describe, expect, it } from 'vitest';
import { evaluate, type Mark } from './account';

// Independently specified cents and UTC times. No values come from the evaluator.
const start: Mark = {
  at: Date.UTC(2025, 0, 15), reset: true, balance: 5_000_000, floating: 0, booked: 0, unbooked: 0,
};
const edge: Mark = {
  at: Date.UTC(2025, 0, 15, 6), reset: false, balance: 4_940_000, floating: -30_000, booked: 0, unbooked: 10_000,
};

describe('synthetic USD evaluation', () => {
  it('values the opening and the daily boundary, including open loss and unbooked costs once', () => {
    const [opening, mark] = evaluate([start, edge]);
    expect(opening).toMatchObject({ balance: 5_000_000, equity: 5_000_000, realized: 0, floating: 0 });
    expect(opening.daily.headroom).toBe(100_000);
    expect(opening.overall.headroom).toBe(200_000);
    expect(mark).toMatchObject({
      realized: -60_000, floating: -30_000, equity: 4_900_000, status: 'at-limit',
      daily: { base: 5_000_000, floor: 4_900_000, consumed: 100_000, headroom: 0, firstBreach: null },
      overall: { base: 5_000_000, floor: 4_800_000, consumed: 100_000, headroom: 100_000, firstBreach: null },
    });
  });
});

describe('signed limits and costs', () => {
  it.each([
    [-29_999, 1, 'above'],
    [-30_000, 0, 'at-limit'],
    [-30_001, -1, 'breach'],
  ] as const)('checks daily floating exposure of %i down to one cent', (floating, room, state) => {
    const result = evaluate([start, { ...edge, floating }])[1];
    expect(result.daily).toMatchObject({ headroom: room, state });
    expect(result.status).toBe(state);
    expect(result.overall.firstBreach).toBeNull();
  });

  it.each([
    [-79_999, 1, 'above'],
    [-80_000, 0, 'at-limit'],
    [-80_001, -1, 'breach'],
  ] as const)('checks the separate overall floor with floating exposure of %i', (floating, room, state) => {
    const result = evaluate([start, { ...edge, balance: 4_890_000, floating }])[1];
    expect(result.overall).toMatchObject({ headroom: room, state });
    expect(result.status).toBe('breach'); // Already below the daily floor.
  });

  it('does not debit a booked charge again or carry a previous estimate forward', () => {
    const booked = { ...edge, at: Date.UTC(2025, 0, 15, 12), balance: 4_930_000, booked: 10_000, unbooked: 0 };
    const [, before, after] = evaluate([start, edge, booked]);
    expect(before.equity).toBe(4_900_000);
    expect(after).toMatchObject({ realized: -70_000, equity: 4_900_000, daily: { headroom: 0 } });
  });

  it('distinguishes a positive closed result from a breach driven by exposure and costs', () => {
    const current = { ...edge, balance: 5_030_000, floating: -125_000, booked: 2500, unbooked: 7500 };
    expect(evaluate([start, current])[1]).toMatchObject({
      realized: 30_000, equity: 4_897_500, status: 'breach',
      daily: { consumed: 102_500, headroom: -2500 }, overall: { headroom: 97_500 },
    });
  });
});

const dipped = { ...edge, at: Date.UTC(2025, 0, 15, 12), floating: -30_001 };
const low = { ...edge, at: Date.UTC(2025, 0, 15, 18), balance: 4_890_000, floating: -80_001 };
const reset = { ...edge, at: Date.UTC(2025, 0, 16), balance: 4_950_000, reset: true };
const later = { ...edge, at: Date.UTC(2025, 0, 16, 6), balance: 4_920_000, floating: -35_000, unbooked: 5000 };

describe('observed breach history', () => {
  it('retains both earliest breaches across recovery and a new UTC day', () => {
    const frames = evaluate([start, edge, dipped, low, reset, later]);
    expect(frames[1].daily.firstBreach).toBeNull();
    expect(frames[2].overall.firstBreach).toBeNull();
    expect(frames[3].daily.headroom).toBe(-100_001);
    expect(frames[4]).toMatchObject({
      equity: 4_910_000, status: 'breach',
      daily: { base: 4_910_000, consumed: 0, headroom: 100_000 },
      overall: { base: 5_000_000, headroom: 110_000 },
    });
    expect(frames[5]).toMatchObject({
      equity: 4_880_000, status: 'breach',
      daily: {
        base: 4_910_000, floor: 4_810_000, consumed: 30_000, headroom: 70_000, state: 'above',
        firstBreach: { at: Date.UTC(2025, 0, 15, 12), headroom: -1, equity: 4_899_999 },
      },
      overall: {
        base: 5_000_000, floor: 4_800_000, consumed: 120_000, headroom: 80_000, state: 'above',
        firstBreach: { at: Date.UTC(2025, 0, 15, 18), headroom: -1, equity: 4_799_999 },
      },
    });
  });

  it('retains a daily breach after recovery before midnight', () => {
    const recovery = { ...start, at: low.at, reset: false };
    const account = evaluate([start, edge, dipped, recovery])[3];
    expect(account.daily).toMatchObject({ state: 'above', headroom: 100_000, firstBreach: { at: dipped.at } });
    expect(account.overall.firstBreach).toBeNull();
    expect(account.status).toBe('breach');
  });

  it('starts the day from marked equity including floating gains and unbooked cost', () => {
    const roll = { ...reset, balance: 4_980_000, floating: 40_000 };
    const before = { ...edge, at: low.at };
    const frames = evaluate([start, edge, { ...edge, at: dipped.at }, before, roll,
      { ...roll, at: later.at, reset: false, floating: -60_000 }]);
    expect(frames[4].overall).toMatchObject({ consumed: 0, headroom: 210_000 });
    expect(frames[5]).toMatchObject({
      status: 'at-limit', daily: { base: 5_010_000, headroom: 0 }, overall: { headroom: 110_000 },
    });
  });
});

describe('partial evidence', () => {
  it.each([
    ['missing opening', []],
    ['unconfirmed opening', [{ ...start, reset: false }]],
    ['wrong opening balance', [{ ...start, balance: 3_000_000 }]],
    ['missing mark', [start, null]],
    ['gap in timestamps', [start, dipped]],
    ['duplicate timestamp', [start, edge, edge]],
    ['out of order', [start, dipped, edge]],
    ['non-finite timestamp', [start, { ...edge, at: NaN }]],
  ] as const)('does not clear the account with %s', (_, marks) => {
    const end = evaluate(marks).at(-1)!;
    expect(end.status).toBe('incomplete');
    expect(end.firstGap).toBeTruthy();
    expect(end.daily.firstBreach).toBeNull();
    expect(end.overall.firstBreach).toBeNull();
  });

  it.each([
    { balance: null }, { floating: null }, { booked: null }, { unbooked: null },
    { balance: Infinity }, { floating: NaN }, { floating: 0.5 }, { unbooked: -1 },
    { booked: -1 }, { unbooked: Number.MAX_SAFE_INTEGER + 1 },
  ])('withholds equity for invalid values %o', change => {
    const result = evaluate([start, { ...edge, ...change }])[1];
    expect(result).toMatchObject({
      equity: null, status: 'incomplete', daily: { consumed: null, headroom: null }, overall: { headroom: null },
    });
    expect(result.issue).toBeTruthy();
  });

  it('withholds only unsupported facts and never turns missing exposure into zero', () => {
    const mark = evaluate([start, { ...edge, floating: null }])[1];
    expect(mark).toMatchObject({ balance: 4_940_000, realized: -60_000, floating: null, equity: null, booked: 0 });
    const zero = evaluate([start, { ...edge, floating: 0, unbooked: 0 }])[1];
    expect(zero).toMatchObject({ status: 'above', equity: 4_940_000, daily: { headroom: 40_000 } });
  });

  it('does not carry the previous day base across an absent or unconfirmed reset', () => {
    for (const midnight of [null, { ...reset, reset: false }, { ...reset, unbooked: null }]) {
      const current = evaluate([start, edge, { ...edge, at: dipped.at }, { ...edge, at: low.at }, midnight, later])[5];
      expect(current).toMatchObject({
        status: 'incomplete', equity: 4_880_000, daily: { base: null, floor: null, headroom: null },
        overall: { headroom: 80_000 }, firstGap: { at: reset.at },
      });
    }
  });

  it('never treats a mid-day reset as a new baseline', () => {
    const mark = evaluate([start, { ...edge, reset: true }])[1];
    expect(mark).toMatchObject({ status: 'incomplete', daily: { base: 5_000_000 } });
  });

  it('retains a gap after good evidence and a proved breach after a gap', () => {
    const results = evaluate([start, null, { ...edge, at: dipped.at }, low, null, later]);
    expect(results[2]).toMatchObject({ status: 'incomplete', firstGap: { at: edge.at }, equity: 4_900_000 });
    for (const frame of results.slice(3)) {
      expect(frame).toMatchObject({ status: 'breach', firstGap: { at: edge.at }, overall: { firstBreach: { at: low.at } } });
    }
  });
});

import { describe, expect, it } from 'vitest';
import { type Mark } from './account';
import { scenarios } from './cases';
import { compareCosts, difference } from './comparison';

const utc = (hour: number) => Date.UTC(2025, 0, 15, hour);
const start: Mark = { at: utc(0), reset: true, balance: 5_000_000, floating: 0, booked: 0, unbooked: 0 };

describe('controlled cost comparison', () => {
  // Expected values are authored independently in cents from the fixture inputs.
  it.each([
    ['recovery', 4_877_500, 70_000, 77_500],
    ['daily', 4_897_500, -2_500, 97_500],
    ['cent', 4_897_499, -2_501, 97_499],
    ['overall', 4_797_500, -102_500, -2_500],
    ['exposure', 4_895_000, -5_000, 95_000],
    ['booked', 4_897_500, -2_500, 97_500],
    ['rollover', 4_907_500, 0, 107_500],
    ['reset', 4_907_500, null, 107_500],
    ['cost', null, null, null],
    ['valuation', null, null, null],
    ['gap', 5_005_500, 105_500, 205_500],
    ['order', null, null, null],
  ] as const)('values the final stressed mark for %s', (id, equity, daily, overall) => {
    const { marks } = scenarios[id];
    const { baseline, stressed } = compareCosts(marks);
    expect(stressed.current).toMatchObject({ equity, daily: { headroom: daily }, overall: { headroom: overall } });
    expect(stressed.frames[0]).toEqual(baseline.frames[0]);
    for (let count = 1; count <= marks.length; count++) {
      const prefix = compareCosts(marks.slice(0, count));
      expect(prefix.baseline.frames).toEqual(baseline.frames.slice(0, count));
      expect(prefix.stressed.frames).toEqual(stressed.frames.slice(0, count));
      const base = prefix.baseline.current;
      const stress = prefix.stressed.current;
      expect(stress).toMatchObject({ balance: base.balance, booked: base.booked, floating: base.floating });
      const charge = count > 1 && base.issue === null ? 2_500 : 0;
      expect(stress.unbooked).toBe(base.unbooked === null ? null : base.unbooked + charge);
      expect(stress.equity).toBe(base.equity === null ? null : base.equity - charge);
    }
  });

  it('moves the daily edge from exact equality to a $25 breach', () => {
    const { baseline, stressed } = compareCosts(scenarios.daily.marks);
    expect(baseline.current).toMatchObject({
      equity: 4_900_000, unbooked: 10_000, daily: { headroom: 0, state: 'at-limit', firstBreach: null },
    });
    expect(stressed.current).toMatchObject({
      equity: 4_897_500, unbooked: 12_500,
      daily: { headroom: -2_500, state: 'breach', firstBreach: { at: utc(6) } },
    });
  });

  it.each([['daily', 4_900_000], ['overall', 4_800_000]] as const)(
    'distinguishes one cent above, equality and one cent below the stressed %s floor', (limit, floor) => {
      for (const [offset, state] of [[1, 'above'], [0, 'at-limit'], [-1, 'breach']] as const) {
        const mark = { at: utc(6), reset: false, balance: floor + 2_700 + offset, floating: 0, booked: 100, unbooked: 200 };
        const { baseline, stressed } = compareCosts([start, mark]);
        expect(baseline.current[limit].headroom).toBe(2_500 + offset);
        expect(stressed.current[limit]).toMatchObject({ floor, headroom: offset, state });
        expect(stressed.current[limit].firstBreach?.at ?? null).toBe(offset < 0 ? utc(6) : null);
      }
    },
  );

  it('keeps the same equity effect when the outstanding charge is booked', () => {
    const { baseline, stressed } = compareCosts(scenarios.booked.marks);
    expect(baseline.frames.slice(1).map(frame => frame.equity)).toEqual([4_900_000, 4_900_000]);
    expect(stressed.frames.slice(1)).toMatchObject([
      { balance: 4_940_000, equity: 4_897_500, booked: 0, unbooked: 12_500 },
      { balance: 4_930_000, equity: 4_897_500, booked: 10_000, unbooked: 2_500 },
    ]);
    expect(difference(baseline.current.equity, stressed.current.equity)).toBe(-2_500);
    expect(difference(baseline.current.booked, stressed.current.booked)).toBe(0);
    expect(difference(baseline.current.unbooked, stressed.current.unbooked)).toBe(2_500);
  });

  it('uses independent midnight bases and retains breach and recovery times through replay', () => {
    const { marks } = scenarios.recovery;
    const original = structuredClone(marks);
    const result = compareCosts(marks);
    const { baseline, stressed } = result;
    expect(baseline.frames[4].daily.base).toBe(4_910_000);
    expect(stressed.frames[4].daily.base).toBe(4_907_500);
    expect(stressed.current.overall.base).toBe(5_000_000);
    expect(difference(baseline.current.daily.headroom, stressed.current.daily.headroom)).toBe(0);
    expect(difference(baseline.current.overall.headroom, stressed.current.overall.headroom)).toBe(-2_500);
    expect(baseline.current.daily.firstBreach?.at).toBe(utc(12));
    expect(stressed.current.daily.firstBreach?.at).toBe(utc(6));
    expect(baseline.current.overall.firstBreach?.at).toBe(utc(18));
    expect(stressed.current.overall.firstBreach?.at).toBe(utc(18));
    expect(baseline.recovery).toEqual({ daily: utc(24), overall: utc(24) });
    expect(stressed.recovery).toEqual({ daily: utc(24), overall: utc(24) });
    expect(compareCosts(marks.slice(0, 2)).baseline.current.daily.firstBreach).toBeNull();
    expect(compareCosts(marks.slice(0, 4)).stressed.recovery).toEqual({ daily: null, overall: null });
    expect(compareCosts(marks)).toEqual(result);
    expect(marks).toEqual(original);
  });

  it('counts recovery on the floor and keeps earlier evidence after a subsequent breach', () => {
    const mark = { at: utc(6), reset: false, balance: 4_902_499, booked: 1, unbooked: 0, floating: 0 };
    const atLimit = { ...mark, at: utc(12), balance: 4_902_500 };
    const later = { ...mark, at: utc(18) };
    const { stressed } = compareCosts([start, mark, atLimit, later]);
    expect(stressed.frames[2].daily.state).toBe('at-limit');
    expect(stressed.current.daily.state).toBe('breach');
    expect(stressed.current.daily.firstBreach?.at).toBe(utc(6));
    expect(stressed.recovery.daily).toBe(utc(12));
  });

  it('keeps missing or invalid values distinct from zero and expires the absent daily base', () => {
    const valid = { ...start, at: utc(30), reset: false };
    const { baseline, stressed } = compareCosts([start, null, null, null, null, valid]);
    expect(baseline.current.daily.headroom).toBeNull();
    expect(stressed.current).toMatchObject({ daily: { base: null, headroom: null }, overall: { headroom: 197_500 } });
    expect(stressed.current.firstGap?.at).toBe(utc(6));
    expect(difference(null, 0)).toBeNull();
    expect(difference(0, null)).toBeNull();
    expect(difference(0, 0)).toBe(0);
    const invalid = { ...valid, at: utc(6), booked: -1 };
    expect(compareCosts([start, invalid]).stressed.current).toMatchObject({ equity: null, booked: null });
    expect(compareCosts([{ ...start, balance: 4_999_999 }]).stressed.current.issue)
      .toBe('Opening mark conflicts with account terms');
  });
});

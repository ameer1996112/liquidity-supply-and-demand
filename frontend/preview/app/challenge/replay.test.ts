import { describe, expect, it } from 'vitest';
import { challenge } from './replay';
import { runs, type ChallengeRun, type Trade } from './cases';

const days = (run: ChallengeRun) => challenge(run).map(day => [
  day.start, day.end, day.dailyRoom, day.overallRoom, day.state,
]);
const change = (run: ChallengeRun, id: string, patch: (trade: Trade) => Partial<Trade>): ChallengeRun => ({
  ...run, trades: run.trades.map(trade => trade.id === id ? { ...trade, ...patch(trade) } : trade),
});

describe('synthetic challenge replay', () => {
  it('stays within limits and resets the daily floor from midnight equity, not balance', () => {
    expect(days(runs.within)).toEqual([
      [5_000_000, 5_029_300, 129_300, 229_300, 'Within limits'],
      [5_029_300, 4_987_900, 58_600, 187_900, 'Within limits'],
      [4_997_900, 5_012_900, 115_000, 212_900, 'Within limits'],
    ]);
    // Day floor = midnight equity − $1,000. The overall floor does not move.
    expect(challenge(runs.within).map(day => [day.dailyFloor, day.overallFloor])).toEqual([
      [4_900_000, 4_800_000], [4_929_300, 4_800_000], [4_897_900, 4_800_000],
    ]);
  });

  it('keeps a daily breach visible after equity recovers and on the later day', () => {
    expect(days(runs.daily)).toEqual([
      [5_000_000, 5_049_300, 149_300, 249_300, 'Within limits'],
      [5_049_300, 4_978_600, 29_300, 178_600, 'Daily breach recorded'],
      [4_978_600, 5_007_900, 129_300, 207_900, 'Daily breach recorded'],
    ]);
    expect(challenge(runs.daily)[2].notes).toEqual(['First daily breach 16 Jan 12:00 UTC']);
  });

  it('breaches the overall limit without a daily breach and keeps it', () => {
    expect(days(runs.overall)).toEqual([
      [5_000_000, 4_919_300, 19_300, 119_300, 'Within limits'],
      [4_919_300, 4_838_600, 19_300, 38_600, 'Within limits'],
      [4_838_600, 4_792_900, 54_300, -7_100, 'Overall breach recorded'],
      [4_792_900, 4_842_200, 149_300, 42_200, 'Overall breach recorded'],
    ]);
    expect(challenge(runs.overall)[3].notes).toEqual(['First overall breach 17 Jan 12:00 UTC']);
  });

  it('gives no daily room for a day whose midnight valuation is missing', () => {
    expect(days(runs.midnight)).toEqual([
      [5_000_000, 5_029_300, 129_300, 229_300, 'Within limits'],
      [5_029_300, 4_987_900, 58_600, 187_900, 'Within limits'],
      [null, 5_012_900, null, 212_900, 'Insufficient evidence'],
    ]);
    expect(challenge(runs.midnight)[2].notes).toEqual(['Floating P&L unavailable at 17 Jan 00:00 UTC']);
  });

  it('keeps a known breach when a later exit fill is missing', () => {
    expect(days(runs.exit)[2]).toEqual([4_978_600, null, null, null, 'Daily breach recorded']);
    expect(challenge(runs.exit)[2].notes).toEqual([
      'First daily breach 16 Jan 12:00 UTC', 'Balance unavailable at 17 Jan 12:00 UTC',
    ]);
  });

  it('shows nothing from a refused fill onwards', () => {
    expect(days(runs.refused)).toEqual([
      [5_000_000, 5_029_300, 129_300, 229_300, 'Within limits'],
      [5_029_300, null, null, null, 'Insufficient evidence'],
      [null, null, null, null, 'Insufficient evidence'],
    ]);
    expect(challenge(runs.refused)[2].notes).toEqual(['Refused exit price at 16 Jan 12:00 UTC']);
  });

  it.each<[string, (trade: Trade) => Partial<Trade>]>([
    ['size', () => ({ units: 1500 })],
    ['commission', () => ({ commission: -1 })],
    ['entry price', trade => ({ entry: { ...trade.entry, price: 0 } })],
    ['quote', trade => ({ quotes: { ...trade.quotes, [trade.entry.slot]: 1.5 } })],
  ])('refuses an unusable %s', (name, patch) => {
    const run = change(runs.within, 'T2', patch);
    expect(days(run)[1]).toEqual([5_029_300, null, null, null, 'Insufficient evidence']);
    expect(days(run)[2].slice(0, 4)).toEqual([null, null, null, null]);
    expect(challenge(run)[2].notes).toEqual([`Refused ${name} at 16 Jan 06:00 UTC`]);
  });

  it('never replaces a missing entry price or commission with zero', () => {
    const price = change(runs.within, 'T2', trade => ({ entry: { ...trade.entry, price: null } }));
    expect(days(price)[1]).toEqual([5_029_300, null, null, null, 'Insufficient evidence']);
    const commission = change(runs.within, 'T2', () => ({ commission: null }));
    expect(days(commission)[2]).toEqual([null, null, null, null, 'Insufficient evidence']);
  });
});

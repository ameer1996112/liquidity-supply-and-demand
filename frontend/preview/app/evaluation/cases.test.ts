import { describe, expect, it } from 'vitest';
import { evaluate } from './account';
import { scenarios } from './cases';

describe('fixed evaluation cases', () => {
  // Independent expectations from docs/synthetic-evaluation.md, in cents.
  it.each([
    ['recovery', 4_880_000, 70_000, 80_000, 'breach'],
    ['daily', 4_900_000, 0, 100_000, 'at-limit'],
    ['cent', 4_899_999, -1, 99_999, 'breach'],
    ['booked', 4_900_000, 0, 100_000, 'at-limit'],
    ['exposure', 4_897_500, -2500, 97_500, 'breach'],
    ['overall', 4_800_000, -100_000, 0, 'breach'],
    ['rollover', 4_910_000, 0, 110_000, 'at-limit'],
    ['gap', 5_008_000, 108_000, 208_000, 'incomplete'],
    ['cost', null, null, null, 'incomplete'],
    ['valuation', null, null, null, 'incomplete'],
    ['reset', 4_910_000, null, 110_000, 'incomplete'],
    ['order', null, null, null, 'incomplete'],
  ] as const)('%s has the hand-calculated equity and signed room', (id, equity, daily, overall, status) => {
    const mark = evaluate(scenarios[id].marks).at(-1);
    expect(mark).toMatchObject({ status, equity, daily: { headroom: daily }, overall: { headroom: overall } });
  });

  it.each(Object.values(scenarios))('$name only depends on evidence through the selected mark', ({ marks }) => {
    const frames = evaluate(marks);
    for (let count = 1; count <= marks.length; count++) {
      expect(evaluate(marks.slice(0, count))).toEqual(frames.slice(0, count));
    }
    expect(evaluate([...marks, null]).slice(0, -1)).toEqual(frames);
  });
});

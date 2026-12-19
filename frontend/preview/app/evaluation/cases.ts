import type { Mark } from './account';

// Authored account snapshots, independent of all signal and candle fixtures.
// Hour offsets start on 15 January at midnight UTC. Money is in USD cents.
function mark(hour: number, balance: number, floating: number | null, booked: number, unbooked: number | null, reset = false): Mark {
  return { at: Date.UTC(2025, 0, 15, hour), balance, floating, booked, unbooked, reset };
}

const flat = mark(0, 5_000_000, 0, 0, 0, true);
const edge = mark(6, 4_940_000, -30_000, 0, 10_000);
const below = mark(12, 4_940_000, -30_001, 0, 10_000);
const firstDay = [
  flat,
  mark(6, 4_985_000, -12_500, 0, 2500),
  mark(12, 4_990_000, 15_000, 0, 5000),
  mark(18, 4_980_000, -20_000, 0, 10_000),
];
const midnight = mark(24, 4_980_000, 40_000, 0, 10_000, true);
const morning = mark(30, 4_980_000, -60_000, 0, 10_000);

export const scenarios = {
  recovery: {
    name: 'Recovery after breach',
    marks: [
      flat, edge, below,
      mark(18, 4_890_000, -80_001, 0, 10_000),
      mark(24, 4_950_000, -30_000, 0, 10_000, true),
      mark(30, 4_920_000, -35_000, 0, 5000),
    ],
  },
  daily: { name: 'Daily floor', marks: [flat, edge] },
  cent: { name: 'One cent below', marks: [flat, edge, below] },
  overall: { name: 'Overall floor', marks: [flat, mark(6, 4_890_000, -80_000, 0, 10_000)] },
  exposure: { name: 'Floating loss', marks: [flat, mark(6, 5_030_000, -125_000, 2500, 7500)] },
  booked: { name: 'Cost posted to balance', marks: [flat, edge, mark(12, 4_930_000, -30_000, 10_000, 0)] },
  rollover: { name: 'Daily reset', marks: [...firstDay, midnight, morning] },
  reset: { name: 'Unconfirmed reset', marks: [...firstDay, { ...midnight, reset: false }, morning] },
  cost: { name: 'Missing cost', marks: [flat, mark(6, 4_940_000, -30_000, 0, null)] },
  valuation: { name: 'Missing valuation', marks: [flat, mark(6, 4_940_000, null, 0, 10_000)] },
  gap: { name: 'Missing mark', marks: [flat, null, mark(12, 4_990_000, 20_000, 0, 2000)] },
  order: { name: 'Out of order', marks: [flat, below, edge] },
} as const;

export type Scenario = keyof typeof scenarios;

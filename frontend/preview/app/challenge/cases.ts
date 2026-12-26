// Authored synthetic trades, independent of every signal and candle fixture.
// Each UTC day has four six-hour slots, counted from 15 January 00:00. Prices are
// integer 0.00001 USD per EUR, size is whole EUR and money is in USD cents.
export type Trade = Readonly<{
  id: string;
  side: 'long' | 'short';
  units: number | null;
  /** Commission per fill. The exit commission is also the unbooked estimate. */
  commission: number | null;
  entry: Readonly<{ slot: number; price: number | null }>;
  exit: Readonly<{ slot: number; price: number | null }>;
  /** Exit-side quote for every slot the position is open. */
  quotes: Readonly<Record<number, number | null>>;
}>;

export type ChallengeRun = Readonly<{ name: string; days: number; trades: readonly Trade[] }>;

function trade(
  id: string, side: Trade['side'], from: number, entry: number, to: number, exit: number | null,
  quotes: Trade['quotes'],
): Trade {
  return {
    id, side, units: 100_000, commission: 350,
    entry: { slot: from, price: entry }, exit: { slot: to, price: exit }, quotes,
  };
}

const first = trade('T1', 'long', 1, 108_000, 3, 108_300, { 1: 108_000, 2: 107_900 });
const second = trade('T2', 'short', 5, 108_500, 6, 108_900, { 5: 108_500 });
// Held over midnight, so the third day starts from equity rather than balance.
const third = trade('T3', 'long', 7, 108_200, 9, 108_450, { 7: 108_200, 8: 108_300 });

const dipped = [
  trade('T1', 'long', 1, 108_000, 3, 108_500, { 1: 108_000, 2: 108_200 }),
  trade('T2', 'long', 5, 108_500, 7, 107_800, { 5: 108_500, 6: 107_400 }),
];
const afterDip = (exit: number | null) => trade('T3', 'short', 9, 108_000, 10, exit, { 9: 108_000 });

export const runs = {
  within: { name: 'Stays within limits', days: 3, trades: [first, second, third] },
  daily: { name: 'Daily limit breach', days: 3, trades: [...dipped, afterDip(107_700)] },
  overall: {
    name: 'Overall limit breach',
    days: 4,
    trades: [
      trade('T1', 'long', 1, 108_000, 2, 107_200, { 1: 108_000 }),
      trade('T2', 'short', 5, 107_200, 6, 108_000, { 5: 107_200 }),
      trade('T3', 'long', 9, 108_000, 10, 107_550, { 9: 108_000 }),
      trade('T4', 'long', 13, 107_500, 14, 108_000, { 13: 107_500 }),
    ],
  },
  midnight: {
    name: 'Missing midnight quote',
    days: 3,
    trades: [first, second, { ...third, quotes: { ...third.quotes, 8: null } }],
  },
  exit: { name: 'Breach, then missing exit', days: 3, trades: [...dipped, afterDip(null)] },
  // A stated price of zero is refused, not treated as merely missing.
  refused: {
    name: 'Refused exit fill',
    days: 3,
    trades: [first, { ...second, exit: { ...second.exit, price: 0 } }, third],
  },
} satisfies Record<string, ChallengeRun>;

export type RunId = keyof typeof runs;

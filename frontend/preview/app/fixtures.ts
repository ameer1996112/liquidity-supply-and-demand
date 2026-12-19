import type { TradingSignal } from '@/types/trading';

type Evidence =
  | { outcome: 'filled'; reason: string; fill: { id: string; price: number; at: string } }
  | { outcome: 'rejected'; reason: string };

interface SyntheticExample {
  signal: TradingSignal;
  evidence?: Evidence;
}

export const syntheticExamples: SyntheticExample[] = [
  {
    signal: {
      id: 'synthetic-eurusd-5m-fill-001',
      created_at: '2025-01-15T09:00:00.000Z',
      symbol: 'EURUSD',
      side: 'buy',
      status: 'executed',
      entry: 1.08520,
    },
    evidence: {
      outcome: 'filled',
      reason: 'The fixture records a buy signal with a matching simulated entry fill.',
      fill: {
        id: 'synthetic-fill-001',
        price: 1.08520,
        at: '2025-01-15T09:00:01.000Z',
      },
    },
  },
  {
    signal: {
      id: 'synthetic-eurusd-5m-rejection-001',
      created_at: '2025-01-15T09:05:00.000Z',
      symbol: 'EURUSD',
      side: 'sell',
      status: 'filtered',
    },
    evidence: {
      outcome: 'rejected',
      reason: 'Quote evidence was unavailable at the decision time.',
    },
  },
];

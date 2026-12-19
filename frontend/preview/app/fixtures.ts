import type { SignalDecision } from '@/components/dashboard/signalDecision';

export const instrument = 'EUR/USD';
export const sessionDate = '2025-01-15';

export const syntheticExamples: readonly SignalDecision[] = [
  {
    id: 'synthetic-eurusd-5m-fill-001',
    created_at: `${sessionDate}T09:00:00.000Z`,
    symbol: instrument,
    side: 'buy',
    outcome: 'filled',
    reason: 'A simulated entry fill matches this buy signal. No later position snapshot is available.',
    fill: {
      id: 'synthetic-fill-001',
      price: 1.08520,
      unit: 'USD per EUR',
      at: `${sessionDate}T09:00:01.000Z`,
    },
  },
  {
    id: 'synthetic-eurusd-5m-rejection-001',
    created_at: `${sessionDate}T09:05:00.000Z`,
    symbol: instrument,
    side: 'sell',
    outcome: 'rejected',
    reason: 'Quote evidence was unavailable at the decision time.',
  },
];

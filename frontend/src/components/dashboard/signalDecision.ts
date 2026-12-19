import type { TradingSignal } from '@/types/trading';

// A decision describes a single event. It carries no position or account state.
export type SignalDecision = Pick<TradingSignal, 'id' | 'created_at' | 'symbol' | 'side'> & (
  | { outcome: 'filled'; reason: string; fill: { id: string; price: number; unit: string; at: string } }
  | { outcome: 'rejected' | 'filtered'; reason: string; fill?: never }
  | { outcome: 'unavailable'; reason?: never; fill?: never }
);

export const decisionLabels = {
  filled: 'Simulated fill',
  rejected: 'Rejected',
  filtered: 'Filtered',
  unavailable: 'Evidence unavailable',
} satisfies Record<SignalDecision['outcome'], string>;

export function formatSignalPrice(symbol: string, value?: number | null): string {
  if (value == null) return '—';
  const normalized = symbol.toUpperCase();
  const decimals = normalized.includes('JPY')
    ? 3
    : normalized.includes('XAU') || normalized.includes('GOLD') || normalized.includes('BTC')
      ? 2
      : 5;
  return Number(value).toFixed(decimals);
}

export function formatDecisionPrice(signal: Extract<SignalDecision, { outcome: 'filled' }>): string {
  return `${formatSignalPrice(signal.symbol, signal.fill.price)} ${signal.fill.unit}`;
}

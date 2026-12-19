import type { ActivePosition } from '@/hooks/usePositions';
import type { TradingSignal } from '@/types/trading';

const OPEN_SIGNAL_STATUSES = new Set(['open', 'active', 'executed', 'pending', 'spin']);

// The table can also display unconfirmed signals, which carry no broker state.
export type DashboardPosition = Pick<ActivePosition,
  'account_name' | 'symbol' | 'side' | 'entry' | 'live_pnl' | 'created_at'
> & {
  id: string | number;
  is_stale?: boolean;
  size: number | null;
  hold_duration_seconds: number | null;
};

export function buildOpenPositionFallback(
  signals: TradingSignal[],
  nowMs: number = Date.now()
): DashboardPosition[] {
  return signals
    .filter((signal) => {
      const status = String(signal.status || '').toLowerCase();
      if (!OPEN_SIGNAL_STATUSES.has(status)) return false;
      if (signal.closed_at || signal.exit_price != null) return false;
      if (status === 'executed' && !signal.broker_order_id && !signal.broker_profile_id) return false;
      return true;
    })
    .map((signal) => {
      const createdAt = signal.opened_at || signal.created_at;
      const openedAtMs = new Date(createdAt).getTime();
      const holdDurationSeconds = Number.isFinite(openedAtMs)
        ? Math.max(0, Math.floor((nowMs - openedAtMs) / 1000))
        : null;

      return {
        id: signal.id,
        account_name: signal.account_name?.trim() || 'Unassigned',
        symbol: signal.symbol,
        side: signal.side,
        entry: signal.entry ?? signal.price ?? null,
        size: signal.position_size ?? signal.size ?? null,
        live_pnl: signal.pnl_usd ?? signal.pnl ?? null,
        hold_duration_seconds: holdDurationSeconds,
        created_at: createdAt,
      };
    });
}

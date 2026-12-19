import type { AccountSummaryItem, DashboardSummary } from '@/types/trading';

/** Keep each dashboard period tied to its own sample and reported values. */
export function dashboardMetrics(source?: DashboardSummary | AccountSummaryItem) {
  if (!source) return null;

  const aggregate = 'accounts' in source;
  const count = aggregate ? source.total_trades_90d : source.trades_90d;
  // Older servers can report the legacy P&L for an explicit USD zero.
  if (count == null || !Number.isSafeInteger(count) || count <= 0) return null;

  const todayCount = aggregate ? source.total_trades_today : source.trades_today;
  const today = aggregate ? source.total_pnl_today : source.pnl_today;
  const total = aggregate ? source.total_pnl_all_time : source.pnl_total;
  const rate = aggregate ? source.total_win_rate : source.win_rate;
  const hasToday = todayCount != null && Number.isSafeInteger(todayCount) &&
    todayCount > 0 && todayCount <= count;
  const pnl90d = total != null && Number.isFinite(total) ? total : null;

  return {
    pnlToday: hasToday && today != null && Number.isFinite(today) ? today : null,
    pnl90d,
    winRate90d: pnl90d != null && rate != null && Number.isFinite(rate) && rate >= 0 && rate <= 100
      ? rate : null,
  };
}

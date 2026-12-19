import type { DashboardSummary, SignalStats, TradingMode } from '@/types/trading';

type AccountPnlSource = {
  account_name: string;
  daily_pnl?: number | null;
  realized_pnl_today?: number | null;
  strategy_type?: string;
};

type ResolveTopBarTodayPnlArgs = {
  selectedAccountName: string | null;
  summary?: DashboardSummary;
  activeTradingAccounts: AccountPnlSource[];
  mode: TradingMode;
  stats?: Pick<SignalStats, 'pnl_source' | 'paper_daily_pnl' | 'live_daily_pnl'>;
  risk?: { live_daily_pnl?: number | null; paper_daily_pnl?: number | null };
};

interface TodayPnl {
  value: number;
  source: string;
  scope: string;
}

function accountPnl(account: AccountPnlSource): number | null {
  // A profile without a strategy row has placeholder zeros in the comparison API.
  if (account.strategy_type === 'BROKER_PROFILE') return null;
  return account.realized_pnl_today ?? account.daily_pnl ?? null;
}

export function resolveTopBarTodayPnl({
  selectedAccountName,
  summary,
  activeTradingAccounts,
  mode,
  stats,
  risk,
}: ResolveTopBarTodayPnlArgs): TodayPnl | null {
  const selected = summary?.accounts.find((account) => account.name === selectedAccountName);
  const summaryValue = selectedAccountName ? selected?.pnl_today : summary?.total_pnl_today;
  const trades = selectedAccountName ? selected?.trades_today : summary?.total_trades_today;
  if (trades != null && trades > 0 && summaryValue != null && Number.isFinite(summaryValue)) {
    return {
      value: summaryValue,
      scope: selectedAccountName ?? 'Trading-enabled accounts',
      source: 'Dashboard API · closed and executed signals · realized/unrealized split unavailable',
    };
  }

  const accounts = selectedAccountName
    ? activeTradingAccounts.filter((account) => account.account_name === selectedAccountName)
    : activeTradingAccounts;
  const values = accounts.map(accountPnl);
  const complete = values.length > 0 && values.every((v): v is number => v != null && Number.isFinite(v));
  if (complete && (selectedAccountName || accounts.length > 1)) {
    return {
      value: values.reduce((sum, amount) => sum + amount, 0),
      scope: selectedAccountName ?? 'Non-archived accounts',
      source: 'Account comparison · balance change or realized P&L',
    };
  }

  // Never substitute a global total for an individual account or a rolling 24h figure for today.
  if (selectedAccountName) return null;
  const daily = mode === 'PAPER' ? stats?.paper_daily_pnl : mode === 'LIVE' ? stats?.live_daily_pnl : null;
  if (stats?.pnl_source && daily != null && Number.isFinite(daily)) {
    return {
      value: daily,
      scope: mode,
      source: mode === 'LIVE' && stats.pnl_source === 'broker_snapshot'
        ? 'Broker snapshots · balance change'
        : 'Signal records · realized/unrealized split unavailable',
    };
  }
  if (complete) return { value: values[0], scope: accounts[0].account_name, source: 'Account comparison · balance change or realized P&L' };

  const closed = mode === 'PAPER' ? risk?.paper_daily_pnl : mode === 'LIVE' ? risk?.live_daily_pnl : null;
  return closed != null && Number.isFinite(closed)
    ? { value: closed, scope: mode, source: 'Risk API · realized on closed signals created today' }
    : null;
}

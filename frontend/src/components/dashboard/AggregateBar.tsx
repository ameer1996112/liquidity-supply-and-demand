'use client';

import { cn } from '@/lib/utils';
import { Radio, Wifi, WifiOff } from 'lucide-react';
import type { DashboardSummary } from '@/types/trading';
import { formatCurrency, formatPercent } from '@/lib/formatters';

interface AggregateBarProps {
  summary: DashboardSummary | undefined;
  isLoading: boolean;
  isConnected: boolean;
}

export function AggregateBar({ summary, isLoading, isConnected }: AggregateBarProps) {
  // The dashboard endpoint limits this legacy field to the last 90 days.
  const totalPnl = summary?.total_pnl_all_time;
  const accounts = summary?.accounts;
  const connectedCount = accounts?.filter(a => a.connection_status === 'connected').length;
  const pending = isLoading ? '…' : 'Unavailable';
  const hasAccounts = !isLoading && accounts != null && accounts.length > 0;
  // An empty query and a break-even period can both return zero. The response
  // has no 90-day sample size, so require some signal evidence before reporting.
  const hasResults = hasAccounts && summary != null && (
    summary.total_trades_today > 0 ||
    summary.total_win_rate > 0 ||
    accounts.some((account) => Number.isFinite(account.pnl_total) && account.pnl_total !== 0)
  );
  const hasPnl = hasResults && totalPnl != null && Number.isFinite(totalPnl);

  return (
    <div
      className={cn(
        'flex shrink-0 flex-wrap items-center justify-between gap-3 px-4 py-2.5',
        'border-b border-[var(--to-border)] bg-[var(--to-surface)] sticky top-0 z-10',
        'text-xs font-mono'
      )}
    >
      <div className='flex flex-wrap items-center gap-3'>
        <span className='flex items-center gap-1.5'>
          {isConnected ? (
            <Wifi className='h-3 w-3 text-[var(--to-long)]' />
          ) : (
            <WifiOff className='h-3 w-3 text-[var(--to-short)]' />
          )}
          <span
            className={cn(
              'font-bold uppercase tracking-widest text-[10px]',
              isConnected ? 'text-[var(--to-long)]' : 'text-[var(--to-short)]'
            )}
          >
            {isConnected ? 'API connected' : 'API offline'}
          </span>
        </span>

        <span className='text-[var(--to-border)]'>|</span>

        <span
          className='flex items-center gap-1'
          title='Dashboard API · trading-enabled accounts · closed and executed signals created in the last 90 days · realized/unrealized split unavailable'
        >
          <span className='text-[var(--to-text-secondary)]'>90d P&amp;L · USD</span>
          <span
            className={cn(
              'font-bold tabular-nums',
              !hasPnl || totalPnl === 0 ? 'text-[var(--to-text-secondary)]' : totalPnl > 0 ? 'text-[var(--to-long)]' : 'text-[var(--to-short)]'
            )}
          >
            {hasPnl ? formatCurrency(totalPnl, { signed: true }) : pending}
          </span>
        </span>
      </div>

      {/* Center: Key metrics */}
      <div className='flex items-center gap-4'>
        <AggMetric
          label='Open'
          value={hasAccounts && Number.isFinite(summary?.total_active_positions) ? String(summary?.total_active_positions) : pending}
        />
        <AggMetric
          label='90d Win Rate'
          value={hasResults && Number.isFinite(summary.total_win_rate) ? formatPercent(summary.total_win_rate) : pending}
        />
      </div>

      {/* Right: Accounts health */}
      <div className='flex items-center gap-1.5'>
        <Radio className='h-3 w-3 text-[var(--to-text-dim)]' />
        <span className='text-[var(--to-text-dim)]'>Accounts</span>
        <span
          className={cn(
            'font-bold',
            !hasAccounts ? 'text-[var(--to-text-secondary)]' : connectedCount === accounts.length ? 'text-[var(--to-long)]' : 'text-amber-400'
          )}
        >
          {hasAccounts ? `${connectedCount}/${accounts.length}` : pending}
        </span>
      </div>
    </div>
  );
}

function AggMetric({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <span className='flex items-center gap-1'>
      <span className='text-[var(--to-text-secondary)]'>{label}</span>
      <span className='tabular-nums font-semibold text-[var(--to-text-secondary)]'>
        {value}
      </span>
    </span>
  );
}

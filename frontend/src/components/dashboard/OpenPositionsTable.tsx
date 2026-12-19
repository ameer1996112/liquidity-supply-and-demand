'use client';

import { useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { formatCurrency } from '@/lib/formatters';
import type { DashboardPosition } from './openPositionFallback';

interface OpenPositionsTableProps {
  positions: DashboardPosition[];
  isLoading: boolean;
  isError?: boolean;
  isFallback?: boolean;
  onRowClick?: () => void;
}

type SortKey = 'pnl' | 'duration' | 'symbol';

function SortHeader({ label, field, active, onSort }: {
  label: string;
  field: SortKey;
  active: SortKey;
  onSort: (key: SortKey) => void;
}) {
  const ascending = field === 'symbol';
  return (
    <th
      scope='col'
      aria-sort={active === field ? (ascending ? 'ascending' : 'descending') : undefined}
      className='px-3 text-left text-[9px] tracking-widest text-[var(--to-text-dim)]'
    >
      <button
        type='button'
        className='flex w-full cursor-pointer items-center gap-1 py-2 uppercase hover:text-[var(--to-text-secondary)]'
        onClick={() => onSort(field)}
      >
        {label}
        {active === field && (ascending ? <ChevronUp className='h-2.5 w-2.5' /> : <ChevronDown className='h-2.5 w-2.5' />)}
      </button>
    </th>
  );
}

function descending(a: number | null, b: number | null) {
  if (a == null) return b == null ? 0 : 1;
  return b == null ? -1 : b - a;
}

function formatDuration(seconds: number | null): string {
  if (seconds == null) return 'Unavailable';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function OpenPositionsTable({
  positions,
  isLoading,
  isError = false,
  isFallback = false,
  onRowClick,
}: OpenPositionsTableProps) {
  const [sortKey, setSortKey] = useState<SortKey>('pnl');

  const grouped = useMemo(() => {
    const sorted = [...positions].sort((a, b) => {
      if (sortKey === 'pnl') return descending(a.live_pnl, b.live_pnl);
      if (sortKey === 'symbol') return (a.symbol ?? '').localeCompare(b.symbol ?? '');
      return descending(a.hold_duration_seconds, b.hold_duration_seconds);
    });

    const groups = new Map<string, DashboardPosition[]>();
    for (const position of sorted) {
      const accountName = position.account_name?.trim() || 'Unassigned';
      const existing = groups.get(accountName);
      if (existing) {
        existing.push(position);
      } else {
        groups.set(accountName, [position]);
      }
    }

    return Array.from(groups.entries()).sort((left, right) => left[0].localeCompare(right[0]));
  }, [positions, sortKey]);

  return (
    <section className='glow-card overflow-hidden'>
      <div className='to-panel-header'>
        <div className='flex items-center gap-2'>
          <span className='panel-label'>{isFallback ? 'Unconfirmed positions' : 'Open Positions'}</span>
          {!isLoading && (!isError || positions.length > 0) && (
            <span className='rounded-full bg-[var(--to-surface-raised)] border border-[var(--to-border)] px-2 py-0.5 font-mono text-[9px] tabular-nums text-[var(--to-text-dim)]'>
              {positions.length}
            </span>
          )}
          {(isFallback || isError) && positions.length > 0 ? (
            <span className='rounded-full border border-[var(--to-border)] bg-[var(--to-surface-raised)] px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.18em] text-[var(--to-text-dim)]'>
              {isFallback ? 'Signal fallback' : 'Last snapshot · refresh failed'}
            </span>
          ) : null}
        </div>
      </div>

      {isLoading ? (
        <div className='px-4 py-6 text-center text-[11px] text-[var(--to-text-dim)] font-mono'>
          Loading positions...
        </div>
      ) : grouped.length === 0 ? (
        <div className='px-4 py-6 text-center text-[11px] text-[var(--to-text-dim)] font-mono'>
          {isError ? 'Position data unavailable' : 'No open positions'}
        </div>
      ) : (
        <div className='overflow-x-auto'>
          <table className='w-full text-xs'>
            <thead className='border-b border-[var(--to-border)] bg-[var(--to-surface)]'>
              <tr>
                <SortHeader label='Symbol' field='symbol' active={sortKey} onSort={setSortKey} />
                <th className='px-3 py-2 text-left text-[9px] uppercase tracking-widest text-[var(--to-text-dim)]'>
                  Side
                </th>
                <th className='px-3 py-2 text-left text-[9px] uppercase tracking-widest text-[var(--to-text-dim)]'>
                  Size
                </th>
                <th className='px-3 py-2 text-right text-[9px] uppercase tracking-widest text-[var(--to-text-dim)]'>
                  Entry
                </th>
                <SortHeader label={isFallback ? 'Signal P&L · USD' : 'Unrealized P&L · USD'} field='pnl' active={sortKey} onSort={setSortKey} />
                <SortHeader label={isFallback ? 'Signal age' : 'Duration'} field='duration' active={sortKey} onSort={setSortKey} />
              </tr>
            </thead>
            {grouped.map(([accountName, accountPositions]) => (
              <tbody key={accountName} className='divide-y divide-[var(--to-border)]'>
                <tr key={`${accountName}-header`} className='bg-[var(--to-surface)]/70'>
                  <td
                    colSpan={6}
                    className='px-3 py-2 font-mono text-[10px] uppercase tracking-[0.22em] text-[var(--to-text-dim)]'
                  >
                    <span className='flex items-center justify-between gap-3'>
                      <span>{accountName}</span>
                      <span className='rounded-full border border-[var(--to-border)] bg-[var(--to-surface-raised)] px-2 py-0.5 text-[9px] tabular-nums text-[var(--to-text-secondary)]'>
                        {accountPositions.length} {isFallback ? 'unconfirmed' : 'open'}
                      </span>
                    </span>
                  </td>
                </tr>
                {accountPositions.map((pos) => {
                  const pnl = pos.live_pnl;
                  const source = isFallback
                    ? 'Signal record · realization unavailable'
                    : `${isError || pos.is_stale ? 'Last' : 'Current'} broker snapshot · unrealized`;
                  const isLong = pos.side?.toUpperCase() === 'BUY' || pos.side?.toUpperCase() === 'LONG';
                  return (
                    <tr
                      key={pos.id}
                      className={cn('hover:bg-[var(--to-surface-raised)] transition-colors', onRowClick && 'cursor-pointer')}
                      onClick={() => onRowClick?.()}
                    >
                      <td className='px-3 py-2 font-mono font-semibold text-[var(--to-text-primary)]'>
                        <div className='flex flex-col gap-1'>
                          <span>{pos.symbol}</span>
                          <span className='text-[9px] font-medium uppercase tracking-[0.18em] text-[var(--to-text-dim)]'>
                            {accountName}
                          </span>
                        </div>
                      </td>
                      <td className='px-3 py-2'>
                        <span
                          className={cn(
                            'flex items-center gap-0.5 font-mono text-[10px] font-bold',
                            isLong ? 'text-[var(--to-long)]' : 'text-[var(--to-short)]'
                          )}
                        >
                          <span className='h-1.5 w-1.5 rounded-full bg-current' />
                          {isLong ? 'LONG' : 'SHORT'}
                        </span>
                      </td>
                      <td className='px-3 py-2 font-mono text-[var(--to-text-secondary)] tabular-nums'>
                        {pos.size == null ? 'Unavailable' : `${pos.size.toFixed(2)}L`}
                      </td>
                      <td className='px-3 py-2 text-right font-mono text-[var(--to-text-secondary)] tabular-nums'>
                        {pos.entry != null ? pos.entry.toFixed(5) : '—'}
                      </td>
                      <td className='px-3 py-2' title={`${accountName} · ${source} · USD · since ${pos.created_at}`}>
                        <span
                          className={cn(
                            'font-mono font-bold tabular-nums',
                            pnl == null || pnl === 0 ? 'text-[var(--to-text-secondary)]' : pnl > 0 ? 'text-[var(--to-long)]' : 'text-[var(--to-short)]'
                          )}
                        >
                          {formatCurrency(pnl, { signed: true, empty: 'Unavailable' })}
                        </span>
                      </td>
                      <td className='px-3 py-2 font-mono text-[var(--to-text-dim)] tabular-nums'>
                        {formatDuration(pos.hold_duration_seconds)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </section>
  );
}

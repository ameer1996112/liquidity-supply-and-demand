'use client';

import { useState, useMemo, useCallback } from 'react';
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Brain,
  TrendingUp,
  Wifi,
  AlertTriangle,
  ShieldAlert,
  ChevronRight,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { TradingSignal, SignalStatus } from '@/types/trading';
import { getPnl } from '@/types/trading';
import type { CouncilSummary } from '@/lib/api';
import type { ActivePosition } from '@/hooks/usePositions';
import { TableEmptyState } from '@/components/shared/TableStates';
import { PnLText } from '@/components/ui/typography';
import { SetupScoreBadge } from '@/components/shared/SetupScoreBadge';
import { calculateJournalRisk, formatJournalRisk, formatJournalRiskTitle } from '@/components/journal/riskFormat';
import { decisionLabels, formatDecisionPrice, formatSignalPrice, type SignalDecision } from './signalDecision';

// =============================================================================
// TYPES
// =============================================================================

type SortField =
  | 'created_at'
  | 'symbol'
  | 'side'
  | 'entry'
  | 'risk'
  | 'pnl'
  | 'status'
  | 'setup_score'
  | 'score';
type SortDir = 'asc' | 'desc';
type FilterTab = 'all' | 'open' | 'closed' | 'rejected' | 'filtered' | 'filled';

interface TradingFilters {
  councilMap?: Record<string, CouncilSummary>;
  brokerMap?: Record<string, ActivePosition>;
  accountFilter?: string;
  onAccountFilterChange?: (name: string | undefined) => void;
  accountNames?: string[];
  accountSignalCounts?: Record<string, number>;
  strategyFilter?: string;
  onStrategyFilterChange?: (strategyId: string | undefined) => void;
  strategyOptions?: Array<{ value: string; label: string }>;
  strategySignalCounts?: Record<string, number>;
}

type SignalTableProps = { maxRows?: number; className?: string } & (
  | (TradingFilters & { view?: 'trading'; signals: TradingSignal[]; onSelectSignal?: (signal: TradingSignal) => void })
  | {
      view: 'decisions';
      signals: readonly SignalDecision[];
      onSelectSignal: (signal: SignalDecision, trigger: HTMLButtonElement) => void;
    }
);

// =============================================================================
// HELPERS — pure functions, defined at module level
// =============================================================================

/** Relative time: "2m", "1h", "3d" */
function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60_000) return `${Math.floor(diff / 1000)}s`;
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`;
  return `${Math.floor(diff / 86_400_000)}d`;
}

function isOpenStatus(status: string): boolean {
  const s = String(status).toLowerCase();
  return s === 'open' || s === 'active' || s === 'executed' || s === 'pending' || s === 'spin';
}

function isClosedStatus(status: string): boolean {
  return String(status).toLowerCase() === 'closed';
}

function isRejectedStatus(status: string): boolean {
  const s = String(status).toLowerCase();
  return (
    s === 'ai_rejected' ||
    s === 'failed' ||
    s === 'risk_rejected' ||
    s === 'kill_switch_blocked' ||
    s === 'staleness_rejected' ||
    s === 'execution_failed' ||
    s === 'unexecuted' ||
    s === 'received'
  );
}

function isFilteredStatus(status: string): boolean {
  const s = String(status).toLowerCase();
  return s === 'filtered' || s === 'symbol_blacklisted';
}

function tradingGroup(signal: TradingSignal): FilterTab | undefined {
  if (isOpenStatus(signal.status)) return 'open';
  if (isClosedStatus(signal.status)) return 'closed';
  if (isRejectedStatus(signal.status)) return 'rejected';
  if (isFilteredStatus(signal.status)) return 'filtered';
}

function isTerminalStatus(status: string): boolean {
  return isClosedStatus(status) || isRejectedStatus(status) || isFilteredStatus(status);
}

function hasRealizedClose(signal: TradingSignal): boolean {
  return Boolean(signal.closed_at || signal.exit_price != null || isTerminalStatus(signal.status));
}

/** Left-border color class based on signal side */
function sideBorderColor(side: string): string {
  const s = (side ?? '').toLowerCase();
  if (s === 'buy' || s === 'long') return 'border-l-[var(--to-long)]';
  if (s === 'sell' || s === 'short') return 'border-l-[var(--to-short)]';
  return 'border-l-[var(--to-border)]';
}

function getSortValue(signal: TradingSignal, field: SortField): string | number {
  switch (field) {
    case 'created_at': return new Date(signal.created_at).getTime();
    case 'symbol':     return signal.symbol;
    case 'side':       return signal.side;
    case 'entry':      return signal.entry ?? signal.price ?? 0;
    case 'risk':       return calculateJournalRisk(signal)?.riskUsd ?? 0;
    case 'pnl':        return getPnl(signal) ?? 0;
    case 'status':     return signal.status;
    case 'setup_score': return signal.setup_score ?? -1;
    case 'score':      return signal.score ?? signal.ai_confidence ?? 0;
    default:           return '';
  }
}

function getSignalStrategyKey(signal: TradingSignal): string | undefined {
  const strategyId = signal.strategy_id?.trim();
  if (strategyId) return strategyId;

  const strategyName = signal.strategy_name?.trim();
  return strategyName || undefined;
}

function getSignalStrategyBadge(signal: TradingSignal): string | null {
  const key = getSignalStrategyKey(signal);
  if (!key) return null;

  const version = signal.strategy_version?.trim();
  return version ? `${key}@${version}` : key;
}

const STATUS_STYLES: Record<string, { label: string; bg: string; text: string }> = {
  open:                { label: 'OPEN',      bg: 'bg-[var(--to-long)]/12',          text: 'text-[var(--to-long)]' },
  active:              { label: 'OPEN',      bg: 'bg-[var(--to-long)]/12',          text: 'text-[var(--to-long)]' },
  executed:            { label: 'OPEN',      bg: 'bg-[var(--to-long)]/12',          text: 'text-[var(--to-long)]' },
  pending:             { label: 'PENDING',   bg: 'bg-[var(--to-warning)]/12',       text: 'text-[var(--to-warning)]' },
  spin:                { label: 'PENDING',   bg: 'bg-[var(--to-warning)]/12',       text: 'text-[var(--to-warning)]' },
  received:            { label: 'RECEIVED',  bg: 'bg-[var(--to-warning)]/10',       text: 'text-[var(--to-warning)]/80' },
  closed:              { label: 'CLOSED',    bg: 'bg-[var(--to-text-dim)]/12',      text: 'text-[var(--to-text-dim)]' },
  filtered:            { label: 'FILTERED',  bg: 'bg-[var(--to-short)]/8',          text: 'text-[var(--to-short)]/70' },
  ai_rejected:         { label: 'REJECTED',  bg: 'bg-[var(--to-short)]/12',         text: 'text-[var(--to-short)]' },
  failed:              { label: 'FAILED',    bg: 'bg-[var(--to-short)]/12',         text: 'text-[var(--to-short)]' },
  execution_failed:    { label: 'EXEC FAIL', bg: 'bg-orange-500/10',                text: 'text-orange-400' },
  symbol_blacklisted:  { label: 'FILTERED',  bg: 'bg-[var(--to-short)]/8',          text: 'text-[var(--to-short)]/70' },
  risk_rejected:       { label: 'RISK',      bg: 'bg-[var(--to-short)]/8',          text: 'text-[var(--to-short)]/70' },
  kill_switch_blocked: { label: 'KILL SW',   bg: 'bg-[var(--to-short)]/12',         text: 'text-[var(--to-short)]' },
  staleness_rejected:  { label: 'STALE',     bg: 'bg-[var(--to-warning)]/10',       text: 'text-[var(--to-warning)]/70' },
};

function getStatusStyle(status: SignalStatus): { label: string; bg: string; text: string } {
  const normalized = String(status).toLowerCase();
  const style = STATUS_STYLES[normalized];
  if (style) return style;

  if (normalized.includes('trading_permission') || normalized.includes('trade_permission')) {
    const isBlocked = normalized.includes('denied') || normalized.includes('blocked');
    return {
      label: isBlocked ? 'NO TRADE' : 'NO ENTRY',
      bg: isBlocked
        ? 'bg-[var(--to-short)]/12'
        : 'bg-[var(--to-warning)]/12',
      text: isBlocked
        ? 'text-[var(--to-short)]'
        : 'text-[var(--to-warning)]',
    };
  }

  const label = String(status)
    .replace(/^trading[_\s-]*/i, '')
    .replaceAll('_', ' ')
    .replaceAll('-', ' ')
    .trim()
    .toUpperCase();

  return {
    label: label.length > 10 ? label.slice(0, 10) : label,
    bg: 'bg-[var(--to-surface-raised)]',
    text: 'text-[var(--to-text-dim)]',
  };
}

// =============================================================================
// SUB-COMPONENTS — defined outside SignalTable to avoid recreation on render
// =============================================================================

interface SortHeaderProps {
  field: SortField;
  label: string;
  align?: 'left' | 'right';
  sortField: SortField;
  sortDir: SortDir;
  onSort: (field: SortField) => void;
}

function SortHeader({ field, label, align = 'left', sortField, sortDir, onSort }: SortHeaderProps) {
  return (
    <button
      type='button'
      aria-label={sortField === field ? `${label}, sorted ${sortDir === 'asc' ? 'ascending' : 'descending'}` : label}
      className={cn(
        'inline-flex w-full items-center gap-1 text-[10px] font-semibold uppercase text-[var(--to-text-dim)]',
        align === 'right' && 'justify-end',
      )}
      onClick={() => onSort(field)}
    >
      <span>{label}</span>
      {sortField === field ? (
        sortDir === 'asc' ? (
          <ArrowUp className='h-2.5 w-2.5' />
        ) : (
          <ArrowDown className='h-2.5 w-2.5' />
        )
      ) : (
        <ArrowUpDown className='h-2.5 w-2.5 opacity-30' />
      )}
    </button>
  );
}

function StatusBadge({ status, isStale }: { status: SignalStatus; isStale?: boolean }) {
  const style = getStatusStyle(status);

  return (
    <div className='inline-flex min-w-0 shrink-0 items-center gap-1'>
      <span
        className={cn(
          'inline-flex max-w-[74px] shrink-0 items-center truncate whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider',
          style.bg,
          style.text,
        )}
        style={{ fontFamily: 'var(--font-mono)' }}
        title={String(status)}
      >
        {style.label}
      </span>
      {isStale && (
        <span title='Stale'><AlertTriangle className='h-2.5 w-2.5 text-[var(--to-warning)]' /></span>
      )}
    </div>
  );
}

function SideBadge({ side }: { side: string }) {
  const isBuy = side.toLowerCase() === 'buy';
  return (
    <span
      className={cn(
        'inline-flex min-w-[46px] justify-center rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase',
        isBuy
          ? 'border-[var(--to-long)]/25 bg-[var(--to-long)]/12 text-[var(--to-long)]'
          : 'border-[var(--to-short)]/25 bg-[var(--to-short)]/12 text-[var(--to-short)]',
      )}
      style={{ fontFamily: 'var(--font-mono)' }}
    >
      {isBuy ? 'BUY' : 'SELL'}
    </span>
  );
}

const SIGNAL_GRID_STYLE = {
  gridTemplateColumns:
    '64px minmax(150px,1.2fr) 64px minmax(92px,0.8fr) minmax(92px,0.8fr) minmax(92px,0.8fr) 96px 96px 76px 56px 126px',
} as const;

const SIGNAL_TABLE_WIDTH = 'w-full min-w-[1160px]';

interface SignalBlotterHeaderProps {
  sortField: SortField;
  sortDir: SortDir;
  onSort: (field: SortField) => void;
}

function SignalBlotterHeader({ sortField, sortDir, onSort }: SignalBlotterHeaderProps) {
  return (
    <div
      className={cn(
        'sticky top-0 z-10 grid items-center border-b border-[var(--to-border)] bg-[#0d1219]/95 px-3 py-2 backdrop-blur',
        SIGNAL_TABLE_WIDTH,
      )}
      style={SIGNAL_GRID_STYLE}
    >
      <SortHeader field='created_at' label='Time' sortField={sortField} sortDir={sortDir} onSort={onSort} />
      <SortHeader field='symbol' label='Symbol' sortField={sortField} sortDir={sortDir} onSort={onSort} />
      <SortHeader field='side' label='Side' sortField={sortField} sortDir={sortDir} onSort={onSort} />
      <SortHeader field='entry' label='Entry' align='right' sortField={sortField} sortDir={sortDir} onSort={onSort} />
      <SortHeader field='entry' label='SL' align='right' sortField={sortField} sortDir={sortDir} onSort={onSort} />
      <SortHeader field='entry' label='TP' align='right' sortField={sortField} sortDir={sortDir} onSort={onSort} />
      <SortHeader field='pnl' label='P&L' align='right' sortField={sortField} sortDir={sortDir} onSort={onSort} />
      <SortHeader field='risk' label='Risk' align='right' sortField={sortField} sortDir={sortDir} onSort={onSort} />
      <SortHeader field='setup_score' label='Setup' align='right' sortField={sortField} sortDir={sortDir} onSort={onSort} />
      <button
        type='button'
        className='inline-flex w-full items-center justify-end gap-1 text-[10px] font-semibold uppercase text-[var(--to-text-dim)]'
        onClick={() => onSort('score')}
      >
        <TrendingUp className='h-2.5 w-2.5' strokeWidth={1.5} />
        <span>AI</span>
        {sortField === 'score' ? (
          sortDir === 'asc' ? <ArrowUp className='h-2.5 w-2.5' /> : <ArrowDown className='h-2.5 w-2.5' />
        ) : (
          <ArrowUpDown className='h-2.5 w-2.5 opacity-30' />
        )}
      </button>
      <SortHeader field='status' label='Status' align='right' sortField={sortField} sortDir={sortDir} onSort={onSort} />
    </div>
  );
}

interface SignalBlotterRowProps {
  signal: TradingSignal;
  broker?: ActivePosition;
  council?: CouncilSummary;
  onSelect?: (signal: TradingSignal) => void;
}

function PriceCell({
  symbol,
  value,
  tone = 'neutral',
}: {
  symbol: string;
  value?: number | null;
  tone?: 'neutral' | 'long' | 'short';
}) {
  const toneClass =
    tone === 'long'
      ? 'text-[var(--to-long)]'
      : tone === 'short'
        ? 'text-[var(--to-short)]'
        : 'text-[var(--to-text-secondary)]';

  return (
    <span className={cn('block text-right font-mono text-[11px] font-medium tabular-nums', toneClass)}>
      {formatSignalPrice(symbol, value)}
    </span>
  );
}

function SignalBlotterRow({ signal, broker, council, onSelect }: SignalBlotterRowProps) {
  const entry = signal.entry ?? signal.price;
  const sl = signal.sl ?? signal.stop_loss;
  const tp = signal.tp ?? signal.take_profit;
  const risk = calculateJournalRisk(signal);
  const livePnl = broker?.live_pnl;
  const dbPnl = getPnl(signal);
  const shouldShowLivePnl = isOpenStatus(signal.status) && !hasRealizedClose(signal) && livePnl != null;
  const scope = signal.account_name ?? signal.id;
  const realized = signal.closed_at || signal.exit_price != null || isClosedStatus(signal.status);
  const pnlDetails = shouldShowLivePnl
    ? `Broker snapshot · ${broker?.account_name ?? scope} · ${broker?.is_stale ? 'stale' : 'current'} unrealized P&L · USD`
    : `Signal record · ${scope} · ${signal.created_at} to ${signal.closed_at ?? 'unknown end'} · gross USD P&L · ${realized ? 'realized' : 'realization unavailable'}`;
  const score = signal.score ?? signal.ai_confidence;
  const scoreColor =
    score == null
      ? 'text-[var(--to-text-dim)]/40'
      : score >= 70
        ? 'text-[var(--to-long)]'
        : score >= 50
          ? 'text-[var(--to-warning)]'
          : 'text-[var(--to-short)]';

  return (
    <button
      type='button'
      data-signal-id={signal.id}
      className={cn(
        'group grid items-center border-b border-[var(--to-border)]/40 px-3 py-2 text-left transition-colors duration-150',
        SIGNAL_TABLE_WIDTH,
        'bg-[#0d1218]/90 hover:bg-[#121821]',
        'border-l-2',
        sideBorderColor(signal.side),
        broker?.is_stale && 'opacity-70',
        isOpenStatus(signal.status) && 'bg-[#101824]',
      )}
      style={SIGNAL_GRID_STYLE}
      onClick={() => onSelect?.(signal)}
    >
      <span
        className='inline-flex w-fit items-center rounded border border-[var(--to-border)]/45 bg-black/10 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--to-text-secondary)]'
        title={new Date(signal.created_at).toLocaleString()}
      >
        {relativeTime(signal.created_at)}
      </span>

      <div className='flex min-w-0 flex-col gap-0.5'>
        <span className='truncate text-[13px] font-semibold text-[var(--to-text-primary)]'>
          {signal.symbol}
        </span>
        <div className='flex min-w-0 items-center gap-1.5 text-[9px] text-[var(--to-text-dim)]'>
          {signal.account_name && (
            <span className='truncate'>
              {signal.account_name}
            </span>
          )}
          {signal.account_name && getSignalStrategyBadge(signal) && (
            <span className='text-[var(--to-border)]'>/</span>
          )}
          {getSignalStrategyBadge(signal) && (
            <span className='truncate'>
              {getSignalStrategyBadge(signal)}
            </span>
          )}
        </div>
      </div>

      <SideBadge side={signal.side} />

      <div title={`Entry: ${formatSignalPrice(signal.symbol, entry)}`}>
        <PriceCell symbol={signal.symbol} value={entry} />
      </div>

      <div title={`Stop Loss: ${formatSignalPrice(signal.symbol, sl)}`}>
        <PriceCell symbol={signal.symbol} value={sl} tone='short' />
      </div>

      <div title={`Take Profit: ${formatSignalPrice(signal.symbol, tp)}`}>
        <PriceCell symbol={signal.symbol} value={tp} tone='long' />
      </div>

      <div className='flex justify-end' title={pnlDetails}>
        {(shouldShowLivePnl || dbPnl != null) && <span className='sr-only'>{pnlDetails} </span>}
        {shouldShowLivePnl ? (
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums',
              livePnl >= 0
                ? 'bg-[var(--to-long)]/8 text-[var(--to-long)]'
                : 'bg-[var(--to-short)]/8 text-[var(--to-short)]',
            )}
          >
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full animate-pulse',
                livePnl >= 0 ? 'bg-[var(--to-long)]' : 'bg-[var(--to-short)]',
              )}
            />
            {`${livePnl > 0 ? '+' : ''}${Number(livePnl).toFixed(2)}`}
          </span>
        ) : (
          <PnLText value={dbPnl} variant='currency' size='sm' />
        )}
      </div>

      <div className='flex justify-end'>
        <span
          className='inline-flex items-center gap-1 rounded border border-[var(--to-short)]/15 bg-[var(--to-short)]/7 px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--to-short)]'
          title={formatJournalRiskTitle(risk)}
        >
          <ShieldAlert className='h-2.5 w-2.5 opacity-65' strokeWidth={1.7} />
          {formatJournalRisk(risk)}
        </span>
      </div>

      <div className='flex justify-end'>
        <SetupScoreBadge signal={signal} compact />
      </div>

      <div className='flex justify-end font-mono text-[11px] font-medium tabular-nums'>
        <span className={cn(scoreColor)}>{score == null ? '—' : Math.round(score)}</span>
      </div>

      <div className='flex min-w-0 items-center justify-end gap-2 overflow-hidden'>
        <CouncilBadge summary={council} suppressPending={isTerminalStatus(signal.status)} />
        <StatusBadge status={signal.status} isStale={broker?.is_stale} />
      </div>
    </button>
  );
}

function CouncilPlaceholder({ title }: { title?: string }) {
  return (
    <span className='font-mono text-[10px] text-[var(--to-text-dim)]/40' title={title}>
      —
    </span>
  );
}

function CouncilBadge({
  summary,
  suppressPending,
}: {
  summary: CouncilSummary | undefined;
  suppressPending?: boolean;
}) {
  if (!summary) return <CouncilPlaceholder />;

  const isAllow = summary.recommendation === 'allow';
  const conf = summary.confidence;
  const voteEntries = Object.entries(summary.votes || {});
  const hasVotes = voteEntries.length > 0;
  const isPending =
    summary.status === 'pending' || summary.recommendation === 'pending';

  if (isPending && suppressPending) {
    return <CouncilPlaceholder title='Council result was not finalized for this completed signal' />;
  }

  if (isPending) {
    return (
      <div
        className='inline-flex min-w-0 shrink items-center justify-end gap-1 whitespace-nowrap'
        title='Council is still processing this signal'
      >
        <Brain className='h-3 w-3 shrink-0 text-[var(--to-warning)]/50' strokeWidth={1.5} />
        <span
          className='font-mono text-[9px] text-[var(--to-warning)]/80 uppercase tracking-wider'
          style={{ fontFamily: 'var(--font-mono)' }}
        >
          processing
        </span>
      </div>
    );
  }

  // No votes = fallback / council skipped / Risk Judge parse failed
  // The backend emits confidence=50 + votes={} in all skip paths.
  if (!hasVotes) {
    return (
      <div
        className='inline-flex min-w-0 shrink items-center justify-end gap-1 whitespace-nowrap'
        title='Council skipped or timed out — no vote detail available'
      >
        <Brain className='h-3 w-3 shrink-0 text-[var(--to-text-dim)]/30' strokeWidth={1.5} />
        <span
          className='font-mono text-[10px] tabular-nums text-[var(--to-text-dim)]/50'
          style={{ fontFamily: 'var(--font-mono)' }}
        >
          {conf}%
        </span>
        <span
          className='font-mono text-[8px] text-[var(--to-text-dim)]/35 uppercase tracking-wider'
          style={{ fontFamily: 'var(--font-mono)' }}
        >
          skip
        </span>
      </div>
    );
  }

  const confColor =
    conf >= 70 ? 'text-[var(--to-long)]' : conf >= 50 ? 'text-[var(--to-warning)]' : 'text-[var(--to-short)]';
  const allowCount = voteEntries.filter(([, v]) => v === 'allow').length;
  const blockCount = voteEntries.filter(([, v]) => v === 'block').length;

  return (
    <div className='inline-flex min-w-0 shrink items-center justify-end gap-1 whitespace-nowrap'>
      <Brain
        className={cn('h-3 w-3 shrink-0', isAllow ? 'text-[var(--to-long)]/60' : 'text-[var(--to-short)]/60')}
        strokeWidth={1.5}
      />
      <span
        className={cn('font-mono text-[10px] font-bold tabular-nums', confColor)}
        style={{ fontFamily: 'var(--font-mono)' }}
      >
        {conf}%
      </span>
      <span
        className='font-mono text-[9px] tabular-nums text-[var(--to-text-dim)]/60'
        style={{ fontFamily: 'var(--font-mono)' }}
      >
        {allowCount}✓{blockCount}✗
      </span>
    </div>
  );
}

// The event view has no account, risk, broker or position columns.
function DecisionHeader(props: SignalBlotterHeaderProps) {
  return (
    <div className='decision-grid decision-heading'>
      <SortHeader {...props} field='created_at' label='Signal time' />
      <span>Instrument</span>
      <SortHeader {...props} field='side' label='Side' />
      <SortHeader {...props} field='status' label='Decision' />
      <span>Evidence</span>
    </div>
  );
}

function DecisionRow({ signal, onSelect }: {
  signal: SignalDecision;
  onSelect: (signal: SignalDecision, trigger: HTMLButtonElement) => void;
}) {
  return (
    <button
      type='button'
      aria-haspopup='dialog'
      data-signal-id={signal.id}
      className={cn('decision-grid decision-row border-l-2 text-left', sideBorderColor(signal.side))}
      onClick={(event) => onSelect(signal, event.currentTarget)}
    >
      <time dateTime={signal.created_at} className='font-mono text-xs tabular-nums text-[var(--to-text-secondary)]'>
        {signal.created_at.slice(11, 16)} UTC
      </time>
      <span className='font-semibold text-[var(--to-text-primary)]'>{signal.symbol}</span>
      <SideBadge side={signal.side} />
      <span className={cn(
        'decision-badge justify-self-start rounded px-2 py-1 font-mono text-[11px] font-semibold uppercase',
        signal.outcome === 'filled' && 'bg-[var(--to-long)]/10 text-[var(--to-long)]',
        signal.outcome === 'rejected' && 'bg-[var(--to-short)]/10 text-[var(--to-short)]',
        (signal.outcome === 'filtered' || signal.outcome === 'unavailable') && 'bg-[var(--to-surface-raised)] text-[var(--to-text-secondary)]',
      )}>
        {decisionLabels[signal.outcome]}
      </span>
      <span className='decision-evidence text-xs leading-5 text-[var(--to-text-secondary)]'>
        {signal.outcome === 'filled' ? (
          <span className='font-mono tabular-nums text-[var(--to-text-primary)]'>
            {formatDecisionPrice(signal)}
          </span>
        ) : signal.reason}
      </span>
      <ChevronRight aria-hidden='true' className='h-4 w-4 text-[var(--to-text-secondary)]' />
    </button>
  );
}

const FILTER_TABS: { id: FilterTab; label: string }[] = [
  { id: 'all',      label: 'All' },
  { id: 'open',     label: 'Open' },
  { id: 'closed',   label: 'Closed' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'filtered', label: 'Filtered' },
];

const DECISION_TABS: typeof FILTER_TABS = [
  { id: 'all', label: 'All' },
  { id: 'filled', label: 'Filled' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'filtered', label: 'Filtered' },
  { id: 'open', label: 'Open' },
  { id: 'closed', label: 'Closed' },
];

function isPositionTab(tab: FilterTab): boolean {
  return tab === 'open' || tab === 'closed';
}

// =============================================================================
// MAIN COMPONENT
// =============================================================================

export function SignalTable(props: SignalTableProps) {
  const { view, signals, onSelectSignal, maxRows = 100, className } = props;
  const {
    councilMap = {},
    brokerMap = {},
    accountFilter,
    onAccountFilterChange,
    accountNames,
    accountSignalCounts,
    strategyFilter,
    onStrategyFilterChange,
    strategyOptions,
    strategySignalCounts,
  }: TradingFilters = props.view === 'decisions' ? {} : props;
  const [sortField, setSortField] = useState<SortField>('created_at');
  const [sortDir, setSortDir]     = useState<SortDir>('desc');
  const [activeFilter, setActiveFilter] = useState<FilterTab>('all');

  const handleSort = useCallback(
    (field: SortField) => {
      if (sortField === field) {
        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
      } else {
        setSortField(field);
        setSortDir('desc');
      }
    },
    [sortField],
  );

  const decisions = view === 'decisions';
  const table = useMemo(() => {
    function selectRows<T>(
      source: readonly T[],
      classify: (row: T) => FilterTab | undefined,
      sortValue: (row: T, field: SortField) => number | string,
      matchesScope?: (row: T) => boolean,
    ) {
      const counts: Record<FilterTab, number> = { all: source.length, filled: 0, open: 0, closed: 0, rejected: 0, filtered: 0 };
      const rows: T[] = [];
      for (const row of source) {
        const group = classify(row);
        if (group) counts[group]++;
        if (activeFilter !== 'all' && group !== activeFilter) continue;
        if (matchesScope && !matchesScope(row)) continue;
        if (rows.length < maxRows) rows.push(row);
      }
      rows.sort((a, b) => {
        const va = sortValue(a, sortField);
        const vb = sortValue(b, sortField);
        const cmp = va < vb ? -1 : va > vb ? 1 : 0;
        return sortDir === 'asc' ? cmp : -cmp;
      });
      return { rows, counts };
    }

    if (view === 'decisions') {
      const result = selectRows(
        signals,
        (row) => row.outcome === 'unavailable' ? undefined : row.outcome,
        (row, field) => {
          if (field === 'created_at') return Date.parse(row.created_at);
          if (field === 'status') return decisionLabels[row.outcome];
          return field === 'side' ? row.side : row.symbol;
        },
      );
      return { ...result, view, onSelectSignal };
    }

    const account = accountFilter?.trim();
    const strategy = strategyFilter?.trim();
    const result = selectRows(signals, tradingGroup, getSortValue, (row) =>
      (!accountFilter || row.account_name?.trim() === account) &&
      (!strategyFilter || getSignalStrategyKey(row) === strategy)
    );
    return { ...result, view, onSelectSignal };
  }, [view, signals, onSelectSignal, activeFilter, accountFilter, strategyFilter, maxRows, sortField, sortDir]);

  if (signals.length === 0) {
    return (
      <TableEmptyState
        title={decisions ? 'No signal examples available' : 'No signals yet'}
        description={decisions ? 'The local dataset contains no signals.' : 'Waiting for the next trading signal from the bot.'}
      />
    );
  }

  return (
    <div className={cn('flex flex-col h-full min-h-0', className)}>
      {/* Account filter pills */}
      {accountNames && accountNames.length > 0 && (
        <div style={{ display: 'flex', gap: 6, padding: '10px 0', flexWrap: 'wrap' }}>
          {accountNames.map(name => (
            <button
              key={name}
              onClick={() => onAccountFilterChange?.(name)}
              style={{
                padding: '4px 12px',
                borderRadius: 20,
                border: '1px solid',
                borderColor: accountFilter === name ? 'var(--live-blue)' : 'var(--border)',
                background: accountFilter === name ? 'var(--live-blue-dim)' : 'transparent',
                color: accountFilter === name ? 'var(--live-blue)' : 'var(--text-muted)',
                fontSize: 11,
                fontFamily: 'var(--font-display)',
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'all 120ms ease',
                letterSpacing: '0.04em',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              {name.toUpperCase()}
              {accountSignalCounts?.[name] !== undefined && (
                <span style={{ opacity: 0.6, fontSize: 10 }}>
                  {accountSignalCounts[name]}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
      {strategyOptions && strategyOptions.length > 0 && (
        <div style={{ display: 'flex', gap: 6, padding: '0 0 10px', flexWrap: 'wrap' }}>
          <button
            onClick={() => onStrategyFilterChange?.(undefined)}
            style={{
              padding: '4px 12px',
              borderRadius: 20,
              border: '1px solid',
              borderColor: strategyFilter == null ? 'var(--to-accent-blue)' : 'var(--border)',
              background: strategyFilter == null
                ? 'color-mix(in srgb, var(--to-accent-blue) 14%, transparent)'
                : 'transparent',
              color: strategyFilter == null ? 'var(--to-accent-blue)' : 'var(--text-muted)',
              fontSize: 11,
              fontFamily: 'var(--font-display)',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 120ms ease',
              letterSpacing: '0.04em',
            }}
          >
            ALL STRATEGIES
          </button>
          {strategyOptions.map((strategy) => (
            <button
              key={strategy.value}
              onClick={() => onStrategyFilterChange?.(strategy.value)}
              style={{
                padding: '4px 12px',
                borderRadius: 20,
                border: '1px solid',
                borderColor:
                  strategyFilter === strategy.value ? 'var(--to-accent-blue)' : 'var(--border)',
                background:
                  strategyFilter === strategy.value
                    ? 'color-mix(in srgb, var(--to-accent-blue) 14%, transparent)'
                    : 'transparent',
                color:
                  strategyFilter === strategy.value ? 'var(--to-accent-blue)' : 'var(--text-muted)',
                fontSize: 11,
                fontFamily: 'var(--font-display)',
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'all 120ms ease',
                letterSpacing: '0.04em',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              {strategy.label}
              {strategySignalCounts?.[strategy.value] !== undefined && (
                <span style={{ opacity: 0.6, fontSize: 10 }}>
                  {strategySignalCounts[strategy.value]}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
      {/* Filter tabs */}
      <div role='group' aria-label='Filter signals' className={decisions ? 'decision-filters' : 'shrink-0 flex items-center gap-1 px-1 pb-1 flex-wrap'}>
        {(decisions ? DECISION_TABS : FILTER_TABS).map((tab) => (
          <button
            key={tab.id}
            type='button'
            aria-pressed={activeFilter === tab.id}
            onClick={() => setActiveFilter(tab.id)}
            className={cn(
              'inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider transition-colors',
              activeFilter === tab.id
                ? 'bg-[var(--to-accent)]/20 text-[var(--to-accent)]'
                : 'text-[var(--to-text-dim)] hover:text-[var(--to-text-secondary)]',
            )}
          >
            {tab.label}
            {(decisions ? !isPositionTab(tab.id) : table.counts[tab.id] > 0) && (
              <span
                className={cn(
                  'rounded-full px-1 py-px text-[8px] tabular-nums',
                  activeFilter === tab.id ? 'bg-[var(--to-accent)]/30' : 'bg-[var(--to-surface-raised)]',
                )}
              >
                {table.counts[tab.id]}
              </span>
            )}
          </button>
        ))}
        {!decisions && Object.keys(brokerMap).length > 0 && (
          <span className='ml-auto inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[8px] text-[var(--to-long)]/70'>
            <Wifi className='h-2.5 w-2.5' />
            broker data
          </span>
        )}
      </div>

      {/* Scrollable signal blotter */}
      <div className={decisions ? 'decision-results' : 'flex-1 min-h-0 overflow-auto scrollbar-thin'}>
        {table.rows.length === 0 ? (
          <div role='status'>
            {decisions && isPositionTab(activeFilter) ? (
              <TableEmptyState title='Position data unavailable' description='These examples contain no position snapshots.' />
            ) : (
              <TableEmptyState
                title={`No ${activeFilter === 'all' ? '' : activeFilter + ' '}signals`}
                description='Try a different filter.'
              />
            )}
          </div>
        ) : (
          <div className={cn(
            'overflow-hidden rounded-md border border-[var(--to-border)]/60 bg-[#090d13]',
            !decisions && SIGNAL_TABLE_WIDTH,
          )}>
            {decisions ? (
              <DecisionHeader sortField={sortField} sortDir={sortDir} onSort={handleSort} />
            ) : (
              <SignalBlotterHeader sortField={sortField} sortDir={sortDir} onSort={handleSort} />
            )}
            <div>
              {table.view === 'decisions' ? table.rows.map((signal) => (
                <DecisionRow key={signal.id} signal={signal} onSelect={table.onSelectSignal} />
              )) : table.rows.map((signal) => (
                <SignalBlotterRow
                  key={signal.id}
                  signal={signal}
                  broker={brokerMap[String(signal.id)]}
                  council={councilMap[String(signal.id)]}
                  onSelect={table.onSelectSignal}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

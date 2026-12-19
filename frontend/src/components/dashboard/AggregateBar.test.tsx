import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { AccountComparisonApi } from '@/lib/api';
import type { DashboardSummary } from '@/types/trading';
import { Sidebar } from '../layout/Sidebar';
import { AccountStrip } from './AccountStrip';
import { AccountSummaryStrip } from './AccountSummaryStrip';
import { AggregateBar } from './AggregateBar';
import { ConnectionPill } from './ConnectionPill';

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({}) }));
vi.mock('@/providers/SidebarProvider', () => ({ useSidebar: () => ({ isCollapsed: false }) }));
vi.mock('@/providers/TradingModeProvider', () => ({ useTradingMode: () => ({ mode: 'PAPER' }) }));
vi.mock('@/hooks/useConnectionHealth', () => ({ useConnectionHealth: () => ({ status: 'healthy' }) }));

const summary: DashboardSummary = {
  total_pnl_today: 12.45,
  total_pnl_all_time: -41.25,
  total_active_positions: 0,
  total_win_rate: 0,
  total_trades_today: 1,
  total_trades_90d: 2,
  max_drawdown_pct: 0,
  accounts: [{
    id: 1, name: 'Test', run_mode: 'PAPER', connection_status: 'connected',
    account_type: 'evaluation', pnl_today: 12.45, pnl_total: -41.25,
    positions_count: 0, win_rate: 0, trades_today: 1, trades_90d: 2,
  }],
};

function render(data?: DashboardSummary, isLoading = false) {
  const container = document.createElement('div');
  container.innerHTML = renderToStaticMarkup(
    <AggregateBar isConnected isLoading={isLoading} summary={data} />,
  );
  return container;
}

function metricText(container: HTMLElement, label: string) {
  const labels = Array.from(container.querySelectorAll('div, span'));
  return labels.find(node => node.textContent === label)?.nextElementSibling?.textContent;
}

describe('dashboard summary presentation', () => {
  it('keeps the original PAPER selection distinct from a healthy API connection', () => {
    const container = document.createElement('div');
    container.innerHTML = renderToStaticMarkup(<Sidebar />);
    expect(container.textContent).toContain('API connected');
    expect(container.textContent).not.toMatch(/5M\s*·\s*LIVE/i);
    expect(container.querySelector('button[aria-pressed="true"]')?.textContent).toBe('Paper');
    const inactive = Array.from(container.querySelectorAll('button[aria-pressed="false"]'));
    expect(inactive.some((item) => item.textContent === 'Live')).toBe(true);
  });

  it('reports a snapshot balance without guessing a currency or treating connectivity as execution', () => {
    const account: AccountComparisonApi = {
      account_name: 'Test', status: 'active', connection_status: 'connected', balance: 0, equity: null,
      margin_used: 0, margin_free: 0, open_positions: 0, floating_pnl: 0, realized_pnl_today: 0,
      total_trades: 0, winning_trades: 0, losing_trades: 0, win_rate: 0,
    };
    const html = renderToStaticMarkup(<AccountStrip accounts={[account]} />);
    expect(html).toContain('Connected');
    expect(html).toContain('currency unavailable');
    expect(html).not.toMatch(/\$0|\bLIVE\b/i);
    const offline = { ...account, connection_status: 'disconnected', balance: null };
    expect(renderToStaticMarkup(<AccountStrip accounts={[offline]} />)).toContain('Account snapshots unavailable');
  });

  it('labels the signal source and query mode without implying execution', () => {
    const markup = renderToStaticMarkup(<ConnectionPill source='Supabase' mode='PAPER' />);
    expect(markup).toContain('Supabase · PAPER signals');
    expect(markup).not.toMatch(/\blive\b/i);
    expect(renderToStaticMarkup(<ConnectionPill source='Demo' mode='DRY_RUN' />))
      .toContain('Demo · Dry run signals');
  });

  it('identifies API connectivity independently of execution and labels the summary window', () => {
    const bar = render(summary);
    expect(bar.textContent).toMatch(/API connected/i);
    expect(bar.textContent).not.toMatch(/live|all.time|today/i);
    expect(bar.textContent).toContain('90d');
    expect(bar.textContent).toContain('USD');
    expect(bar.textContent).toContain('-$41.25');
    expect(bar.textContent).not.toContain('12.45');
    expect(bar.textContent).toContain('0.0%');
  });

  it('distinguishes missing values, loading and an explicit zero', () => {
    expect(render().textContent).toMatch(/unavailable/i);
    expect(render().textContent).not.toMatch(/\$0|0%|0\/0/);
    expect(render(undefined, true).textContent).not.toMatch(/\$0|0%|0\/0/);
    expect(render({ ...summary, total_pnl_all_time: 0 }).textContent).toContain('$0.00');
  });

  it.each([
    { count: null, expected: 'Unavailable' },
    { count: -1, expected: 'Unavailable' },
    { count: 0.5, expected: 'Unavailable' },
    { count: 0, expected: '0' },
    { count: 3, expected: '3' },
  ])('reports position count $count independently of P&L at both scopes', ({ count, expected }) => {
    const accounts = [{ ...summary.accounts[0], positions_count: count }];
    const bar = render({ ...summary, accounts, total_active_positions: count });
    expect(metricText(bar, 'Open')).toBe(expected);
    expect(bar.textContent).toContain('-$41.25');

    const strip = document.createElement('div');
    strip.innerHTML = renderToStaticMarkup(<AccountSummaryStrip accounts={accounts} isLoading={false} />);
    expect(metricText(strip, 'Positions')).toBe(expected);
    expect(strip.textContent).toContain('+$12.45');
  });

  it('shows known exposure without a P&L sample and withholds it while loading', () => {
    const data = { ...summary, total_active_positions: 2, total_trades_90d: 0 };
    expect(metricText(render(data), 'Open')).toBe('2');
    expect(metricText(render(data, true), 'Open')).toBe('…');
  });

  it('does not report the empty API summary as a zero return or a zero win rate', () => {
    const empty = {
      ...summary, accounts: [], total_trades_today: 0, total_trades_90d: 0, total_pnl_all_time: 0, total_pnl_today: 0,
    };
    expect(render(empty).textContent).not.toMatch(/\$0|0%|Open0|0\/0/);
    const account = { ...summary.accounts[0], trades_today: 0, pnl_today: 0, pnl_total: 0 };
    expect(render({ ...empty, accounts: [account] }).textContent).not.toMatch(/\$0|0%/);
  });

  it('keeps an earlier break-even result visible on a day with no trades', () => {
    const data = {
      ...summary, total_trades_90d: 1, total_trades_today: 0,
      total_pnl_today: null, total_pnl_all_time: 0, total_win_rate: 0,
      accounts: [{ ...summary.accounts[0], trades_today: 0, trades_90d: 1, pnl_today: null, pnl_total: 0 }],
    };
    expect(render(data).textContent).toContain('$0.00');
    expect(render(data).textContent).toContain('0.0%');
  });

  it('does not render an incomplete 90-day period as a result even when today is known', () => {
    const data = { ...summary, total_trades_90d: 2, total_pnl_all_time: null, total_win_rate: null };
    const text = render(data).textContent;
    expect(text).toContain('90d P&L · USDUnavailable');
    expect(text).toContain('90d Win RateUnavailable');
    expect(text).not.toMatch(/\$|%/);
  });

  it('does not infer 90-day results from other non-zero fields with no 90-day sample', () => {
    const data = { ...summary, total_trades_90d: 0, total_win_rate: 100 };
    expect(render(data).textContent).not.toMatch(/\$|100\.0%/);
  });

  it('withholds 90-day results from unverified or incomplete API responses', () => {
    const old = { ...summary, total_trades_90d: undefined, total_pnl_all_time: 25, total_win_rate: 100 };
    expect(render(old).textContent).not.toMatch(/\$|%/);
    expect(render({ ...summary, total_pnl_all_time: null }).textContent).not.toMatch(/\$|%/);
    const account = { ...summary.accounts[0], trades_90d: undefined, pnl_today: 25, win_rate: 100 };
    const container = document.createElement('div');
    container.innerHTML = renderToStaticMarkup(<AccountSummaryStrip accounts={[account]} isLoading={false} />);
    expect(container.textContent).not.toMatch(/\$25|100\.0?%/);
    expect(container.textContent?.match(/Unavailable/g)).toHaveLength(2);
  });

  it('preserves signs, zero and unavailable account results in the account summary', () => {
    const accounts = [
      { ...summary.accounts[0], id: 1, pnl_today: -12.50 },
      { ...summary.accounts[0], id: 2, pnl_today: 0 },
      { ...summary.accounts[0], id: 3, pnl_today: null, win_rate: null },
    ];
    const container = document.createElement('div');
    container.innerHTML = renderToStaticMarkup(<AccountSummaryStrip accounts={accounts} isLoading={false} />);
    expect(container.textContent).toContain('-$12.50');
    expect(container.textContent?.match(/\$0\.00/g)).toHaveLength(1);
    expect(container.textContent?.match(/Unavailable/g)).toHaveLength(2);
  });
});

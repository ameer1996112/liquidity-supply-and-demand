/** @vitest-environment jsdom */

import { act, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignalTable } from './SignalTable';
import type { TradingSignal } from '@/types/trading';
import type { ActivePosition } from '@/hooks/usePositions';
import type { SignalDecision } from './signalDecision';

const signals: TradingSignal[] = [
  {
    id: 'sig-1',
    created_at: '2026-04-16T10:00:00.000Z',
    symbol: 'GBPUSD',
    side: 'buy',
    status: 'closed',
    price: 1.25,
    strategy_id: 'liq_sd_v1',
    strategy_version: '1',
    strategy_name: 'Liquidity S&D',
    setup_score: 88.4,
    setup_grade: 'A+',
  },
  {
    id: 'sig-2',
    created_at: '2026-04-16T11:00:00.000Z',
    symbol: 'EURUSD',
    side: 'sell',
    status: 'filtered',
    price: 1.08,
    strategy_id: 'breakout_v1',
    strategy_version: '2',
    strategy_name: 'Breakout',
  },
  {
    id: 'sig-3',
    created_at: '2026-04-16T12:00:00.000Z',
    symbol: 'GBPNZD',
    side: 'sell',
    status: 'symbol_blacklisted',
    price: 2.29909,
    strategy_id: 'liq_sd_v1',
    strategy_version: '1',
    strategy_name: 'Liquidity S&D',
  },
];

describe('SignalTable', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    container.remove();
  });

  it('separates filtering from unavailable evidence in a local dataset', () => {
    const select = vi.fn();
    const examples: SignalDecision[] = [
      { id: 'missing', symbol: 'EUR/USD', created_at: signals[0].created_at, side: 'buy', outcome: 'unavailable' },
      { id: 'filtered', symbol: 'EUR/USD', created_at: signals[1].created_at, side: 'sell', outcome: 'filtered', reason: 'Filtered before execution' },
    ];
    act(() => root.render(<SignalTable view='decisions' signals={examples} onSelectSignal={select} />));
    expect(container.textContent).toContain('Evidence unavailable');
    expect(container.textContent).not.toMatch(/\$0|\bOPEN\b|0\.00000/);
    const filters = Array.from(container.querySelectorAll<HTMLButtonElement>('[aria-pressed]'));
    const filtered = filters.find((button) => button.textContent === 'Filtered1');
    expect(filtered).toBeTruthy();
    act(() => filtered?.click());
    expect(container.querySelectorAll('[data-signal-id]')).toHaveLength(1);
    expect(container.querySelector('[data-signal-id]')?.textContent).toContain('Filtered before execution');
    expect(filters.find((button) => button.textContent === 'Rejected0')).toBeTruthy();
    act(() => root.render(<SignalTable view='decisions' signals={[]} onSelectSignal={select} />));
    expect(container.textContent).toContain('No signal examples available');
    expect(container.textContent).not.toContain('Waiting');
  });

  it('renders strategy badges and filters rows by strategy', () => {
    function Harness() {
      const [strategyFilter, setStrategyFilter] = useState<string | undefined>();

      return (
        <SignalTable
          signals={signals}
          strategyFilter={strategyFilter}
          onStrategyFilterChange={setStrategyFilter}
          strategyOptions={[
            { value: 'liq_sd_v1', label: 'liq_sd_v1' },
            { value: 'breakout_v1', label: 'breakout_v1' },
          ]}
          strategySignalCounts={{ liq_sd_v1: 1, breakout_v1: 1 }}
        />
      );
    }

    act(() => {
      root.render(<Harness />);
    });

    expect(container.textContent).toContain('Time');
    expect(container.textContent).toContain('Symbol');
    expect(container.textContent).toContain('Side');
    expect(container.textContent).toContain('Entry');
    expect(container.textContent).toContain('SL');
    expect(container.textContent).toContain('TP');
    expect(container.textContent).toContain('P&L');
    expect(container.textContent).toContain('Risk');
    expect(container.textContent).toContain('Setup');
    expect(container.textContent).toContain('AI');
    expect(container.textContent).toContain('Status');
    expect(container.textContent).not.toContain('Entry / SL / TP');
    expect(container.textContent).not.toContain('Market');
    expect(container.textContent).not.toContain('Bias');
    expect(container.textContent).not.toContain('Plan');
    expect(container.textContent).toContain('liq_sd_v1@1');
    expect(container.textContent).toContain('Setup');
    expect(container.textContent).toContain('A+');
    expect(container.textContent).toContain('88');
    expect(container.textContent).toContain('AI');
    expect(container.textContent).toContain('breakout_v1@2');

    const breakoutButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent?.includes('breakout_v1')
    );

    expect(breakoutButton).not.toBeUndefined();

    act(() => {
      breakoutButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.textContent).toContain('EURUSD');
    expect(container.textContent).not.toContain('GBPUSD');
  });

  it('shows symbol_blacklisted rows under the filtered tab', () => {
    act(() => {
      root.render(<SignalTable signals={signals} />);
    });

    const filteredButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent?.includes('Filtered')
    );

    expect(filteredButton?.textContent).toContain('2');

    act(() => {
      filteredButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.textContent).toContain('EURUSD');
    expect(container.textContent).toContain('GBPNZD');
    expect(container.textContent).toContain('FILTERED');
    expect(container.textContent).not.toContain('GBPUSD');
  });

  it('keeps legacy executed signals in Open and AI vetoes in Rejected', () => {
    act(() => root.render(
      <SignalTable signals={[
        { ...signals[0], status: 'executed' },
        { ...signals[1], status: 'ai_rejected' },
        signals[2],
      ]} />,
    ));
    const select = (label: string) => {
      const button = Array.from(container.querySelectorAll('button')).find(
        (item) => item.textContent?.startsWith(label),
      );
      expect(button?.textContent).toContain('1');
      act(() => button?.click());
      return Array.from(container.querySelectorAll<HTMLElement>('[data-signal-id]'), (row) => row.dataset.signalId);
    };
    expect(select('Open')).toEqual(['sig-1']);
    expect(select('Rejected')).toEqual(['sig-2']);
    expect(select('Filtered')).toEqual(['sig-3']);
  });

  it('shows pending council placeholders as processing, not skipped', () => {
    act(() => {
      root.render(
        <SignalTable
          signals={[{ ...signals[0], status: 'OPEN' }]}
          councilMap={{
            'sig-1': {
              recommendation: 'pending',
              confidence: 0,
              votes: {},
              status: 'pending',
            },
          }}
        />
      );
    });

    expect(container.textContent?.toLowerCase()).toContain('processing');
    expect(container.textContent?.toLowerCase()).not.toContain('skip');
  });

  it('does not show stale pending council placeholders for closed signals', () => {
    act(() => {
      root.render(
        <SignalTable
          signals={[signals[0]]}
          councilMap={{
            'sig-1': {
              recommendation: 'pending',
              confidence: 0,
              votes: {},
              status: 'pending',
            },
          }}
        />
      );
    });

    expect(container.textContent?.toLowerCase()).not.toContain('processing');
    expect(container.textContent).toContain('CLOSED');
  });

  it('uses realized DB PnL instead of live broker PnL for closed signals', () => {
    const closedSignal: TradingSignal = {
      ...signals[0],
      id: '515',
      symbol: 'XAUUSD',
      pnl: 419.84,
      pnl_usd: 419.84,
      commission: -0.8,
      swap: 0,
      status: 'closed',
    };
    const brokerMap: Record<string, ActivePosition> = {
      '515': {
        id: 515,
        symbol: 'XAUUSD',
        side: 'sell',
        entry: 4604.85,
        sl: 4613.37,
        tp: 4468.53,
        size: 0.08,
        broker_order_id: '89146771',
        current_price: 4464.25,
        live_pnl: 1126.76,
        live_pnl_pct: 2.25,
        hold_duration_seconds: 3600,
        created_at: closedSignal.created_at,
        zone_type: null,
        entry_model: null,
        rr_ratio: null,
        is_stale: false,
        broker_exists: false,
      },
    };

    act(() => {
      root.render(<SignalTable signals={[closedSignal]} brokerMap={brokerMap} />);
    });

    expect(container.textContent).toContain('420.64');
    expect(container.textContent).not.toContain('1126.76');
  });

  it('uses realized DB PnL when a broker-synced signal has close data but stale open status', () => {
    const closedSignal: TradingSignal = {
      ...signals[0],
      id: '516',
      symbol: 'XAUUSD',
      pnl: 419.84,
      pnl_usd: 419.84,
      commission: -0.8,
      swap: 0,
      status: 'executed',
      closed_at: '2026-04-16T13:00:00.000Z',
      exit_price: 4468.53,
    };
    const brokerMap: Record<string, ActivePosition> = {
      '516': {
        id: 516,
        symbol: 'XAUUSD',
        side: 'sell',
        entry: 4604.85,
        sl: 4613.37,
        tp: 4468.53,
        size: 0.08,
        broker_order_id: '89146771',
        current_price: 4464.25,
        live_pnl: 1126.76,
        live_pnl_pct: 2.25,
        hold_duration_seconds: 3600,
        created_at: closedSignal.created_at,
        zone_type: null,
        entry_model: null,
        rr_ratio: null,
        is_stale: false,
        broker_exists: false,
      },
    };

    act(() => {
      root.render(<SignalTable signals={[closedSignal]} brokerMap={brokerMap} />);
    });

    expect(container.textContent).toContain('420.64');
    expect(container.textContent).not.toContain('1126.76');
  });

  it('shows spread-aware risk in latest signals', () => {
    const signal: TradingSignal = {
      ...signals[0],
      id: 'risk-sig',
      symbol: 'USDJPY',
      entry: 156.404,
      sl: 156.503,
      size: 0.4,
      risk_usd: 30.44,
      spread_pips: 1.2,
      effective_sl_pips: 11.9,
      pip_value_per_lot: 6.3937,
      status: 'open',
    };

    act(() => {
      root.render(<SignalTable signals={[signal]} />);
    });

    expect(container.textContent).toContain('Risk');
    expect(container.textContent).toContain('$30.44');
  });

  it('renders trading permission statuses as compact table badges', () => {
    const blockedSignal: TradingSignal = {
      ...signals[0],
      id: 'permission-sig',
      status: 'trading_permission_denied' as TradingSignal['status'],
    };
    const allowedSignal: TradingSignal = {
      ...signals[1],
      id: 'allowed-permission-sig',
      status: 'trading_permission_allowed' as TradingSignal['status'],
    };

    act(() => {
      root.render(<SignalTable signals={[blockedSignal, allowedSignal]} />);
    });

    expect(container.textContent).toContain('NO TRADE');
    expect(container.textContent).toContain('NO ENTRY');
    expect(container.textContent).not.toContain('TRADING_PERMISSION_DENIED');
    expect(container.textContent).not.toContain('TRADING_PERMISSION_ALLOWED');
  });
});

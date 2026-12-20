import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SyntheticDashboard } from '../dashboard';

describe('Evaluation & Risk view', () => {
  let root: Root;
  let view: HTMLDivElement;

  function click(name: string) {
    const control = [...view.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') ?? b.textContent) === name);
    if (!control) throw new Error(`Missing ${name}`);
    act(() => control.click());
  }

  function choose(value: string) {
    const select = view.querySelector('select')!;
    act(() => {
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  function fact(term: string, section = view as HTMLElement) {
    const item = [...section.querySelectorAll('dt')].find(el => el.textContent === term);
    return item?.nextElementSibling?.textContent;
  }

  const status = () => view.querySelector('[role="status"]')?.textContent;
  const daily = () => view.querySelector<HTMLElement>('[aria-label="Daily loss"]')!;
  const overall = () => view.querySelector<HTMLElement>('[aria-label="Overall loss"]')!;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    view = document.createElement('div');
    document.body.append(view);
    root = createRoot(view);
    act(() => root.render(<SyntheticDashboard />));
  });

  afterEach(() => {
    act(() => root.unmount());
    view.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps both first breaches visible with positive current headroom and rewinds without future evidence', () => {
    click('Evaluation & Risk');
    expect(view.querySelector('header')?.textContent).not.toContain('EUR/USD');
    expect(status()).toContain('Daily and overall breaches recorded');
    expect(fact('Headroom', daily())).toBe('+$700.00');
    expect(fact('Headroom', overall())).toBe('+$800.00');
    expect(fact('First observed breach', daily())).toContain('15 Jan 12:00');
    expect(fact('First observed breach', overall())).toContain('15 Jan 18:00');
    click('Previous mark');
    expect(fact('Baseline', daily())).toBe('$49,100.00');
    expect(fact('Loss consumed', daily())).toBe('$0.00');
    expect(fact('Headroom', overall())).toBe('+$1,100.00');
    click('Inspect 15 Jan 06:00 UTC');
    expect(fact('Equity')).toBe('$49,000.00');
    expect(fact('Headroom', daily())).toBe('$0.00');
    expect(status()).toContain('At limit');
    expect(view.querySelectorAll('[aria-label="Account marks"] tbody tr')).toHaveLength(2);
    expect(view.textContent).not.toMatch(/15 Jan 12:00|16 Jan|47,999/);
    click('Next mark');
    expect(status()).toContain('Daily breach recorded');
    expect(fact('Headroom', daily())).toBe('−$0.01');
    click('Latest mark');
    expect(status()).toContain('Daily and overall breaches recorded');
  });

  it('separates booked and unbooked costs while showing realized and unrealized amounts', () => {
    click('Evaluation & Risk');
    choose('booked');
    expect(fact('Balance')).toBe('$49,300.00');
    expect(fact('Realized P&L')).toBe('−$700.00');
    expect(fact('Floating P&L')).toBe('−$300.00');
    expect(fact('Booked costs')).toBe('$100.00');
    expect(fact('Unbooked costs')).toBe('$0.00');
    expect(fact('Equity')).toBe('$49,000.00');
    click('Previous mark');
    expect(fact('Booked costs')).toBe('$0.00');
    expect(fact('Unbooked costs')).toBe('$100.00');
    expect(fact('Equity')).toBe('$49,000.00');
    choose('exposure');
    expect(fact('Realized P&L')).toBe('+$300.00');
    expect(fact('Headroom', daily())).toBe('−$25.00');
  });

  it('never calls missing history safe or converts unknown evidence into a zero', () => {
    click('Evaluation & Risk');
    for (const id of ['valuation', 'cost', 'order', 'gap', 'reset']) {
      choose(id);
      expect(status()).toContain('Insufficient evidence');
      expect(view.textContent).not.toMatch(/breaches recorded|\bpass(ed)?\b|safe to trade|47,999/iu);
      if (id !== 'gap') expect(fact('Headroom', daily())).toBe('Unavailable');
    }
    expect(fact('Headroom', overall())).toBe('+$1,100.00');
    choose('valuation');
    expect(fact('Floating P&L')).toBe('Unavailable');
    expect(fact('Equity')).toBe('Unavailable');
    expect(fact('Realized P&L')).toBe('−$600.00');
  });

  it('isolates all three views without network calls or polling', () => {
    const connect = vi.fn(() => { throw new Error('Unexpected connection'); });
    for (const key of ['fetch', 'WebSocket', 'XMLHttpRequest', 'EventSource']) vi.stubGlobal(key, connect);
    const timer = vi.spyOn(globalThis, 'setInterval');
    click('V3 zone inspector');
    expect(view.textContent).toContain('Long observation');
    click('Evaluation & Risk');
    choose('reset');
    expect(view.textContent).not.toMatch(/EUR\/USD|DIR_CLOSE|1\.08578|simulated fill|broker|\blive\b/i);
    click('Signal examples');
    expect(view.querySelectorAll('[data-signal-id]')).toHaveLength(2);
    expect(view.textContent).not.toContain('$50,000');
    click('Evaluation & Risk');
    expect(fact('Equity')).toBe('$48,800.00');
    expect(connect).not.toHaveBeenCalled();
    expect(timer).not.toHaveBeenCalled();
  });
});

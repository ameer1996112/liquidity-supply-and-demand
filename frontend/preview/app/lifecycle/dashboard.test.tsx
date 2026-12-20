import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SyntheticDashboard } from '../dashboard';

describe('Trade lifecycle view', () => {
  let view: HTMLDivElement;
  let root: Root;
  const fetch = vi.fn().mockRejectedValue(new Error('Unexpected network request'));

  const button = (name: string) => {
    const found = Array.from(view.querySelectorAll('button'))
      .find(item => item.getAttribute('aria-label') === name || item.textContent === name);
    if (!found) throw new Error(`Missing button: ${name}`);
    return found;
  };
  const click = (name: string) => act(() => button(name).click());
  const choose = (value: string) => act(() => {
    const select = view.querySelector('select')!;
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const region = (name: string) => view.querySelector(`[aria-label="${name}"]`)!;
  const fact = (scope: string, label: string) => Array.from(region(scope).querySelectorAll('dt'))
    .find(item => item.textContent === label)?.nextElementSibling?.textContent;
  const account = (label: string) => fact('Account at this step', label);
  const status = () => view.querySelector('[role="status"]')!;
  const rows = () => region('Lifecycle events').querySelectorAll('tbody tr');

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('fetch', fetch);
    view = document.createElement('div');
    document.body.append(view);
    root = createRoot(view);
    act(() => root.render(<SyntheticDashboard />));
    click('Trade lifecycle');
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    view.remove();
  });

  it('connects the decision to the final loss and headroom', () => {
    expect(view.querySelector('header')?.textContent).toContain('$50,000.00');
    expect(account('Equity')).toBe('$49,970.00');
    expect(account('Realized P&L')).toBe('−$30.00');
    expect(account('Planned loss')).toBe('$25.00');
    expect(fact('Daily loss', 'Headroom')).toBe('+$970.00');
    expect(fact('Overall loss', 'Headroom')).toBe('+$1,970.00');
    expect(fact('Costs and result', 'Loss beyond plan')).toBe('$5.00');
    expect(region('Signal decisions').textContent).toContain('synthetic-lifecycle-rejected · No fill');
    expect(status().getAttribute('data-state')).toBe('over-plan');
    expect(rows()).toHaveLength(6);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rewinds to the floating mark without any exit evidence', () => {
    click('Previous step');
    expect(account('Equity')).toBe('$49,985.00');
    expect(account('Floating P&L')).toBe('−$11.00');
    expect(account('Planned loss')).toBe('$25.00');
    expect(rows()).toHaveLength(5);
    expect(view.textContent).not.toMatch(/1\.08260|10:15:00|49,970/);
    click('Previous step');
    expect(account('Equity')).toBe('Unavailable');
    expect(view.textContent).not.toMatch(/1\.08410|49,985/);
    click('Inspect step 1');
    expect(account('Planned loss')).toBe('Unavailable');
    expect(view.textContent).not.toMatch(/synthetic-lifecycle-accepted|1\.08520/);
    click('Latest step');
    expect(account('Equity')).toBe('$49,970.00');
  });

  it('shows a refused fill with no position', () => {
    choose('rejected');
    expect(status().textContent).toContain('Fill claims a rejected signal');
    expect(fact('Position', 'State')).toBe('No position');
    expect(region('Entry fill').textContent).toContain('No entry fill recorded.');
    expect(account('Equity')).toBe('$50,000.00');
    expect(rows()).toHaveLength(3);
  });

  it('keeps missing exit cost unavailable', () => {
    choose('cost');
    expect(account('Balance')).toBe('Unavailable');
    expect(account('Equity')).toBe('Unavailable');
    expect(account('Realized P&L')).toBe('Unavailable');
    expect(fact('Overall loss', 'Headroom')).toBe('Unavailable');
    expect(fact('Exit fill', 'Commission')).toBe('Unavailable');
  });
});

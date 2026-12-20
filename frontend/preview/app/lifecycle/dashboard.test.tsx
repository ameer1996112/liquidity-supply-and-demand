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
    expect(view.querySelector('.lifecycle-run')?.textContent).toBe('Run ID synthetic-eurusd-lifecycle.v2.a');
    expect(account('Equity')).toBe('$49,970.00');
    expect(account('Realized P&L')).toBe('−$30.00');
    expect(account('Planned loss')).toBe('$25.00');
    expect([fact('Planned risk', 'Planned gross loss'), fact('Planned risk', 'Planned costs'), fact('Planned risk', 'Planned total')])
      .toEqual(['$20.00', '$5.00', '$25.00']);
    expect(['Realized gross loss', 'Realized costs', 'Realized total loss', 'Loss beyond plan']
      .map(label => fact('Costs and result', label))).toEqual(['$25.00', '$5.00', '$30.00', '$5.00']);
    expect(fact('Daily loss', 'Headroom')).toBe('+$970.00');
    expect(fact('Overall loss', 'Headroom')).toBe('+$1,970.00');
    expect(fact('Exit fill', 'Closes fill')).toBe('synthetic-lifecycle-entry');
    expect(fact('Breach history', 'Breach history completeness')).toBe('No gap recorded');
    expect(region('Valuation quote').textContent).toContain('No exit-side quote values this step.');
    expect(region('Signal decisions').textContent).toContain('synthetic-lifecycle-rejected · No fill');
    expect(status().getAttribute('data-state')).toBe('over-plan');
    expect(rows()).toHaveLength(6);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('shows the linked quote at the mark, without any exit evidence', () => {
    click('Previous step');
    expect(account('Equity')).toBe('$49,985.00');
    expect(account('Balance')).toBe('$49,997.50');
    expect(account('Floating P&L')).toBe('−$10.00');
    expect(fact('Valuation quote', 'Exit-side bid')).toBe('1.08420');
    expect(fact('Valuation quote', 'Mark ID')).toBe('synthetic-lifecycle-mark');
    expect(fact('Valuation quote', 'Values fill')).toBe('synthetic-lifecycle-entry');
    expect(fact('Entry fill', 'Fill ID')).toBe('synthetic-lifecycle-entry');
    expect(rows()).toHaveLength(5);
    expect(view.innerHTML).not.toMatch(/1\.08270|10:15:00|49,970|synthetic-lifecycle-exit|beyond planned/);
    click('Previous step');
    expect(account('Equity')).toBe('Unavailable');
    expect(view.innerHTML).not.toMatch(/1\.08420|49,985|synthetic-lifecycle-mark/);
    click('Latest step');
    expect(account('Equity')).toBe('$49,970.00');
  });

  it.each(['a', 'b', 'c', 'd'])('gives nothing away at the first step of run %s', key => {
    choose(key);
    click('Inspect step 1');
    expect(account('Planned loss')).toBe('Unavailable');
    expect(view.querySelector('.eval-nav')?.textContent).toContain('Step 1');
    expect(view.querySelector('.eval-nav')?.textContent).not.toContain('/');
    expect(Array.from(view.querySelectorAll('option'), option => option.textContent))
      .toEqual(['Run A', 'Run B', 'Run C', 'Run D']);
    // The assumptions text is the same at every step and in every run.
    const page = view.querySelector('.evaluation')!.cloneNode(true) as Element;
    page.querySelector('details')!.remove();
    expect(page.textContent).not.toMatch(
      /synthetic-lifecycle-(?!opening)|rejected|refused|insufficient|unknown|stopped|beyond planned|1\.08|49,9/i,
    );
  });

  it('shows a refused fill with no position and no headroom', () => {
    choose('b');
    expect(status().textContent).toContain('Fill claims a rejected signal');
    expect(fact('Position', 'State')).toBe('No position');
    expect(region('Entry fill').textContent).toContain('No entry fill recorded.');
    expect(account('Equity')).toBe('$50,000.00');
    expect(fact('Daily loss', 'Headroom')).toBe('Unavailable');
    expect(fact('Overall loss', 'Headroom')).toBe('Unavailable');
    expect(region('Daily loss').textContent).toContain('First observed breachUnknown');
    expect(fact('Breach history', 'Breach history completeness')).toBe('Unknown');
    expect(rows()).toHaveLength(3);
    click('Previous step');
    expect(fact('Daily loss', 'Headroom')).toBe('+$1,000.00');
    expect(fact('Breach history', 'Breach history completeness')).toBe('No gap recorded');
  });

  it('keeps missing evidence unavailable', () => {
    choose('c');
    click('Inspect step 5');
    expect(fact('Valuation quote', 'Exit-side bid')).toBe('Unavailable');
    expect(account('Equity')).toBe('Unavailable');
    choose('d');
    expect(account('Balance')).toBe('Unavailable');
    expect(account('Equity')).toBe('Unavailable');
    expect(account('Realized P&L')).toBe('Unavailable');
    expect(fact('Costs and result', 'Realized total loss')).toBe('Unavailable');
    expect(fact('Overall loss', 'Headroom')).toBe('Unavailable');
    expect(fact('Exit fill', 'Commission')).toBe('Unavailable');
  });
});

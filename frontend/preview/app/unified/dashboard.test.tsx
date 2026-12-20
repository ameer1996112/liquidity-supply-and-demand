import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SyntheticDashboard } from '../dashboard';

describe('Strategy replay view', () => {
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
  const decision = (label: string) => fact('Decision at this step', label);
  const account = (label: string) => fact('Account at this step', label);
  const panel = () => region('Strategy replay');
  const candles = () => panel().querySelectorAll('[data-candle]').length;
  const levels = () => Array.from(panel().querySelectorAll('[data-level]'), item => item.getAttribute('data-level'));
  const rows = () => region('Decision journal').querySelectorAll('tbody tr').length;
  const latest = () => click('Latest candle');

  /** One closed candle, with no later signal, fill or P&L anywhere in the view. */
  const expectStart = () => {
    expect(panel().querySelector('.eval-nav')?.textContent).toContain('08:05:00 UTCCandle 1');
    expect(candles()).toBe(1);
    expect(levels()).toEqual([]);
    expect(panel().querySelector('[data-zone]')).toBeNull();
    expect(rows()).toBe(1);
    expect([decision('Hypothetical entry'), decision('Hypothetical exit')]).toEqual(['No fill', 'No fill']);
    expect([account('Equity'), account('Floating P&L'), account('Realized P&L'), account('Planned loss')])
      .toEqual(['$50,000.00', '$0.00', '$0.00', 'Unavailable']);
    expect(panel().textContent).not.toMatch(
      /Buy accepted|Sell rejected|fill refused|synthetic-replay-(?!opening)|Long observation|Short observation|Zone formation|49,9/,
    );
    expect([button('First candle').disabled, button('Previous candle').disabled, button('Next candle').disabled])
      .toEqual([true, true, false]);
  };
  const mount = () => {
    root = createRoot(view);
    act(() => root.render(<SyntheticDashboard />));
    click('Strategy replay');
  };

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('fetch', fetch);
    view = document.createElement('div');
    document.body.append(view);
    mount();
  });

  afterEach(() => {
    act(() => root.unmount());
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    view.remove();
  });

  const download = () => {
    const link = panel().querySelector<HTMLAnchorElement>('a[download]')!;
    const href = link.getAttribute('href')!;
    expect(href.startsWith('data:application/json;charset=utf-8,')).toBe(true);
    return { name: link.download, body: decodeURIComponent(href.slice(href.indexOf(',') + 1)) };
  };

  it('offers the report of the selected candle only', () => {
    const first = download();
    expect(first.name).toBe('synthetic-eurusd-replay.v1.a-candle-1.json');
    expect(JSON.parse(first.body)).toMatchObject({ selectedCandle: { number: 1 }, decisions: [], hypotheticalFills: [] });
    latest();
    const last = download();
    expect(last.name).toBe('synthetic-eurusd-replay.v1.a-candle-15.json');
    expect(JSON.parse(last.body).account.equityCents).toBe(4_998_000);
    click('Previous candle');
    expect(JSON.parse(download().body).account.equityCents).toBe(4_999_000);
    expect(download().body).not.toMatch(/1\.08428|replay-exit/);
    click('First candle');
    expect(download()).toEqual(first);
    latest();
    expect(download()).toEqual(last);
  });

  it('names and fills the report for the selected run', () => {
    choose('h');
    latest();
    expect(download().name).toBe('synthetic-eurusd-replay.v1.h-candle-13.json');
    expect(JSON.parse(download().body)).toMatchObject({ position: 'none', hypotheticalFills: [] });
  });

  it('opens on the first closed candle and again after a reload', () => {
    expectStart();
    latest();
    act(() => root.unmount());
    mount();
    expectStart();
  });

  it('returns to the first candle after leaving the view', () => {
    latest();
    click('Signal examples');
    click('Strategy replay');
    expectStart();
  });

  it.each(['b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'])('selecting run %s from a late candle starts at its first', key => {
    latest();
    choose(key);
    expectStart();
    latest();
    choose('a');
    expectStart();
  });

  it('shows the acceptance result with its chart levels', () => {
    latest();
    expect(panel().querySelector('.lifecycle-run')?.textContent).toBe('Run ID synthetic-eurusd-replay.v1.a');
    expect(candles()).toBe(15);
    expect(levels()).toEqual(['stop', 'target', 'entry', 'exit']);
    expect([decision('Hypothetical entry'), decision('Conditional stop'), decision('Hypothetical exit')])
      .toEqual(['1.08578', '1.08478', '1.08428']);
    expect([account('Equity'), account('Realized P&L'), account('Planned loss')]).toEqual(['$49,980.00', '−$20.00', '$15.00']);
    expect([fact('Daily loss', 'Headroom'), fact('Overall loss', 'Headroom')]).toEqual(['+$980.00', '+$1,980.00']);
  });

  it('replays candle by candle without later prices', () => {
    latest();
    click('Previous candle');
    expect([account('Equity'), account('Floating P&L')]).toEqual(['$49,990.00', '−$5.00']);
    expect(panel().textContent).not.toMatch(/1\.08428|49,980|replay-exit/);
    click('Previous candle');
    expect(decision('Hypothetical entry')).toBe('No fill');
    expect(levels()).toEqual(['stop', 'target']);
    expect(panel().textContent).not.toMatch(/1\.08528|49,990|replay-entry/);
    click('Previous candle');
    expect(levels()).toEqual([]);
    expect(panel().textContent).not.toMatch(/1\.08478|accepted-buy|Buy accepted/);
    click('First candle');
    expect(candles()).toBe(1);
    expect(panel().querySelector('[data-zone]')).toBeNull();
    expect(button('Previous candle').disabled).toBe(true);
  });

  it('rewinds to exactly what was shown before', () => {
    click('First candle');
    for (let count = 1; count < 9; count++) click('Next candle');
    const first = panel().innerHTML;
    click('Latest candle');
    act(() => (panel().querySelector('[data-select="9"]') as SVGElement)
      .dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(candles()).toBe(9);
    expect(panel().innerHTML).toBe(first);
  });

  it('moves the replay from a journal row', () => {
    latest();
    click('Inspect candle 13: Buy accepted');
    expect(candles()).toBe(13);
    expect(account('Equity')).toBe('$50,000.00');
  });

  it('shows the whole short trade, from signal to loss room', () => {
    choose('i');
    latest();
    expect(candles()).toBe(15);
    expect(levels()).toEqual(['stop', 'target', 'entry', 'exit']);
    expect([decision('Direction'), decision('Hypothetical entry'), decision('Conditional stop'), decision('Hypothetical exit')])
      .toEqual(['Short', '1.08454', '1.08554', '1.08604']);
    expect(region('Signal decisions').textContent).toContain('Sell accepted');
    expect(region('Signal decisions').textContent).toContain('Buy rejected');
    expect(fact('Position', 'State')).toBe('Closed');
    expect([fact('Entry fill', 'Side'), fact('Exit fill', 'Side')])
      .toEqual(['Sell to open · at bid', 'Buy to close · at ask']);
    expect([fact('Costs and result', 'Realized gross loss'), fact('Costs and result', 'Realized costs')])
      .toEqual(['$15.00', '$5.00']);
    expect([account('Planned loss'), fact('Costs and result', 'Realized total loss'), fact('Costs and result', 'Loss beyond plan')])
      .toEqual(['$15.00', '$20.00', '$5.00']);
    expect([account('Equity'), account('Realized P&L')]).toEqual(['$49,980.00', '−$20.00']);
    expect([fact('Daily loss', 'Headroom'), fact('Overall loss', 'Headroom')]).toEqual(['+$980.00', '+$1,980.00']);
    expect(JSON.parse(download().body)).toMatchObject({ direction: 'short', account: { equityCents: 4_998_000 } });
  });

  it('values the open short at the ask without the later exit', () => {
    choose('i');
    latest();
    click('Previous candle');
    expect([account('Equity'), account('Floating P&L')]).toEqual(['$50,005.00', '+$10.00']);
    expect([fact('Position', 'State'), fact('Valuation quote', 'Exit-side ask')]).toEqual(['Open short', '1.08354']);
    expect(panel().textContent).not.toMatch(/1\.08604|49,980|replay-short-exit|Exit-side bid/);
    click('Previous candle');
    expect([decision('Direction'), decision('Hypothetical entry')]).toEqual(['Short', 'No fill']);
    click('Previous candle');
    expect(decision('Direction')).toBe('Unavailable');
    expect(panel().textContent).not.toMatch(/1\.08554|accepted-sell|Sell accepted/);
  });

  it.each(['b', 'f', 'g', 'h'])('run %s shows no fill', key => {
    choose(key);
    latest();
    expect(decision('Hypothetical entry')).toBe('No fill');
    expect(region('Entry fill').textContent).toContain('No entry fill recorded.');
  });

  it('keeps the geometry exception flat through the whole run', () => {
    choose('h');
    for (let count = 1; count <= 13; count++) {
      if (count > 1) click('Next candle');
      expect([decision('Hypothetical entry'), account('Balance'), levels().length]).toEqual(['No fill', '$50,000.00', 0]);
      expect(fact('Position', 'State')).toBe('No position');
    }
    expect(panel().querySelector('h3[data-state="geometry"]')?.textContent).toBe('Geometry exception');
    expect(region('Decision journal').textContent).toContain('strict entry did not qualify');
  });

  it.each([['c', 'Unavailable'], ['d', 'Unavailable'], ['e', 'Unavailable']])('run %s withholds equity and room', (key, missing) => {
    choose(key);
    latest();
    expect([account('Equity'), fact('Daily loss', 'Headroom'), fact('Overall loss', 'Headroom')]).toEqual([missing, missing, missing]);
  });
});

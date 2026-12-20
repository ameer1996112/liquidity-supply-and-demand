import { useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { clock, price, scenarios, type Candle, type Scenario } from './cases';
import { ZoneChart } from './chart';
import { replay, type Frame, type State } from './lifecycle';

const decisions: Record<Exclude<State, 'observed'>, [string, string]> = {
  forming: ['Awaiting confirmation', 'No zone has a confirmed close beyond its origin yet.'],
  fresh: ['Zone confirmed', 'The departure closed beyond the origin. No qualifying liquidity pivot is known yet.'],
  pivot: ['Pivot confirmed', 'Two later candles confirm the pivot. The opposite leg’s anchor has yet to break.'],
  broken: ['Anchor broken', 'Price crossed the anchor. A later candle must sweep the pivot level.'],
  unordered: ['Order unresolved', 'The break and sweep share a candle. This sequence cannot arm the zone.'],
  armed: ['Awaiting first touch', 'The anchor broke before the sweep. The zone is still fresh.'],
  tapped: ['Awaiting directional close', 'The first touch held. A directional close outside the zone is still required.'],
  rejected: ['Touch rejected', 'The first touch came before an ordered break and sweep. The setup cannot qualify later.'],
  'invalid-wick': ['Zone invalidated', 'The wick crossed the far edge of the zone. A recovering close cannot restore it.'],
  'invalid-close': ['Zone invalidated', 'The candle closed on or inside the near edge of the zone. The return fails.'],
  'expired-route': ['Route expired', 'An opposing zone in front was tapped before the target zone.'],
  'ambiguous-route': ['Route ambiguous', 'Both opposing zones were tapped on this candle. Their order is unknown.'],
  'ambiguous-break': ['Break order ambiguous', 'The anchor break and sweep share a candle. The open cannot establish their order.'],
  'ambiguous-touch': ['Touch order ambiguous', 'Sweep and touch share a candle. Its open does not establish which came first.'],
  geometry: ['Geometry exception', 'The open establishes sweep before touch for the setup. Both events share a candle, so the stricter entry rule fails.'],
  distance: ['Distance check failed', 'The pivot fits the half-tick observation allowance but exceeds the strict entry distance.'],
};

export function explain({ state, plan, exit }: Frame): [string, string] {
  if (exit?.kind === 'ambiguous') return ['Exit order ambiguous', 'The candle spans both conditional levels. Five-minute prices cannot establish which came first.'];
  if (state !== 'observed') return decisions[state];
  return plan?.side === 'long'
    ? ['Long observation', 'After the break and sweep, the first touch held. A bullish candle closed above demand.']
    : ['Short observation', 'After the break and sweep, the first touch held. A bearish candle closed below supply.'];
}

function Decision({ frame, bars }: { frame: Frame; bars: readonly Candle[] }) {
  const { zone, liquidity, plan, observed, exit } = frame;
  const [title, reason] = explain(frame);
  const crossing = !exit ? 'None observed' : exit.kind === 'ambiguous' ? 'Both levels' : exit.kind === 'stop' ? 'Stop' : 'Target';
  const side = zone?.side === 'demand' ? 'Demand' : 'Supply';
  const status = !zone ? 'Unavailable' : zone.invalid ? 'Invalidated' : zone.tap === null ? 'Fresh' : 'Tapped';
  return (
    <aside className='glow-card v3-decision' aria-labelledby='v3-decision'>
      <div className='to-panel-header'>
        <h2 id='v3-decision' className='panel-label'>Decision</h2>
        <span className='font-mono text-xs'>DIR_CLOSE</span>
      </div>
      <div className='v3-reason' aria-live='polite' aria-atomic='true'>
        <h3 data-state={frame.state} data-side={exit ? undefined : plan?.side}>{title}</h3>
        <p>{reason}</p>
      </div>
      <dl>
        <dt>Standard zone</dt><dd>{zone ? `${side} · ${zone.formation}` : 'Unavailable'}</dd>
        <dt>Zone at decision</dt><dd>{status}</dd>
        <dt>Bounds</dt><dd>{zone ? `${price(zone.bottom)} – ${price(zone.top)}` : 'Unavailable'}</dd>
        <dt>Origin open</dt><dd>{zone ? clock(zone.origin) : 'Unavailable'}</dd>
        <dt>Confirmed at</dt><dd>{zone ? clock(zone.confirmed + 1) : 'Unavailable'}</dd>
        <dt>Pivot known at</dt><dd>{liquidity ? clock(liquidity.known + 1) : 'Unavailable'}</dd>
      </dl>
      <dl>
        <dt>Directional close</dt><dd>{observed === null ? 'Unavailable' : price(bars[observed].close)}</dd>
        <dt>Conditional stop</dt><dd>{plan ? price(plan.stop) : 'Unavailable'}</dd>
        <dt>Conditional target</dt><dd>{plan ? price(plan.target) : 'Unavailable'}</dd>
        <dt>Level contact</dt><dd>{plan ? crossing : 'Unavailable'}</dd>
        <dt>Fill</dt><dd>Unavailable</dd>
      </dl>
      <p className='v3-note'>USD per EUR · UTC. Observations only. No order selection, fill or position evidence.</p>
    </aside>
  );
}

export function ZoneInspector() {
  const [scenario, setScenario] = useState<Scenario>('demand');
  const [count, setCount] = useState(scenarios.demand.bars.length);
  const { bars } = scenarios[scenario];
  const prefix = bars.slice(0, count);
  const frame = replay(prefix).at(-1)!;

  function choose(id: Scenario) {
    setScenario(id);
    setCount(scenarios[id].bars.length);
  }

  return (
    <section className='v3-inspector' aria-label='V3 zone inspector'>
      <div className='v3-grid'>
        <div className='glow-card v3-replay'>
          <div className='to-panel-header'>
            <h2 className='panel-label v3-title'>
              <span>Zone replay</span>
              <span data-side={frame.exit ? undefined : frame.plan?.side}>{explain(frame)[0]}</span>
            </h2>
            <label className='v3-select'>
              <span className='sr-only'>Synthetic case</span>
              <select value={scenario} onChange={event => choose(event.target.value as Scenario)}>
                {Object.entries(scenarios).map(([id, { name }]) => <option key={id} value={id}>{name}</option>)}
              </select>
              <ChevronDown aria-hidden='true' size={15} />
            </label>
          </div>
          <ZoneChart bars={prefix} frame={frame} />
          <div className='v3-controls'>
            <button type='button' aria-label='First candle' disabled={count === 1} onClick={() => setCount(1)}><ChevronsLeft /></button>
            <button type='button' aria-label='Previous candle' disabled={count === 1} onClick={() => setCount(count - 1)}><ChevronLeft /></button>
            <input type='range' min={1} max={bars.length} value={count} aria-label='Closed candles'
              aria-valuetext={`Bar ${count} of ${bars.length} closed at ${clock(count)} UTC`}
              onChange={event => setCount(event.target.valueAsNumber)} />
            <output>{count} / {bars.length}</output>
            <button type='button' aria-label='Next candle' disabled={count === bars.length} onClick={() => setCount(count + 1)}><ChevronRight /></button>
            <button type='button' aria-label='Latest candle' disabled={count === bars.length} onClick={() => setCount(bars.length)}><ChevronsRight /></button>
          </div>
        </div>
        <Decision frame={frame} bars={bars} />
      </div>
      <details className='glow-card v3-source'>
        <summary>
          <span>Repository V3 · 398d054</span>
          <span>Owner comparison blocked</span>
          <ChevronDown size={16} aria-hidden='true' />
        </summary>
        <p>These synthetic candles start at 08:00 UTC with empty history. Letters identify events, without assuming any order within one candle. A pivot appears only after two later candles close. A dash means there is no evidence of that event.</p>
        <p>Only the first standard zone and its directional close are inspected. Tick order, other entry models and selection are unavailable. The 100-tick stop and 200-tick target are conditional. Level contact uses the entire candle, including the observation candle, and cannot establish execution.</p>
        <p>See SND_RD_5M_V3_RELEASE.pine in scripts/pinescript. Formation uses lines 506–605, liquidity 1195–1276 and 1439–1594, order 1678–1738 and 2168–2200, observations 2996–3013 and exits 3438–3465. The separate owner source is unavailable for comparison.</p>
      </details>
    </section>
  );
}

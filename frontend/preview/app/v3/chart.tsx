import { useState } from 'react';
import { clock, price, type Candle } from './cases';
import type { Frame } from './lifecycle';

function milestones({ zone, liquidity }: Frame) {
  return [
    { label: 'Origin', index: zone?.origin },
    { label: 'Confirm', index: zone?.confirmed },
    { label: 'Pivot', index: liquidity?.pivot },
    { label: 'Break', index: liquidity?.broken },
    { label: 'Sweep', index: liquidity?.swept },
    { label: 'Touch', index: zone?.tap },
  ];
}

// Coordinates and axis ticks are derived solely from the selected prefix.
// Percentages let the plot resize without distorting text or marker circles.
/** A horizontal price level, drawn from the candle at which it became known. */
export type Level = Readonly<{ id: string; tag: string; value: number; from: number; color: string }>;

export function ZoneChart({ bars, frame, levels = [], onSelect }: {
  bars: readonly Candle[];
  frame: Frame;
  levels?: readonly Level[];
  /** Makes candles inspectable by pointer: hover shows prices, click selects. */
  onSelect?: (index: number) => void;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const { zone, liquidity } = frame;
  const events = milestones(frame);
  const last = bars.length - 1;
  const candle = bars[last];
  const shown = hover !== null && hover <= last ? hover : last;
  const slots = Math.max(6, bars.length);
  const low = Math.min(...bars.map(b => b.low), ...levels.map(level => level.value));
  const high = Math.max(...bars.map(b => b.high), ...levels.map(level => level.value));
  const range = Math.max(1, high - low);
  const step = [10, 20, 25, 50, 100, 200].find(s => range <= 6 * s) ?? 500;
  const ticks = [];
  for (let tick = Math.ceil(low / step) * step; tick <= high; tick += step) ticks.push(tick);
  const x = (index: number) => `${(index + 0.5) * 100 / slots}%`;
  const y = (value: number) => `${(high - value) * 100 / range}%`;
  const height = (span: number) => `${span * 100 / range}%`;
  const demand = zone?.side === 'demand';
  const tint = demand ? 'var(--to-long)' : 'var(--to-short)';

  return (
    <>
      <div className='v3-quotes'>
        <span>{clock(shown)}–{clock(shown + 1)} UTC</span>
        {(['open', 'high', 'low', 'close'] as const).map(field =>
          <span key={field}><abbr title={field}>{field[0].toUpperCase()}</abbr> {price(bars[shown][field])}</span>
        )}
      </div>
      <div className='v3-plot'>
        <svg width='100%' height='100%' role='img'
          aria-label={`EUR/USD, ${bars.length} synthetic five-minute candles through ${clock(last + 1)} UTC. ` +
            (zone ? `${zone.side} zone from ${price(zone.bottom)} to ${price(zone.top)} USD per EUR.` : 'No confirmed zone.')}>
          {ticks.map(tick => (
            <g key={tick}>
              <line x2='100%' y1={y(tick)} y2={y(tick)} stroke='var(--to-border)' />
              {Math.abs(tick - candle.close) > range * 0.11 &&
                <text x='100%' dx='8' y={y(tick)}>{price(tick)}</text>}
            </g>
          ))}
          {bars.map((_, i) => i % 3 === 0 && (
            <g key={i} className={i % 6 ? 'v3-minor' : undefined}>
              <line x1={x(i)} x2={x(i)} y2='100%' stroke='var(--to-border)' strokeDasharray='2 5' />
              <text x={x(i)} y='100%' dy='52' textAnchor='middle'>{clock(i)}</text>
            </g>
          ))}
          {zone && (
            <g data-zone={zone.side} stroke={tint}>
              <rect x={x(zone.origin - 0.5)} y={y(zone.top)} width={`${100 * (slots - zone.origin) / slots}%`}
                height={height(zone.top - zone.bottom)} fill={tint} fillOpacity='.13' strokeOpacity='.6' />
            </g>
          )}
          {liquidity && (
            <>
              <line x1={x(liquidity.anchorBar)} y1={y(liquidity.anchor)} x2={x(liquidity.broken ?? last)}
                y2={y(liquidity.anchor)} stroke='var(--to-warning)' strokeDasharray='6 4' />
              <line x1={x(liquidity.pivot)} y1={y(liquidity.level)} x2={x(liquidity.swept ?? last)}
                y2={y(liquidity.level)} stroke='var(--to-text-secondary)' strokeDasharray='3 3' />
            </>
          )}
          {bars.map((bar, i) => {
            const color = bar.close >= bar.open ? 'var(--to-long)' : 'var(--to-short)';
            return (
              <g key={i} data-candle={i + 1} stroke={color} fill={color}>
                <line x1={x(i)} x2={x(i)} y1={y(bar.high)} y2={y(bar.low)} strokeWidth='1.5' />
                <rect x={x(i - 0.24)} y={y(Math.max(bar.open, bar.close))}
                  width={`${48 / slots}%`} height={height(Math.abs(bar.close - bar.open))} rx='1' />
              </g>
            );
          })}
          <g className='v3-close'>
            <line x1={x(last)} x2='100%' y1={y(candle.close)} y2={y(candle.close)} stroke='var(--to-warning)' />
            <rect x='100%' y={y(candle.close)} transform='translate(0,-10)' width='62' height='20' rx='3' />
            <text x='100%' dx='8' y={y(candle.close)}>{price(candle.close)}</text>
          </g>
          {levels.map(level => (
            <g key={level.id} data-level={level.id} stroke={level.color}>
              <line x1={x(level.from)} x2='100%' y1={y(level.value)} y2={y(level.value)} strokeDasharray='8 3' />
              <text x={x(level.from)} dx='-4' y={y(level.value)} textAnchor='end' stroke='none' fill={level.color}>{level.tag}</text>
            </g>
          ))}
          {events.map(({ label, index }, i) => {
            if (index == null) return null;
            const below = demand === (i !== 1 && i !== 3);
            const offset = i === 5 && index === liquidity?.swept ? 34 : 14;
            const at = y(below ? bars[index].low : bars[index].high);
            return (
              <g className='v3-pin' key={label} transform={`translate(0,${below ? offset : -offset})`}>
                <circle cx={x(index)} cy={at} r='8' />
                <text x={x(index)} y={at} textAnchor='middle'>{label[0]}</text>
              </g>
            );
          })}
          {onSelect && bars.map((_, i) => (
            <rect key={i} data-select={i + 1} x={x(i - 0.5)} width={`${100 / slots}%`} height='100%' fill='transparent'
              style={{ cursor: 'pointer' }} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}
              onClick={() => { setHover(null); onSelect(i); }} />
          ))}
        </svg>
      </div>
      <div className='v3-key'>
        {zone && <span style={{ color: tint }}>{demand ? 'Demand' : 'Supply'} zone {price(zone.bottom)} – {price(zone.top)}</span>}
        {liquidity && <><span>Anchor {price(liquidity.anchor)}</span><span>Pivot {price(liquidity.level)}</span></>}
      </div>
      <ol className='v3-events' aria-label='Zone events by candle number'>
        {events.map(({ label, index }) => (
          <li key={label}>
            <span><b aria-hidden='true'>{label[0]}</b>{label}</span>
            <strong>{index == null ? <><span aria-hidden='true'>—</span><span className='sr-only'>Unavailable</span></> : `Bar ${index + 1}`}</strong>
          </li>
        ))}
      </ol>
    </>
  );
}

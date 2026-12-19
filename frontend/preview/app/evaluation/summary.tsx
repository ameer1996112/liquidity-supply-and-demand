import { AlertTriangle, Clock3, Info, ShieldAlert } from 'lucide-react';
import { opening, type Frame, type Loss } from './account';
import { money, stamp } from './format';

function assessment(frame: Frame) {
  const { daily, overall, status } = frame;
  if (status === 'breach') {
    if (daily.firstBreach && overall.firstBreach) return 'Daily and overall breaches recorded';
    return daily.firstBreach ? 'Daily breach recorded' : 'Overall breach recorded';
  }
  if (status === 'incomplete') return 'Insufficient evidence';
  if (status === 'at-limit') return 'At limit';
  return 'Above both floors';
}

function explanation(frame: Frame) {
  const { daily, overall, firstGap, status } = frame;
  if (firstGap) {
    return `${firstGap.reason} at ${stamp(firstGap.at)} UTC. History is incomplete from that slot.`;
  }
  if (daily.state === 'breach' && overall.state === 'breach') return 'Equity is below both loss floors.';
  if (daily.state === 'breach') return 'Equity is below the daily floor.';
  if (overall.state === 'breach') return 'Equity is below the overall floor.';
  if (status === 'breach') return 'Equity has recovered. Earlier breaches still count.';
  if (status === 'at-limit') return 'Zero headroom. One cent lower would breach the limit.';
  return 'No breach observed at the recorded marks.';
}

export function AccountSummary({ frame }: { frame: Frame }) {
  const Icon = frame.status === 'breach' ? ShieldAlert : frame.status === 'above' ? Info : AlertTriangle;
  const metrics = [
    ['Balance', money(frame.balance), 'After booked costs'],
    ['Equity', money(frame.equity), 'After all costs'],
    ['Realized P&L', money(frame.realized, true), 'Since opening'],
    ['Floating P&L', money(frame.floating, true), 'Unrealized now'],
    ['Booked costs', money(frame.booked), 'Included in balance'],
    ['Unbooked costs', money(frame.unbooked), 'Deducted from equity'],
  ];
  return (
    <div className='glow-card'>
      <div className='eval-status' role='status' data-state={frame.status}>
        <Icon size={18} aria-hidden='true' />
        <strong>{assessment(frame)}</strong>
        <span>{explanation(frame)}</span>
      </div>
      <dl className='eval-metrics'>
        {metrics.map(([label, value, context]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
            <dd className='eval-context'>{context}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

const stateNames = { above: 'Above floor', 'at-limit': 'At limit', breach: 'Below floor', unknown: 'Unknown' };

export function LossCard({ title, loss, incomplete }: { title: string; loss: Loss; incomplete: boolean }) {
  const { consumed, limit, headroom, firstBreach, state } = loss;
  return (
    <section aria-label={title} className='glow-card eval-limit' data-state={state}>
      <div className='eval-limit-title'>
        <h2 className='panel-label'>{title}</h2>
        <span>{stateNames[state]}</span>
      </div>
      <dl className='eval-room'>
        <div><dt>Headroom</dt><dd>{money(headroom, true)}</dd></div>
        <div><dt>Loss consumed</dt><dd>{money(consumed)}</dd></div>
        <div><dt>Limit</dt><dd>{money(limit)}</dd></div>
      </dl>
      <div className='eval-meter' aria-hidden='true'>
        {consumed !== null && <span style={{ width: `${Math.min(100, consumed * 100 / limit)}%` }} />}
      </div>
      <dl className='eval-bases'>
        <div><dt>Baseline</dt><dd>{money(loss.base)}</dd></div>
        <div><dt>Floor</dt><dd>{money(loss.floor)}</dd></div>
      </dl>
      <dl className='eval-first'>
        <dt><Clock3 size={13} aria-hidden='true' />First observed breach</dt>
        <dd data-breach={!!firstBreach}>
          {firstBreach ? (
            <><span>{stamp(firstBreach.at)} UTC</span> <span>{money(firstBreach.headroom)}</span></>
          ) : incomplete ? 'Unknown' : 'None observed'}
        </dd>
      </dl>
    </section>
  );
}

export function Assumptions({ frame }: { frame: Frame }) {
  return (
    <details className='glow-card eval-rules'>
      <summary>Calculation and hypothetical rules</summary>
      <p>One hypothetical USD account. Starting balance {money(opening)}. No deposits or withdrawals.
        Realized P&amp;L is the balance change since opening, net of booked costs.</p>
      <p>Equity = balance + signed floating P&amp;L − outstanding cost.
        {frame.equity !== null && <strong> {money(frame.balance)} + ({money(frame.floating, true)}) − {money(frame.unbooked)} = {money(frame.equity)}.</strong>}
        {' '}Booked costs are already in balance. Each mark replaces the previous cost estimate.</p>
      <p>The daily baseline is confirmed equity at 00:00 UTC. The overall baseline stays at the opening balance.
        Floor = baseline − limit. Headroom = equity − floor. Negative headroom is a breach. Exactly zero is at limit.
        Loss consumed is the amount below baseline, or zero if equity is higher. Gains can increase headroom beyond the limit.</p>
      <p>A reset or recovery never erases a recorded breach. Every six-hour slot needs its own evidence.
        No assessment covers extremes between marks. These examples are independent of signals and V3 candles.</p>
    </details>
  );
}

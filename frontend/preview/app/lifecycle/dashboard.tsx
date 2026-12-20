import { useState, type ReactNode } from 'react';
import { AlertTriangle, ChevronDown, ChevronLeft, ChevronRight, ChevronsRight, Info } from 'lucide-react';
import { money, stamp } from '../evaluation/format';
import { LossCard } from '../evaluation/summary';
import { lifecycles, type LifecycleCase } from './cases';
import { replay, type Frame, type LifecycleEvent } from './replay';

export const clock = (at: number) => new Date(at).toISOString().slice(11, 19);
export const quote = (value: number | null) => value === null ? 'Unavailable' : (value / 100_000).toFixed(5);
const size = (value: number | null) => value === null ? 'Unavailable' : `${value.toLocaleString('en-US')} EUR`;

export const eventNames: Record<LifecycleEvent['kind'], string> = {
  opening: 'Account opening', decision: 'Signal decision', entry: 'Entry fill', mark: 'Floating mark', exit: 'Exit fill',
};

/** The quote side that values and closes the position, with its price. */
function exitQuote({ direction, quote: valuation }: Frame) {
  const side = direction === 'short' ? 'ask' : 'bid';
  return { side, value: quote(valuation?.[side] ?? null) };
}

function eventName(frame: Frame) {
  const { event, refusal, quote: valuation } = frame;
  if (refusal) return `${eventNames[event.kind]} refused`;
  if (valuation) return `${eventNames.mark} · ${exitQuote(frame).side} ${exitQuote(frame).value}`;
  return event.kind === 'decision' ? `Signal ${event.outcome}` : eventNames[event.kind];
}

function assessment(frame: Frame) {
  const { firstRefusal, firstGap, position, beyondPlan, plannedLoss, realized, equity } = frame;
  if (firstRefusal) {
    return {
      state: 'incomplete', title: 'Event refused',
      text: `${firstRefusal.reason} at ${clock(firstRefusal.at)} UTC. The confirmed ledger is unchanged. Headroom and breach history are unknown.`,
    };
  }
  if (firstGap) {
    return {
      state: 'incomplete', title: 'Insufficient evidence',
      text: `${firstGap.reason} at ${clock(firstGap.at)} UTC. History is incomplete from that step.`,
    };
  }
  if (position === 'closed') {
    return beyondPlan
      ? { state: 'over-plan', title: 'Closed beyond planned loss', text: `${money(realized === null ? null : -realized)} realized loss against ${money(plannedLoss)} planned.` }
      : { state: 'above', title: 'Position closed', text: 'No open exposure.' };
  }
  if (position === 'open') {
    return {
      state: 'above', title: 'Position open',
      text: equity === null ? 'No exit-side quote is recorded at this step.' : 'Valued at the exit-side quote of this step.',
    };
  }
  return { state: 'above', title: 'No position', text: 'No fill is recorded.' };
}

export function Summary({ frame }: { frame: Frame }) {
  const { state, title, text } = assessment(frame);
  const Icon = state === 'above' ? Info : AlertTriangle;
  const metrics = [
    ['Balance', money(frame.balance), 'After booked costs'],
    ['Equity', money(frame.equity), 'After all costs'],
    ['Floating P&L', money(frame.floating, true), 'Before costs'],
    ['Realized P&L', money(frame.realized, true), 'Since opening, net of costs'],
    ['Outstanding cost', money(frame.unbooked), 'Deducted from equity'],
    ['Planned loss', money(frame.plannedLoss), `Gross ${money(frame.plannedGross)} + costs ${money(frame.plannedCosts)}`],
  ];
  return (
    <section className='glow-card' aria-label='Account at this step'>
      <div className='eval-status' role='status' data-state={state}>
        <Icon size={18} aria-hidden='true' />
        <strong>{title}</strong>
        <span>{text}</span>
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
    </section>
  );
}

function Stage({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className='glow-card lifecycle-stage' aria-label={title}>
      <div className='eval-limit-title'>
        <h2 className='panel-label'>{title}</h2>
        {note && <span>{note}</span>}
      </div>
      {children}
    </section>
  );
}

function Facts({ rows }: { rows: [string, string][] }) {
  return (
    <dl>
      {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}

const absent = (title: string, text: string) => <Stage title={title}><p>{text}</p></Stage>;

export function Evidence({ frame }: { frame: Frame }) {
  const { decisions, direction, plan, entry, exit, position, quote: valuation } = frame;
  const short = direction === 'short';
  // A long's fills read as before. A short's say which side of the quote each one took.
  const sides = (text: string): [string, string][] => short ? [['Side', text]] : [];
  return (
    <div className='lifecycle-stages'>
      <Stage title='Signal decisions' note='EUR/USD'>
        {decisions.length === 0 && <p>No decision recorded.</p>}
        {decisions.map(decision => (
          <div key={decision.id} className='lifecycle-decision' data-outcome={decision.outcome}>
            <p>
              <strong>{decision.side === 'buy' ? 'Buy' : 'Sell'} {decision.outcome}</strong>
              <time dateTime={new Date(decision.at).toISOString()}>{clock(decision.at)} UTC</time>
            </p>
            <p>{decision.reason}</p>
            <p>{decision.id} · {entry?.signalId === decision.id ? 'Entry filled' : 'No fill'}</p>
          </div>
        ))}
      </Stage>
      {plan ? (
        <Stage title='Planned risk'>
          <Facts rows={[
            ['Reference entry', quote(plan.entry)],
            ['Stop', quote(plan.stop)],
            ['Size', size(plan.units)],
            ['Planned gross loss', money(frame.plannedGross)],
            ['Planned costs', money(frame.plannedCosts)],
            ['Planned total', money(frame.plannedLoss)],
          ]} />
        </Stage>
      ) : absent('Planned risk', 'No accepted signal at this step.')}
      {entry ? (
        <Stage title='Entry fill' note={`${clock(entry.at)} UTC`}>
          <Facts rows={[
            ['Fill ID', entry.id],
            ['Signal ID', entry.signalId],
            ...sides('Sell to open · at bid'),
            ['Price', quote(entry.price)],
            ['Size', size(entry.units)],
            ['Commission', money(entry.commission)],
          ]} />
        </Stage>
      ) : absent('Entry fill', 'No entry fill recorded.')}
      <Stage title='Position'>
        <Facts rows={[['State', {
          none: 'No position', open: short ? 'Open short' : 'Open long', closed: 'Closed', unknown: 'Unavailable',
        }[position]]]} />
      </Stage>
      {valuation ? (
        <Stage title='Valuation quote' note={`${clock(valuation.at)} UTC`}>
          <Facts rows={[
            ['Mark ID', valuation.markId],
            ['Values fill', valuation.entryId],
            [`Exit-side ${exitQuote(frame).side}`, exitQuote(frame).value],
          ]} />
        </Stage>
      ) : absent('Valuation quote', 'No exit-side quote values this step.')}
      {exit ? (
        <Stage title='Exit fill' note={`${clock(exit.at)} UTC`}>
          <Facts rows={[
            ['Fill ID', exit.id],
            ['Closes fill', entry!.id],
            ...sides('Buy to close · at ask'),
            ['Price', quote(exit.price)],
            ['Size', size(exit.units)],
            ['Commission', money(exit.commission)],
          ]} />
        </Stage>
      ) : absent('Exit fill', 'No exit fill recorded at this step.')}
      <Stage title='Costs and result'>
        <Facts rows={[
          ['Realized gross loss', money(frame.grossLoss)],
          ['Realized costs', money(frame.booked)],
          ['Realized total loss', money(frame.totalLoss)],
          ['Exit past stop', money(frame.pastStop)],
          ['Loss beyond plan', money(frame.beyondPlan)],
        ]} />
      </Stage>
    </div>
  );
}

export function Completeness({ frame: { firstGap } }: { frame: Frame }) {
  return (
    <section className='glow-card lifecycle-stage' aria-label='Breach history'>
      <Facts rows={[['Breach history completeness', firstGap ? 'Unknown' : 'No gap recorded']]} />
      <p>{firstGap
        ? `${firstGap.reason} at ${clock(firstGap.at)} UTC. Recorded breaches are kept.`
        : 'Crossings between recorded valuations cannot be ruled out.'}</p>
    </section>
  );
}

function History({ frames, inspect }: { frames: Frame[]; inspect: (i: number) => void }) {
  return (
    <section className='glow-card eval-history' aria-label='Lifecycle events'>
      <div className='to-panel-header'>
        <h2 className='panel-label'>Lifecycle events</h2>
        <span>Only events known at the selected step</span>
      </div>
      <table>
        <thead><tr>
          <th scope='col'>Time · UTC</th>
          <th scope='col'>Equity</th>
          <th scope='col'>Daily room</th>
          <th scope='col'>Overall room</th>
          <th scope='col'>Event</th>
        </tr></thead>
        <tbody>
          {frames.map((frame, index) => (
            <tr key={index} aria-current={index === frames.length - 1 ? 'true' : undefined}>
              <th scope='row'>
                <button type='button' onClick={() => inspect(index)} aria-label={`Inspect step ${index + 1}`}>
                  {clock(frame.event.at)}
                </button>
              </th>
              <td data-label='Equity'>{money(frame.equity)}</td>
              <td data-label='Daily room' data-state={frame.daily.state}>{money(frame.daily.headroom, true)}</td>
              <td data-label='Overall room' data-state={frame.overall.state}>{money(frame.overall.headroom, true)}</td>
              <td>{eventName(frame)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function TradeLifecycle() {
  const [id, setId] = useState<LifecycleCase>('a');
  const [count, setCount] = useState<number>(lifecycles.a.events.length);
  const { id: runId, events } = lifecycles[id];
  // Replay only the selected prefix, so later evidence cannot reach the page.
  const frames = replay({ id: runId, events: events.slice(0, count) });
  const current = frames[frames.length - 1];

  function choose(next: LifecycleCase) {
    setId(next);
    setCount(lifecycles[next].events.length);
  }

  return (
    <section className='evaluation' aria-label='Trade lifecycle'>
      <div className='eval-toolbar'>
        <label>
          <span>Run</span>
          <select value={id} onChange={event => choose(event.target.value as LifecycleCase)}>
            {Object.entries(lifecycles).map(([key, item]) => <option key={key} value={key}>{item.name}</option>)}
          </select>
          <ChevronDown size={16} aria-hidden='true' />
        </label>
        <div className='eval-nav'>
          <button type='button' disabled={count === 1} aria-label='Previous step' onClick={() => setCount(count - 1)}>
            <ChevronLeft />
          </button>
          <time dateTime={new Date(current.event.at).toISOString()} aria-live='polite'>
            {stamp(current.event.at, true).slice(0, -5)}{clock(current.event.at)} UTC
          </time>
          <span>Step {count}</span>
          <button type='button' disabled={count === events.length} aria-label='Next step' onClick={() => setCount(count + 1)}>
            <ChevronRight />
          </button>
          <button type='button' disabled={count === events.length} aria-label='Latest step' onClick={() => setCount(events.length)}>
            <ChevronsRight />
          </button>
        </div>
      </div>
      <p className='lifecycle-run'>Run ID <code>{current.runId}</code></p>
      <Summary frame={current} />
      <Evidence frame={current} />
      <div className='eval-limits'>
        <LossCard title='Daily loss' loss={current.daily} incomplete={!!current.firstGap} />
        <LossCard title='Overall loss' loss={current.overall} incomplete={!!current.firstGap} />
      </div>
      <Completeness frame={current} />
      <History frames={frames} inspect={index => setCount(index + 1)} />
      <details className='glow-card eval-rules'>
        <summary>Calculation and hypothetical assumptions</summary>
        <p>One hypothetical $50,000.00 USD account and one EUR/USD long trade, independent of the other views.
          Gross loss = (entry price − exit price) × size. Commissions are booked at each fill.</p>
        <p>Equity = balance + floating P&amp;L − outstanding cost. An open position has equity only at a step with its own exit-side quote and cost.
          The daily floor is $1,000.00 below confirmed 00:00 UTC equity. The overall floor is $2,000.00 below the opening balance.</p>
        <p>Planned loss is the price distance to the stop plus planned commissions. An exit past the stop can exceed it.
          A rejected signal cannot be filled. A conflicting event changes no ledger figure and leaves headroom unknown.
          Missing evidence stays unavailable. No strategy, guard or broker is involved.</p>
      </details>
    </section>
  );
}

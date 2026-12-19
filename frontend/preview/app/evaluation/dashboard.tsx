import { useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronsRight } from 'lucide-react';
import { firstSlot, type Frame } from './account';
import { scenarios, type Scenario } from './cases';
import { compareCosts } from './comparison';
import { CostComparison } from './cost-comparison';
import { money, stamp } from './format';
import { AccountSummary, Assumptions, LossCard } from './summary';

function observation(frame: Frame) {
  if (frame.issue) return frame.issue;
  const { daily, overall } = frame;
  if (daily.state === 'breach' && overall.state === 'breach') return 'Both below floor';
  if (daily.state === 'breach') return overall.headroom === 0 ? 'Daily breach · overall at limit' : 'Daily breach';
  if (overall.state === 'breach') return 'Overall breach';
  if (frame.reset) return frame.at === firstSlot ? 'Opening' : 'Daily reset';
  if (frame.firstGap) return 'Incomplete history';
  if (daily.headroom === 0 || overall.headroom === 0) return 'At limit';
  return 'Above floors';
}

function History({ frames, inspect }: { frames: Frame[]; inspect: (i: number) => void }) {
  return (
    <section className='glow-card eval-history' aria-label='Account marks'>
      <div className='to-panel-header'>
        <h2 className='panel-label'>Account marks</h2>
        <span>Every 6 hours · Extremes between marks are unknown</span>
      </div>
      <table>
        <thead><tr>
          <th scope='col'>Slot · UTC</th>
          <th scope='col'>Equity</th>
          <th scope='col'>Daily room</th>
          <th scope='col'>Overall room</th>
          <th scope='col'>Observation</th>
        </tr></thead>
        <tbody>
          {frames.map((frame, index) => (
            <tr key={frame.at} aria-current={index === frames.length - 1 ? 'true' : undefined}>
              <th scope='row'>
                <button type='button' onClick={() => inspect(index)} aria-label={`Inspect ${stamp(frame.at)} UTC`}>
                  {stamp(frame.at)}
                </button>
              </th>
              <td data-label='Equity'>{money(frame.equity)}</td>
              <td data-label='Daily room' data-state={frame.daily.state}>{money(frame.daily.headroom, true)}</td>
              <td data-label='Overall room' data-state={frame.overall.state}>{money(frame.overall.headroom, true)}</td>
              <td>{observation(frame)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function Evaluation() {
  const [id, setId] = useState<Scenario>('recovery');
  const [count, setCount] = useState<number>(scenarios.recovery.marks.length);
  const toolbar = useRef<HTMLDivElement>(null);
  const { marks } = scenarios[id];
  const comparison = compareCosts(marks.slice(0, count));
  const { frames, current } = comparison.baseline;

  function choose(scenario: Scenario) {
    setId(scenario);
    setCount(scenarios[scenario].marks.length);
  }

  function inspect(index: number) {
    setCount(index + 1);
    toolbar.current?.focus({ preventScroll: true });
    toolbar.current?.scrollIntoView?.({ block: 'nearest' });
  }

  return (
    <section className='evaluation' aria-label='Evaluation & Risk'>
      <div ref={toolbar} tabIndex={-1} className='eval-toolbar'>
        <label>
          <span>Scenario</span>
          <select value={id} onChange={event => choose(event.target.value as Scenario)}>
            {Object.entries(scenarios).map(([key, scenario]) => <option key={key} value={key}>{scenario.name}</option>)}
          </select>
          <ChevronDown size={16} aria-hidden='true' />
        </label>
        <div className='eval-nav'>
          <button type='button' disabled={count === 1} aria-label='Previous mark' onClick={() => setCount(count - 1)}>
            <ChevronLeft />
          </button>
          <time dateTime={new Date(current.at).toISOString()} aria-live='polite'>{stamp(current.at, true)} UTC</time>
          <span>{count} / {marks.length}</span>
          <button type='button' disabled={count === marks.length} aria-label='Next mark' onClick={() => setCount(count + 1)}>
            <ChevronRight />
          </button>
          <button type='button' disabled={count === marks.length} aria-label='Latest mark' onClick={() => setCount(marks.length)}>
            <ChevronsRight />
          </button>
        </div>
      </div>
      <AccountSummary frame={current} />
      <div className='eval-limits'>
        <LossCard title='Daily loss' loss={current.daily} incomplete={!!current.firstGap} />
        <LossCard title='Overall loss' loss={current.overall} incomplete={!!current.firstGap} />
      </div>
      <CostComparison comparison={comparison} />
      <History frames={frames} inspect={inspect} />
      <Assumptions frame={current} />
    </section>
  );
}

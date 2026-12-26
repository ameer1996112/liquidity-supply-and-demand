import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { dailyLimit, opening, overallLimit } from '../evaluation/account';
import { money, stamp } from '../evaluation/format';
import { runs, type RunId } from './cases';
import { challenge } from './replay';

export function ChallengeReplay() {
  const [id, setId] = useState<RunId>('within');
  const days = challenge(runs[id]);

  return (
    <section className='evaluation challenge' aria-label='Challenge replay'>
      <div className='eval-toolbar'>
        <label>
          <span>Run</span>
          <select value={id} onChange={event => setId(event.target.value as RunId)}>
            {Object.entries(runs).map(([key, run]) => <option key={key} value={key}>{run.name}</option>)}
          </select>
          <ChevronDown size={16} aria-hidden='true' />
        </label>
      </div>
      <section className='glow-card challenge-days' aria-label='Challenge days'>
        <div className='to-panel-header'>
          <h2 className='panel-label'>Synthetic trading days</h2>
          <span>Authored trades · Extremes between six-hour marks are unknown</span>
        </div>
        <table>
          <thead><tr>
            {['UTC day', 'Start equity', 'End equity', 'Daily room', 'Overall room', 'State'].map(
              heading => <th key={heading} scope='col'>{heading}</th>,
            )}
          </tr></thead>
          <tbody>
            {days.map(day => (
              <tr key={day.at}>
                <th scope='row'>{stamp(day.at, true).slice(0, -6)}</th>
                <td data-label='Start equity'>{money(day.start)}</td>
                <td data-label='End equity'>{money(day.end)}</td>
                <td data-label='Daily room'>{money(day.dailyRoom, true)}</td>
                <td data-label='Overall room'>{money(day.overallRoom, true)}</td>
                <td data-label='State' data-state={day.status}>
                  <strong>{day.state}</strong>
                  {day.notes.map(note => <span key={note}>{note}</span>)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <p>
        One hypothetical USD account starting at {money(opening)}. Start equity is the 00:00 UTC mark and end equity
        is the 18:00 UTC mark. Room is measured at day end. The daily floor is {money(dailyLimit)} below confirmed
        00:00 UTC equity. The overall floor stays {money(overallLimit)} below the opening balance.
      </p>
    </section>
  );
}

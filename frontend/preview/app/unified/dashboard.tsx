import { useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Download } from 'lucide-react';
import { money, stamp } from '../evaluation/format';
import { LossCard } from '../evaluation/summary';
import { clock, Completeness, Evidence, quote, Summary } from '../lifecycle/dashboard';
import { price } from '../v3/cases';
import { ZoneChart, type Level } from '../v3/chart';
import { explain } from '../v3/inspector';
import { runs, type RunKey } from './cases';
import { CostPanel } from './cost-panel';
import { compareCosts } from './costs';
import { replayRun, type JournalRow, type Snapshot } from './join';
import { reportName, serialize } from './report';

/** Levels known at this step, each drawn from the candle that made it known. */
function levelsOf({ observation: { plan }, account: { entry, exit }, journal }: Snapshot): Level[] {
  const levels: Level[] = [];
  const since = (title: string) => (journal.find(row => row.title === title)?.step ?? 1) - 1;
  if (plan) {
    const from = plan.bar;
    levels.push(
      { id: 'stop', tag: 'SL', value: plan.stop, from, color: 'var(--to-short)' },
      { id: 'target', tag: 'TP', value: plan.target, from, color: 'var(--to-long)' },
    );
  }
  if (entry?.price != null) {
    levels.push({ id: 'entry', tag: 'IN', value: entry.price, from: since('Entry fill'), color: 'var(--to-text-primary)' });
  }
  if (exit?.price != null) {
    levels.push({ id: 'exit', tag: 'OUT', value: exit.price, from: since('Exit fill'), color: 'var(--to-warning)' });
  }
  return levels;
}

const levelNames: Record<string, string> = {
  stop: 'SL · Conditional stop', target: 'TP · Conditional target',
  entry: 'IN · Hypothetical entry', exit: 'OUT · Hypothetical exit',
};

function Decision({ snapshot: { observation, account } }: { snapshot: Snapshot }) {
  const { zone, plan, exit: contact } = observation;
  const { entry, exit, daily, overall } = account;
  const [title, reason] = explain(observation);
  const status = !zone ? 'Unavailable' : zone.invalid ? 'Invalidated' : zone.tap === null ? 'Fresh' : 'Tapped';
  const crossing = !contact ? 'None observed'
    : contact.kind === 'ambiguous' ? 'Both levels · order unknown' : contact.kind === 'stop' ? 'Stop' : 'Target';
  const filled = (fill: typeof exit) => fill ? quote(fill.price) : 'No fill';
  return (
    <aside className='glow-card v3-decision' aria-label='Decision at this step'>
      <div className='to-panel-header'>
        <h2 className='panel-label'>V3 observation</h2>
        <span className='font-mono text-xs'>DIR_CLOSE</span>
      </div>
      <div className='v3-reason' aria-live='polite' aria-atomic='true'>
        <h3 data-state={observation.state}>{title}</h3>
        <p>{reason}</p>
      </div>
      <dl>
        <dt>Zone</dt><dd>{zone ? `${zone.side === 'demand' ? 'Demand' : 'Supply'} · ${zone.formation}` : 'Unavailable'}</dd>
        <dt>Zone status</dt><dd>{status}</dd>
        <dt>Conditional stop</dt><dd>{plan ? price(plan.stop) : 'Unavailable'}</dd>
        <dt>Conditional target</dt><dd>{plan ? price(plan.target) : 'Unavailable'}</dd>
        <dt>Level contact</dt><dd>{plan ? crossing : 'Unavailable'}</dd>
      </dl>
      <dl aria-label='Hypothetical trade at this step'>
        <dt>Direction</dt><dd>{account.direction ? { long: 'Long', short: 'Short' }[account.direction] : 'Unavailable'}</dd>
        <dt>Hypothetical entry</dt><dd>{filled(entry)}</dd>
        <dt>Hypothetical exit</dt><dd>{filled(exit)}</dd>
        <dt>Floating P&amp;L</dt><dd>{money(account.floating, true)}</dd>
        <dt>Realized P&amp;L</dt><dd>{money(account.realized, true)}</dd>
        <dt>Daily loss room</dt><dd>{money(daily.headroom, true)}</dd>
        <dt>Overall loss room</dt><dd>{money(overall.headroom, true)}</dd>
      </dl>
      <p className='v3-note'>V3 output is an observation. Every fill shown is separately authored hypothetical evidence.</p>
    </aside>
  );
}

function Journal({ rows, inspect }: { rows: readonly JournalRow[]; inspect: (step: number) => void }) {
  return (
    <section className='glow-card eval-history unified-journal' aria-label='Decision journal'>
      <div className='to-panel-header'>
        <h2 className='panel-label'>Decision journal</h2>
        <span>Only evidence known at the selected candle</span>
      </div>
      <table>
        <thead><tr>
          <th scope='col'>Time · UTC</th>
          <th scope='col'>Equity</th>
          <th scope='col'>Daily room</th>
          <th scope='col'>Overall room</th>
          <th scope='col'>Evidence</th>
        </tr></thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} data-kind={row.kind}>
              <th scope='row'>
                <button type='button' onClick={() => inspect(row.step)} aria-label={`Inspect candle ${row.step}: ${row.title}`}>
                  {clock(row.at)}
                </button>
              </th>
              <td data-label='Equity'>{money(row.account.equity)}</td>
              <td data-label='Daily room' data-state={row.account.daily.state}>{money(row.account.daily.headroom, true)}</td>
              <td data-label='Overall room' data-state={row.account.overall.state}>{money(row.account.overall.headroom, true)}</td>
              <td><span>{row.kind}</span><strong>{row.title}</strong> {row.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function StrategyReplay() {
  const [key, setKey] = useState<RunKey>('a');
  // Later evidence is reached only by advancing: every run opens on its first candle.
  const [count, setCount] = useState(1);
  const snapshot = replayRun(runs[key], count);
  const { candles, observation, account, asOf, more } = snapshot;
  const step = candles.length;
  const levels = levelsOf(snapshot);

  function choose(next: RunKey) {
    setKey(next);
    setCount(1);
  }

  return (
    <section className='evaluation unified' aria-label='Strategy replay'>
      <div className='eval-toolbar'>
        <label>
          <span>Run</span>
          <select value={key} onChange={event => choose(event.target.value as RunKey)}>
            {Object.entries(runs).map(([id, run]) => <option key={id} value={id}>{run.name}</option>)}
          </select>
          <ChevronDown size={16} aria-hidden='true' />
        </label>
        <div className='eval-nav'>
          <button type='button' disabled={step === 1} aria-label='First candle' onClick={() => setCount(1)}><ChevronsLeft /></button>
          <button type='button' disabled={step === 1} aria-label='Previous candle' onClick={() => setCount(step - 1)}><ChevronLeft /></button>
          <time dateTime={new Date(asOf).toISOString()} aria-live='polite'>{stamp(asOf, true).slice(0, -5)}{clock(asOf)} UTC</time>
          <span>Candle {step}</span>
          <button type='button' disabled={!more} aria-label='Next candle' onClick={() => setCount(step + 1)}><ChevronRight /></button>
          <button type='button' disabled={!more} aria-label='Latest candle' onClick={() => setCount(runs[key].candles.length)}><ChevronsRight /></button>
        </div>
      </div>
      <div className='unified-identity'>
        <p className='lifecycle-run'>Run ID <code>{snapshot.runId}</code></p>
        {/* A data link downloads locally. Nothing is sent anywhere. */}
        <a className='unified-download' download={reportName(snapshot)}
          href={`data:application/json;charset=utf-8,${encodeURIComponent(serialize(snapshot))}`}>
          <Download size={15} aria-hidden='true' />Download report (JSON)
        </a>
      </div>
      {snapshot.blocked && <p className='glow-card lifecycle-stage' role='alert'>Candle evidence refused: {snapshot.blocked}.</p>}

      <div className='v3-inspector'>
        <div className='v3-grid'>
          <div className='glow-card v3-replay' role='group' aria-label='Candlestick replay'>
            <div className='to-panel-header'>
              <h2 className='panel-label v3-title'>
                <span>EUR/USD · 5M</span>
                <span>{explain(observation)[0]}</span>
              </h2>
              <span className='font-mono text-xs'>Select a candle to rewind</span>
            </div>
            <ZoneChart bars={candles} frame={observation} levels={levels} onSelect={index => setCount(index + 1)} />
            {levels.length > 0 && (
              <ul className='unified-levels' aria-label='Price levels'>
                {levels.map(level => <li key={level.id} style={{ color: level.color }}>{levelNames[level.id]} {price(level.value)}</li>)}
              </ul>
            )}
          </div>
          <Decision snapshot={snapshot} />
        </div>
      </div>

      <Summary frame={account} />
      <div className='eval-limits'>
        <LossCard title='Daily loss' loss={account.daily} incomplete={!!account.firstGap} />
        <LossCard title='Overall loss' loss={account.overall} incomplete={!!account.firstGap} />
      </div>
      <CostPanel comparison={compareCosts(runs[key], count)} />
      <h2 className='panel-label'>Hypothetical execution evidence · not broker fills</h2>
      <Evidence frame={account} />
      <Completeness frame={account} />
      <Journal rows={snapshot.journal} inspect={setCount} />
      <details className='glow-card eval-rules'>
        <summary>Replay and hypothetical assumptions</summary>
        <p>Synthetic candles are bid prices, authored for this page. Each step uses candles closed by the selected time and
          evidence dated no later than that close.</p>
        <p>V3 zone rules are the repository reconstruction used by the zone inspector. Decisions, quotes and fills are
          separately authored. An acceptance must match a V3 observation of the same direction already on record, and a fill
          must match its own quote and candle. A rejected signal cannot be filled.</p>
        <p>A long enters at the ask and is valued and closed at the bid. A short enters at the bid and is valued and closed
          at the ask. Conditional levels are checked against bid candles only.</p>
        <p>Candles never fill or close a position. An open position is valued only by a quote at that close.
          Account arithmetic and limits are those of the trade lifecycle view. No Pine parity, profitability or
          live-readiness is claimed.</p>
      </details>
    </section>
  );
}

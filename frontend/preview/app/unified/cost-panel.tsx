import { Download } from 'lucide-react';
import { money } from '../evaluation/format';
import { additionalCommission, comparisonName, measures, serializeComparison, type Comparison } from './costs';

export function CostPanel({ comparison }: { comparison: Comparison }) {
  const { baseline, adverse, difference } = comparison.figures;
  const extra = money(additionalCommission);
  return (
    <section className='glow-card eval-comparison' aria-label='Controlled cost comparison'>
      <div className='to-panel-header'>
        <h2 className='panel-label'>Controlled cost comparison</h2>
        <span>Adverse adds {extra} commission to each entry and exit fill</span>
      </div>
      <table>
        <thead><tr>
          <th scope='col'>Measure</th>
          <th scope='col'>Baseline</th>
          <th scope='col'>Adverse</th>
          <th scope='col'>Difference</th>
        </tr></thead>
        <tbody>
          {measures.map(({ key, label, signed }) => (
            <tr key={key}>
              <th scope='row'>{label}</th>
              <td>{money(baseline[key], signed)}</td>
              <td>{money(adverse[key], signed)}</td>
              <td>{money(difference[key], true)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>Difference is adverse minus baseline. Both sides use this run, candle, quotes, fills, size and planned loss.
        While a position is open, the adverse side also adds {extra} to the exit commission still due. The extra
        commission is hypothetical. The other panels on this page show the baseline.</p>
      {/* A data link downloads locally. Nothing is sent anywhere. */}
      <div className='unified-comparison-download'>
        <a className='unified-download' download={comparisonName(comparison)}
          href={`data:application/json;charset=utf-8,${encodeURIComponent(serializeComparison(comparison))}`}>
          <Download size={15} aria-hidden='true' />Download comparison (JSON)
        </a>
      </div>
    </section>
  );
}

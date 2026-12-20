import type { Frame } from './account';
import { difference, outstandingCostStress, type compareCosts } from './comparison';
import { money, stamp } from './format';

function observed(at: number | null, gap: Frame['firstGap']) {
  if (at !== null) return <time dateTime={new Date(at).toISOString()}>{stamp(at)} UTC</time>;
  return gap ? 'Insufficient evidence' : 'None observed';
}

function evidence({ firstGap, issue, at }: Frame) {
  if (!firstGap) return 'All scheduled marks available';
  const first = `${firstGap.reason} · ${stamp(firstGap.at)} UTC`;
  return issue && firstGap.at !== at ? `${first}. ${issue} · ${stamp(at)} UTC` : first;
}

export function CostComparison({ comparison }: { comparison: ReturnType<typeof compareCosts> }) {
  const { baseline, stressed } = comparison;
  const left = baseline.current;
  const right = stressed.current;
  const amounts = [
    { label: 'Equity', base: left.equity, stress: right.equity, signed: false },
    { label: 'Booked costs', base: left.booked, stress: right.booked, signed: false },
    { label: 'Unbooked costs', base: left.unbooked, stress: right.unbooked, signed: false },
    { label: 'Daily headroom', base: left.daily.headroom, stress: right.daily.headroom, signed: true },
    { label: 'Overall headroom', base: left.overall.headroom, stress: right.overall.headroom, signed: true },
  ];

  return (
    <section className='glow-card eval-comparison' aria-labelledby='eval-comparison-title'>
      <div className='to-panel-header'>
        <h2 className='panel-label' id='eval-comparison-title'>Controlled cost comparison</h2>
        <span>{money(outstandingCostStress)} extra unbooked cost per valid nonopening mark</span>
      </div>
      <table>
        <thead><tr>
          <th scope='col'>Measure</th>
          <th scope='col'>Baseline</th>
          <th scope='col'>Stressed</th>
          <th scope='col'>Difference</th>
        </tr></thead>
        <tbody>
          {amounts.map(({ label, base, stress, signed }) => (
            <tr key={label}>
              <th scope='row'>{label}</th>
              <td>{money(base, signed)}</td>
              <td>{money(stress, signed)}</td>
              <td>{money(difference(base, stress), true)}</td>
            </tr>
          ))}
          {(['daily', 'overall'] as const).map(limit => (
            <tr key={limit}>
              <th scope='row'>First observed {limit} breach</th>
              <td>{observed(left[limit].firstBreach?.at ?? null, left.firstGap)}</td>
              <td>{observed(right[limit].firstBreach?.at ?? null, right.firstGap)}</td>
              <td aria-label='Not applicable'>—</td>
            </tr>
          ))}
          {(['daily', 'overall'] as const).map(limit => (
            <tr key={limit}>
              <th scope='row'>First observed {limit} recovery</th>
              <td>{observed(baseline.recovery[limit], left.firstGap)}</td>
              <td>{observed(stressed.recovery[limit], right.firstGap)}</td>
              <td aria-label='Not applicable'>—</td>
            </tr>
          ))}
          <tr>
            <th scope='row'>Evidence</th>
            <td>{evidence(left)}</td>
            <td>{evidence(right)}</td>
            <td aria-label='Not applicable'>—</td>
          </tr>
        </tbody>
      </table>
      <p>Difference is stressed minus baseline. Recovery is the first later mark at or above the applicable floor, including after a daily reset. Recorded breaches remain in the history.</p>
    </section>
  );
}

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ChallengeMetrics } from './ChallengeMetrics';
import { HealthScoreGauge } from './HealthScoreGauge';

const metrics = {
  dailyPct: 0,
  dailyLimitPct: 5,
  trailingPct: 0,
  trailingLimitPct: 10,
  consistencyPct: 20,
};

const cases = [
  { limit: 50, score: 100, zone: 'Safe Zone' },
  { limit: 25, score: 90, zone: 'Caution Zone' },
  { limit: 20, score: 80, zone: 'Danger Zone' },
];

describe('prop firm consistency limit', () => {
  it.each(cases)('scores 20% consistency at a $limit% limit as $score', ({ limit, score }) => {
    const gauge = renderToStaticMarkup(
      <HealthScoreGauge {...metrics} consistencyLimitPct={limit} safeToTrade currentProfitPct={0} />,
    );
    expect(gauge).toContain(`>${score}<`);
  });

  it.each(cases)('shows the $limit% limit and $zone on the consistency gauge', ({ limit, zone }) => {
    const card = renderToStaticMarkup(
      <ChallengeMetrics
        {...metrics}
        dailyLimitPct={0}
        trailingLimitPct={0}
        consistencyLimitPct={limit}
      />,
    );
    expect(card).toContain('Consistency Rule');
    expect(card).toContain(`/ ${limit}%`);
    expect(card).toContain(`Limit: ${limit}%`);
    expect(card).toContain(zone);
  });

  it.each([0, undefined])('keeps the existing score and hides the rule for limit %s', (limit) => {
    const props = { ...metrics, consistencyLimitPct: limit };
    const gauge = renderToStaticMarkup(
      <HealthScoreGauge {...props} safeToTrade currentProfitPct={0} />,
    );
    const card = renderToStaticMarkup(<ChallengeMetrics {...props} />);
    expect(gauge).toContain('>80<');
    expect(card).not.toContain('Consistency Rule');
    expect(card).toContain('Daily Drawdown');
    expect(card).toContain('Max Drawdown');
  });
});

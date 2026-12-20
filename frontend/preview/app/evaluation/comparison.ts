import { evaluate, type Frame, type Mark } from './account';

export const outstandingCostStress = 2_500;

type Limit = 'daily' | 'overall';

function firstRecovery(frames: readonly Frame[], limit: Limit): number | null {
  const breach = frames.at(-1)?.[limit].firstBreach;
  if (!breach) return null;
  return frames.find(frame => {
    const { headroom } = frame[limit];
    return frame.at > breach.at && headroom !== null && headroom >= 0;
  })?.at ?? null;
}

function replay(frames: Frame[]) {
  return {
    frames,
    current: frames[frames.length - 1],
    recovery: {
      daily: firstRecovery(frames, 'daily'),
      overall: firstRecovery(frames, 'overall'),
    },
  };
}

export function difference(baseline: number | null, stressed: number | null): number | null {
  return baseline === null || stressed === null ? null : stressed - baseline;
}

export function compareCosts(marks: readonly (Mark | null)[]) {
  const baseline = evaluate(marks);
  const stressedMarks = marks.map((mark, index): Mark | null => {
    const { issue, unbooked } = baseline[index];
    if (!mark || index === 0 || issue !== null || unbooked === null) return mark;
    return { ...mark, unbooked: unbooked + outstandingCostStress };
  });
  return { baseline: replay(baseline), stressed: replay(evaluate(stressedMarks)) };
}

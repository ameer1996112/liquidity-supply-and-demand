// Hand-authored EUR/USD bars. One integer tick is 0.00001 USD per EUR.
// Every case starts from empty history at 08:00 UTC on the same synthetic day.
export type Candle = Readonly<{ open: number; high: number; low: number; close: number }>;

function bar(open: number, high: number, low: number, close: number): Candle {
  return { open, high, low, close };
}

const demand = [
  bar(108530, 108555, 108493, 108500),
  bar(108500, 108510, 108470, 108480),
  bar(108480, 108570, 108460, 108555),
  bar(108555, 108650, 108535, 108627),
  bar(108627, 108688, 108610, 108670),
  bar(108670, 108695, 108590, 108610),
  bar(108610, 108630, 108535, 108560),
  bar(108560, 108614, 108550, 108605),
  bar(108605, 108667, 108582, 108652),
  bar(108652, 108730, 108630, 108710),
  bar(108710, 108720, 108600, 108615),
  bar(108615, 108620, 108520, 108555),
  bar(108555, 108592, 108488, 108578),
];

const supply = [
  bar(108488, 108550, 108470, 108535),
  bar(108535, 108579, 108522, 108560),
  bar(108560, 108592, 108450, 108465),
  bar(108465, 108478, 108389, 108395),
  bar(108395, 108415, 108324, 108342),
  bar(108342, 108414, 108314, 108400),
  bar(108400, 108492, 108378, 108466),
  bar(108466, 108470, 108411, 108425),
  bar(108425, 108442, 108319, 108355),
  bar(108355, 108371, 108277, 108299),
  bar(108299, 108405, 108284, 108394),
  bar(108394, 108506, 108387, 108467),
  bar(108467, 108551, 108438, 108454),
];

export const scenarios = {
  demand: { name: 'Demand return', bars: demand },
  supply: { name: 'Supply return', bars: supply },
  early: { name: 'Early touch', bars: [...demand.slice(0, 4), bar(108627, 108633, 108490, 108532)] },
  wick: { name: 'Distal wick', bars: [...demand.slice(0, 12), bar(108555, 108600, 108459, 108578)] },
  edge: { name: 'Close on edge', bars: [...demand.slice(0, 12), bar(108555, 108560, 108488, 108510)] },
  unclear: { name: 'Unproven order', bars: [...demand.slice(0, 11), bar(108525, 108625, 108488, 108554)] },
  geometry: { name: 'Geometry exception', bars: [...demand.slice(0, 11), bar(108535, 108625, 108488, 108554)] },
  simultaneous: { name: 'Break and sweep', bars: [...demand.slice(0, 9), bar(108652, 108730, 108488, 108680)] },
  both: { name: 'Both exit levels', bars: [...demand, bar(108578, 108804, 108466, 108583)] },
} as const;

export type Scenario = keyof typeof scenarios;

export function clock(barIndex: number): string {
  const minutes = 8 * 60 + 5 * barIndex;
  return [Math.floor(minutes / 60), minutes % 60].map(n => String(n).padStart(2, '0')).join(':');
}

export function price(ticks: number): string {
  return (ticks / 100_000).toFixed(5);
}

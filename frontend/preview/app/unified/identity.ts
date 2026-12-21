// Names the committed source behind a report. These are pinned values, so no git
// revision, clock or environment is read and the same source gives the same
// bytes. report.test.ts recomputes every digest and fails when a file changes.
// This file holds the digests, so it cannot be one of the files it names.

/** SHA-256 of each file, by path from the repository root. */
export const sources = {
  producer: {
    'frontend/preview/app/unified/report.ts': '371d0dc928f4d6c8c2aefa3a7ac3189c1cb5ab512f0cb4cf4ae6ebb3d274d1fe',
    'frontend/preview/app/unified/join.ts': 'c711855de53264d5ba00099fbf30591d938ed654a4575c8301ad27b3fe9e402e',
    'frontend/preview/app/lifecycle/replay.ts': '9628f93ef054d1146339962420ea3c4b3d8104d8437b0e5134899ecf0a179d34',
    'frontend/preview/app/evaluation/account.ts': '10ceb04df10c94324e5622a4f7279a2d1bc1042eceabc0cd904f3cdd84fb9d56',
    'frontend/preview/app/lifecycle/dashboard.tsx': '547a4e040a176c7575380f78bcb5002c6cca8a915a2ed2b826f0a3ea050a039f',
    'frontend/preview/app/v3/inspector.tsx': 'f395841eaab67b17ac089260cf0a9af1221be777b2ccad26869c4929afe390e5',
  },
  reconstruction: {
    'frontend/preview/app/v3/zones.ts': '1c3becb2e7762248fb3c42da10036e085f4c3abc726c9e59d0a5523d73311b94',
    'frontend/preview/app/v3/lifecycle.ts': '764abb9d4d4b88bd41a41dc8f46c4f15be1e44869ab8296ea3f8ecb571598a95',
  },
  fixture: {
    'frontend/preview/app/unified/cases.ts': '7b197b39ae191fdab082dc7104e093bf0cb6a0e50c31c33eec9d049a0f06a516',
    'frontend/preview/app/v3/cases.ts': '599615dbfaaf11153b9a581504641c6a9f2e41bbdc329fdf3d4fd99cdc067118',
  },
} as const;

/** The producer files of the cost comparison. It shares the reconstruction and fixture above. */
export const comparisonSources = {
  'frontend/preview/app/unified/costs.ts': 'b4a26c1a2ff92d979048f3d6844a9fb4bdff1a321f2db40da5a2f6f111d57d71',
  'frontend/preview/app/unified/join.ts': 'c711855de53264d5ba00099fbf30591d938ed654a4575c8301ad27b3fe9e402e',
  'frontend/preview/app/lifecycle/replay.ts': '9628f93ef054d1146339962420ea3c4b3d8104d8437b0e5134899ecf0a179d34',
  'frontend/preview/app/evaluation/account.ts': '10ceb04df10c94324e5622a4f7279a2d1bc1042eceabc0cd904f3cdd84fb9d56',
  'frontend/preview/app/evaluation/comparison.ts': '766d4b4fa744c61191347ee8e24392f2dc1a1b07c0d81222c87f68cd0bc4e572',
  'frontend/preview/app/lifecycle/dashboard.tsx': '547a4e040a176c7575380f78bcb5002c6cca8a915a2ed2b826f0a3ea050a039f',
  'frontend/preview/app/v3/inspector.tsx': 'f395841eaab67b17ac089260cf0a9af1221be777b2ccad26869c4929afe390e5',
} as const;

/** The Pine file the reconstruction was read from. Parity with it is not claimed. */
export const pineSource = {
  path: 'scripts/pinescript/SND_RD_5M_V3_RELEASE.pine',
  gitBlob: '552920f24f90bcbc69a7e751de8ffdff0ed81234',
  // No independently identified owner source is available to compare.
  ownerSource: null,
} as const;

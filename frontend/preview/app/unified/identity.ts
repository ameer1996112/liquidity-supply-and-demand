// Names the committed source behind a report. These are pinned values, so no git
// revision, clock or environment is read and the same source gives the same
// bytes. report.test.ts recomputes every digest and fails when a file changes.
// This file holds the digests, so it cannot be one of the files it names.

/** SHA-256 of each file, by path from the repository root. */
export const sources = {
  producer: {
    'frontend/preview/app/unified/report.ts': '371d0dc928f4d6c8c2aefa3a7ac3189c1cb5ab512f0cb4cf4ae6ebb3d274d1fe',
    'frontend/preview/app/unified/join.ts': '43f52406eecde5de9206f9743c86a9cecf15e8e9327e358f48c49e9bd63fc8d9',
    'frontend/preview/app/lifecycle/replay.ts': '06f75e5b53c061e75053faac28e371bf6e0e19be6505ac4386c8a8a4ce2c3f0f',
    'frontend/preview/app/evaluation/account.ts': '10ceb04df10c94324e5622a4f7279a2d1bc1042eceabc0cd904f3cdd84fb9d56',
    'frontend/preview/app/lifecycle/dashboard.tsx': '547a4e040a176c7575380f78bcb5002c6cca8a915a2ed2b826f0a3ea050a039f',
    'frontend/preview/app/v3/inspector.tsx': 'f395841eaab67b17ac089260cf0a9af1221be777b2ccad26869c4929afe390e5',
  },
  reconstruction: {
    'frontend/preview/app/v3/zones.ts': '1c3becb2e7762248fb3c42da10036e085f4c3abc726c9e59d0a5523d73311b94',
    'frontend/preview/app/v3/lifecycle.ts': '764abb9d4d4b88bd41a41dc8f46c4f15be1e44869ab8296ea3f8ecb571598a95',
  },
  fixture: {
    'frontend/preview/app/unified/cases.ts': '18565e9a6b82dc6462b2640ccb17451cfe9729f524a71146b24d9cb2bbb356e3',
    'frontend/preview/app/v3/cases.ts': '599615dbfaaf11153b9a581504641c6a9f2e41bbdc329fdf3d4fd99cdc067118',
  },
} as const;

/** The Pine file the reconstruction was read from. Parity with it is not claimed. */
export const pineSource = {
  path: 'scripts/pinescript/SND_RD_5M_V3_RELEASE.pine',
  gitBlob: '552920f24f90bcbc69a7e751de8ffdff0ed81234',
  // No independently identified owner source is available to compare.
  ownerSource: null,
} as const;

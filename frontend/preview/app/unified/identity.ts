// Names the committed source behind a report. These are pinned values, so no git
// revision, clock or environment is read and the same source gives the same
// bytes. report.test.ts recomputes every digest and fails when a file changes.
// This file holds the digests, so it cannot be one of the files it names.

/** SHA-256 of each file, by path from the repository root. */
export const sources = {
  producer: {
    'frontend/preview/app/unified/report.ts': '6c531151c5fb7742e2eb1af5590a93aaf7a7a9d70421aacfba9c032c043f14b6',
    'frontend/preview/app/unified/join.ts': 'bb4f19f28cdfa70d0a3415060d153d53db24995f7a68cb8a9b7a19e2f68f0c80',
    'frontend/preview/app/lifecycle/replay.ts': 'cfd295b46321ab4e073afa3609c0480997313eb7fef244767b89005b9f4da97a',
    'frontend/preview/app/evaluation/account.ts': '10ceb04df10c94324e5622a4f7279a2d1bc1042eceabc0cd904f3cdd84fb9d56',
    'frontend/preview/app/lifecycle/dashboard.tsx': 'c29b68df34dfcb07d80fee6592df881d1395628fdee06170a1729020fba7eadf',
    'frontend/preview/app/v3/inspector.tsx': 'f395841eaab67b17ac089260cf0a9af1221be777b2ccad26869c4929afe390e5',
  },
  reconstruction: {
    'frontend/preview/app/v3/zones.ts': '1c3becb2e7762248fb3c42da10036e085f4c3abc726c9e59d0a5523d73311b94',
    'frontend/preview/app/v3/lifecycle.ts': '764abb9d4d4b88bd41a41dc8f46c4f15be1e44869ab8296ea3f8ecb571598a95',
  },
  fixture: {
    'frontend/preview/app/unified/cases.ts': 'ea6ff9c74dd2393fecb1b8d5c88dafab7f8ee2cfae1d2a60622f825ab950afde',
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

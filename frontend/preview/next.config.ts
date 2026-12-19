import type { NextConfig } from 'next';

// Use an independent config so this app does not inherit the dashboard's backend rewrites.
const config: NextConfig = { poweredByHeader: false };

export default config;

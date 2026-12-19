import type { NextConfig } from 'next';

// Use an independent config so this app does not inherit the dashboard's backend rewrites.
const config: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-DNS-Prefetch-Control', value: 'off' },
        {
          key: 'Content-Security-Policy',
          value: [
            "default-src 'self'",
            "connect-src 'none'",
            "img-src 'self' data:",
            "script-src 'self' 'unsafe-inline'",
            "style-src 'self' 'unsafe-inline'",
            "object-src 'none'",
            "frame-ancestors 'none'",
            "form-action 'none'",
            "base-uri 'none'",
          ].join('; '),
        },
      ],
    }];
  },
};

export default config;

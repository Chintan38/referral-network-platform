import path from 'node:path';
import type { NextConfig } from 'next';

// In development (and when the web server is reached directly), /v1/* is forwarded to the API
// so the browser talks to a single origin and the refresh cookie (path /v1/auth) works.
// In production Nginx routes /v1/* to the API before requests reach Next.js.
const apiUrl = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: path.join(process.cwd(), '../..'),
  poweredByHeader: false,
  reactStrictMode: true,
  async rewrites() {
    return [{ source: '/v1/:path*', destination: `${apiUrl}/v1/:path*` }];
  },
};

export default nextConfig;

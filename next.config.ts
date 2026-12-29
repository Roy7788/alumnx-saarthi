import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // These load files from their own package folder, so they can't be bundled.
  serverExternalPackages: ['@electric-sql/pglite', 'pg', 'word-extractor'],
  devIndicators: false,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ]
  },
}

export default nextConfig

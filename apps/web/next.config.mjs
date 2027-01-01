import path from 'path';

const repoRoot = path.resolve(import.meta.dirname, '../..');

/** @type {import('next').NextConfig} */
const nextConfig = {
  // The browser tests build into their own folder (apps/e2e).
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // For the API (pages/api): these load files from their own folder, so they
  // can't be bundled.
  serverExternalPackages: ['@prisma/client', 'bcrypt', 'express'],
  outputFileTracingRoot: repoRoot,
  turbopack: { root: repoRoot },
  outputFileTracingIncludes: {
    '/api/*': ['../../node_modules/.prisma/client/**', '../../node_modules/bcrypt/prebuilds/linux-x64/**'],
  },
  images: {
    remotePatterns: [{ hostname: 'res.cloudinary.com' }],
    formats: ['image/avif', 'image/webp'],
  },
  experimental: {
    optimizePackageImports: ['lucide-react', '@radix-ui/react-icons', 'recharts'],
  },
};

export default nextConfig;

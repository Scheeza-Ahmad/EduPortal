/** @type {import('next').NextConfig} */
const nextConfig = {
  // The browser tests build into their own folder (apps/e2e).
  distDir: process.env.NEXT_DIST_DIR || '.next',
  images: {
    remotePatterns: [{ hostname: 'res.cloudinary.com' }],
    formats: ['image/avif', 'image/webp'],
  },
  experimental: {
    optimizePackageImports: ['lucide-react', '@radix-ui/react-icons', 'recharts'],
  },
};

export default nextConfig;

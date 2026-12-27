/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  compress: true,
  trailingSlash: false,
  output: 'standalone',
  eslint: {
    dirs: ['src'],
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [360, 480, 768, 1080],
    minimumCacheTTL: 86400,
    remotePatterns: [{ protocol: 'https', hostname: 'images.example.com', pathname: '/products/**' }],
  },
};

module.exports = nextConfig;

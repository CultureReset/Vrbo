/** @type {import('next').NextConfig} */
const API_ORIGIN = process.env.VRBO_API_ORIGIN ?? 'http://localhost:4000';

const nextConfig = {
  reactStrictMode: true,
  // Proxy the API through the web origin so session cookies are same-origin.
  // Without this the browser would have to send credentials cross-origin,
  // which needs SameSite=None and therefore HTTPS even in development.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API_ORIGIN}/api/:path*` }];
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'picsum.photos' },
      { protocol: 'https', hostname: 'i.pravatar.cc' },
    ],
  },
};

export default nextConfig;

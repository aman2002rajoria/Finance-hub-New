/** @type {import('next').NextConfig} */
// Minimal config — App Router is the default in Next 14.
const nextConfig = {
  reactStrictMode: true,
  // The frontend talks to FastAPI directly (CORS is open in dev),
  // but a proxy is set up so we can also hit /api/* from the same
  // origin and avoid CORS preflights in production-style deployments.
  async rewrites() {
    const target =
      process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
    return [
      {
        source: "/api/:path*",
        destination: `${target}/api/:path*`,
      },
    ];
  },
};

module.exports = nextConfig;

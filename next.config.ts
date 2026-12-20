import type { NextConfig } from "next";

const lanIp = process.env.LAN_IP;

const nextConfig: NextConfig = {
  transpilePackages: ['@thefairies/design-system'],
  // pdfkit reads its bundled AFM font metrics from node_modules at runtime;
  // Next's bundling breaks those reads, so keep it external.
  serverExternalPackages: ['pdfkit'],
  ...(lanIp ? { allowedDevOrigins: [lanIp] } : {}),
  turbopack: {
    root: process.cwd(),
  },
  async redirects() {
    return [
      { source: '/inventory', destination: '/decisions', permanent: true },
      { source: '/chat', destination: '/decisions', permanent: true },
    ]
  },
};

export default nextConfig;

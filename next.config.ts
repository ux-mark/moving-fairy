import type { NextConfig } from "next";

const lanIp = process.env.LAN_IP;

const nextConfig: NextConfig = {
  transpilePackages: ['@thefairies/design-system'],
  // pdfkit reads its bundled AFM font metrics from node_modules at runtime;
  // Next's bundling breaks those reads, so keep it external.
  serverExternalPackages: ['pdfkit'],
  // Next 16.5 writes an AGENTS.md into the repo on every `next dev`/`next build`.
  // This repo's agent instructions live in CLAUDE.md, so keep the tree clean.
  agentRules: false,
  experimental: { agentUpgrade: false },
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

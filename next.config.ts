import type { NextConfig } from "next";

const lanIp = process.env.LAN_IP;

// Next.js refuses its dev resources (scripts, HMR) to any host not listed here,
// which leaves the page rendered but never hydrated. moving.thefairies.ie (the
// owner app) and sale.thefairies.ie (the public sale page, picked by host in
// src/proxy.ts) are the owner's tunnel to the dev server on port 3001; LAN_IP is
// set by start-dev.sh on the Mac. Dev-only: production builds ignore this setting.
export const allowedDevOrigins = [
  'moving.thefairies.ie',
  'sale.thefairies.ie',
  ...(lanIp ? [lanIp] : []),
];

const nextConfig: NextConfig = {
  transpilePackages: ['@thefairies/design-system'],
  // pdfkit reads its bundled AFM font metrics from node_modules at runtime;
  // Next's bundling breaks those reads, so keep it external.
  serverExternalPackages: ['pdfkit'],
  // Next 16.5 writes an AGENTS.md into the repo on every `next dev`/`next build`.
  // This repo's agent instructions live in CLAUDE.md, so keep the tree clean.
  agentRules: false,
  experimental: { agentUpgrade: false },
  allowedDevOrigins,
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

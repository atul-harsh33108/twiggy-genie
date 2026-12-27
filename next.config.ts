import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ['@modelcontextprotocol/sdk', '@google/genai'],
};

export default nextConfig;

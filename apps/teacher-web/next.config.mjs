/** @type {import('next').NextConfig} */
const nextConfig = {
  agentRules: false,
  transpilePackages: ['@rideguard/ui'],
  reactStrictMode: true,
};

export default nextConfig;

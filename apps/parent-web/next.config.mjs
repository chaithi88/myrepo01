/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@rideguard/ui', '@rideguard/api-client'],
  reactStrictMode: true,
};

export default nextConfig;

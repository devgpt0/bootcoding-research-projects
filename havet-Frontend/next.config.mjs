/** @type {import('next').NextConfig} */
const nextConfig = {
  // Keep dev-server chunks separate from production build output.
  distDir: process.env.NODE_ENV === "development" ? ".next-dev" : ".next",
};
export default nextConfig;

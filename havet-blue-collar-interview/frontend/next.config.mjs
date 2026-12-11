import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nextEnv from '@next/env';

const { loadEnvConfig } = nextEnv;
const frontendDir = path.dirname(fileURLToPath(import.meta.url));
// Resolve the frontend's own .env regardless of the shell's current directory.
loadEnvConfig(frontendDir);

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Keep dev-server chunks separate from production build output.
  distDir: process.env.NODE_ENV === 'development' ? '.next-dev' : '.next',
};
export default nextConfig;

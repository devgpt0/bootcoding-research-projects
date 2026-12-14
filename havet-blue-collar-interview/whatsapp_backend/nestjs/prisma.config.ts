import dotenv from "dotenv";
import path from "node:path";
import { defineConfig } from "prisma/config";

// The shared backend environment lives one directory above the NestJS package.
dotenv.config({ path: path.resolve(process.cwd(), "..", ".env") });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env.DATABASE_URL,
  },
});

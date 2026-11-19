import "dotenv/config"; // Prisma 7 no lee .env solo
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "tsx prisma/seed.mts" },
  datasource: { url: env("DATABASE_URL") },
});

import dotenv from 'dotenv';
import { defineConfig, env } from 'prisma/config';

const envPath = process.env.SHOPLY_ENV_FILE || '.env';
dotenv.config({
  path: envPath,
  override: Boolean(process.env.SHOPLY_ENV_FILE),
});

if (process.env.SHOPLY_ENV_FILE === '.env.test') {
  const rawUrl = process.env.DATABASE_URL || '';
  const dbName = rawUrl ? new URL(rawUrl).pathname.replace(/^\//, '') : '';
  if (dbName !== 'shoply_qa') {
    throw new Error(
      `Refusing Prisma operation: SHOPLY_ENV_FILE=.env.test must target shoply_qa, got "${dbName}".`,
    );
  }
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: {
    url: env('DATABASE_URL'),
  },
  migrations: {
    seed: 'tsx prisma/seed.ts',
  },
});

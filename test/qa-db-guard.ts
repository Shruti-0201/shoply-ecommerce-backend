import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';

export const EXPECTED_QA_DATABASE_NAME = 'shoply_qa';
const ALLOWED_LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

export function loadAndVerifyQaEnv(): { dbName: string; host: string } {
  const envTestPath = path.resolve(process.cwd(), '.env.test');
  if (!fs.existsSync(envTestPath)) {
    throw new Error(
      `QA safety check failed: required "${envTestPath}" file does not exist.`,
    );
  }

  const result = dotenv.config({ path: envTestPath, override: true });
  if (result.error) {
    throw new Error(
      `QA safety check failed: could not load .env.test (${result.error.message}).`,
    );
  }

  process.env.SHOPLY_ENV_FILE = '.env.test';

  const rawUrl = process.env.DATABASE_URL;
  if (!rawUrl) {
    throw new Error(
      'QA safety check failed: DATABASE_URL is missing in .env.test.',
    );
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new Error('QA safety check failed: DATABASE_URL is not a valid URL.');
  }

  const dbName = parsedUrl.pathname.replace(/^\//, '');
  const host = parsedUrl.hostname.toLowerCase();

  if (!ALLOWED_LOCAL_HOSTS.has(host)) {
    throw new Error(
      `QA safety check failed: refusing non-local database host "${host}".`,
    );
  }

  if (dbName !== EXPECTED_QA_DATABASE_NAME) {
    throw new Error(
      `QA safety check failed: target database must be "${EXPECTED_QA_DATABASE_NAME}", found "${dbName || '<empty>'}".`,
    );
  }

  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.trim().length < 16) {
    throw new Error(
      'QA safety check failed: JWT_SECRET in .env.test is missing or too short.',
    );
  }

  return { dbName, host };
}

export async function assertLiveQaDatabase(): Promise<{
  activeDatabase: string;
  host: string;
}> {
  const { host } = loadAndVerifyQaEnv();

  const client = new Client({ connectionString: process.env.DATABASE_URL! });
  await client.connect();
  try {
    const res = await client.query<{ db: string }>(
      'SELECT current_database() AS db',
    );
    const activeDatabase = res.rows[0]?.db ?? '';

    if (activeDatabase !== EXPECTED_QA_DATABASE_NAME) {
      throw new Error(
        `QA safety check failed: PostgreSQL active database is "${activeDatabase}", expected "${EXPECTED_QA_DATABASE_NAME}". Aborting.`,
      );
    }

    return { activeDatabase, host };
  } finally {
    await client.end();
  }
}

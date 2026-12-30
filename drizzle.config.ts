import { defineConfig } from 'drizzle-kit';

const url =
  process.env.TURSO_DATABASE_URL ??
  (process.env.DATABASE_PATH
    ? process.env.DATABASE_PATH === ':memory:'
      ? ':memory:'
      : `file:${process.env.DATABASE_PATH}`
    : 'file:./data/favosimba.db');

export default defineConfig({
  dialect: 'turso',
  schema: './src/db/schema.ts',
  out: './drizzle',
  dbCredentials: {
    url,
    authToken: process.env.TURSO_AUTH_TOKEN || undefined,
  },
});

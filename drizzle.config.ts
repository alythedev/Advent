import { defineConfig } from 'drizzle-kit';

// read .env when there is one (in production the variables are just set)
try {
  process.loadEnvFile();
} catch {}

// `pnpm db:generate` writes a new SQL migration into drizzle/ after you
// change src/db/schema.ts; `pnpm db:migrate` applies them to DATABASE_URL.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_URL! },
});

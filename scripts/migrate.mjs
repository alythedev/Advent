// Applies any new migrations in drizzle/ to DATABASE_URL. `pnpm dev` and
// `pnpm start` run it first, so the database always matches the code
// (`pnpm db:migrate` runs just this). It records what's applied in the same
// table drizzle-kit uses, so the two can be mixed.
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { fileURLToPath } from 'node:url';

// read .env when there is one (in production the variables are just set)
try {
  process.loadEnvFile();
} catch {}

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set, so the database can\'t be migrated.');
  process.exit(1);
}

const client = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
try {
  await migrate(drizzle(client), {
    migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)),
  });
  console.log('Database is up to date.');
} finally {
  await client.end();
}

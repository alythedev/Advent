import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { DATABASE_URL } from 'astro:env/server';
import * as schema from './schema';

const client = postgres(DATABASE_URL, { max: 10 });

export const db = drizzle(client, { schema });
export * from './schema';

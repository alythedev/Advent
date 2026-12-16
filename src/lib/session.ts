// Sign-in sessions: a random token in an httpOnly cookie, stored hashed.
import { createHash, randomBytes } from 'node:crypto';
import type { AstroCookies } from 'astro';
import { and, eq, gt } from 'drizzle-orm';
import { db, sessions, users, type User } from '../db';

const COOKIE = 'advent_session';
const LIFETIME_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** A path on this site to come back to after signing in ("/app/..."), or
 *  null if it isn't one (another site, "//evil.com"...). */
export function safeReturnTo(value: string | null | undefined): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null;
  return value.slice(0, 500);
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

const cookieOptions = (expires: Date) => ({
  path: '/',
  httpOnly: true,
  secure: import.meta.env.PROD,
  sameSite: 'lax' as const,
  expires,
});

export async function startSession(cookies: AstroCookies, userId: string): Promise<void> {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + LIFETIME_MS);
  await db.insert(sessions).values({ id: hash(token), userId, expiresAt });
  cookies.set(COOKIE, token, cookieOptions(expiresAt));
}

export async function currentUser(cookies: AstroCookies): Promise<User | null> {
  const token = cookies.get(COOKIE)?.value;
  if (!token) return null;
  const [row] = await db
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, hash(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  return row?.user ?? null;
}

export async function endSession(cookies: AstroCookies): Promise<void> {
  const token = cookies.get(COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.id, hash(token)));
  cookies.delete(COOKIE, { path: '/' });
}

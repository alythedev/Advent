// RSVPs: the emails people leave on the landing page before the platform
// opens, so we can tell them when it does.
import { sql } from 'drizzle-orm';
import { db, rsvps } from '../db';
import { isValidTimeZone } from './schedule';

/** Cleans up an email, or null if it doesn't look like one. */
export function cleanEmail(input: unknown): string | null {
  const email = String(input ?? '').trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

/** Saves an RSVP. Signing up twice is fine: the first one is kept. Resolves
 *  true if this email hadn't RSVPed before. */
export async function addRsvp(email: string, timezone?: string | null): Promise<boolean> {
  const added = await db
    .insert(rsvps)
    .values({ email, timezone: timezone && isValidTimeZone(timezone) ? timezone : null })
    .onConflictDoNothing()
    .returning({ email: rsvps.email });
  return added.length > 0;
}

/** Everyone who's joined: RSVPs plus people who've signed in, each email once. */
export async function joinedCount(): Promise<number> {
  const result = await db.execute<{ count: number }>(sql`
    select count(*)::int as count from (
      select email from rsvps
      union
      select lower(email) from users where email is not null
    ) joined`);
  return result[0]?.count ?? 0;
}

import { ADMIN_SLACK_IDS } from 'astro:env/server';
import { sql } from 'drizzle-orm';
import { db, users, type User } from '../db';

const admins = new Set(
  ADMIN_SLACK_IDS.split(',').map((id) => id.trim()).filter(Boolean),
);

export function isAdmin(user: Pick<User, 'slackId'> | null | undefined): boolean {
  return Boolean(user?.slackId && admins.has(user.slackId));
}

/** Whether this email belongs to an admin who has signed in before (so the
 *  landing page can sign them in rather than RSVP them). */
export async function isAdminEmail(email: string): Promise<boolean> {
  const found = await db
    .select({ slackId: users.slackId })
    .from(users)
    .where(sql`lower(${users.email}) = ${email.toLowerCase()}`);
  return found.some(isAdmin);
}

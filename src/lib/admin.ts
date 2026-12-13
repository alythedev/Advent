// Who's an admin (an organiser): anyone whose Slack ID is in ADMIN_SLACK_IDS,
// plus every member of the organisers' Slack channel (SLACK_ADMIN_CHANNEL),
// which a Slack bot (SLACK_BOT_TOKEN) looks up. Slack IDs come from people's
// Hack Club accounts.
import { ADMIN_SLACK_IDS, SLACK_ADMIN_CHANNEL, SLACK_BOT_TOKEN } from 'astro:env/server';
import { sql } from 'drizzle-orm';
import { db, users, type User } from '../db';

const listed = new Set(
  ADMIN_SLACK_IDS.split(',').map((id) => id.trim()).filter(Boolean),
);

// The channel's members, asked for again after FRESH. If Slack can't be
// reached, the last list we got keeps working, and we try again after RETRY.
const FRESH = 5 * 60_000;
const RETRY = 60_000;
let members = new Set<string>();
let checkedAt = 0;
let fresh = 0;
let fetching: Promise<void> | null = null;

async function fetchMembers(): Promise<Set<string>> {
  const found = new Set<string>();
  let cursor = '';
  do {
    const url = new URL('https://slack.com/api/conversations.members');
    url.searchParams.set('channel', SLACK_ADMIN_CHANNEL);
    url.searchParams.set('limit', '1000');
    if (cursor) url.searchParams.set('cursor', cursor);
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${SLACK_BOT_TOKEN}` },
      signal: AbortSignal.timeout(5000),
    });
    const body = (await response.json()) as {
      ok: boolean;
      error?: string;
      members?: string[];
      response_metadata?: { next_cursor?: string };
    };
    if (!body.ok) throw new Error(`Slack said ${body.error ?? response.status}`);
    body.members?.forEach((id) => found.add(id));
    cursor = body.response_metadata?.next_cursor ?? '';
  } while (cursor);
  return found;
}

async function channelMembers(): Promise<Set<string>> {
  if (!SLACK_BOT_TOKEN) return members;
  const now = Date.now();
  if (now - checkedAt > (fresh === checkedAt ? FRESH : RETRY)) {
    fetching ??= fetchMembers()
      .then((found) => {
        members = found;
        fresh = Date.now();
        checkedAt = fresh;
      })
      .catch((error) => {
        console.error(`Couldn't get the admin channel's members: ${error}`);
        checkedAt = Date.now();
      })
      .finally(() => {
        fetching = null;
      });
    // wait for the first list; after that, answer from the last one while
    // the new one comes in
    if (fresh === 0) await fetching;
  }
  return members;
}

export async function isAdmin(user: Pick<User, 'slackId'> | null | undefined): Promise<boolean> {
  const slackId = user?.slackId;
  if (!slackId) return false;
  if (listed.has(slackId)) return true;
  return (await channelMembers()).has(slackId);
}

/** Whether this email belongs to an admin who has signed in before (so the
 *  landing page can sign them in rather than RSVP them). */
export async function isAdminEmail(email: string): Promise<boolean> {
  const found = await db
    .select({ slackId: users.slackId })
    .from(users)
    .where(sql`lower(${users.email}) = ${email.toLowerCase()}`);
  for (const user of found) if (await isAdmin(user)) return true;
  return false;
}

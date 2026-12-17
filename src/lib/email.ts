// Email, through Loops (app.loops.so). For now just the 3pm reminder: an
// email at 3pm their time to people who've submitted an earlier mission but
// not today's, alongside the Slack DM (src/lib/slackMessages.ts).
//
// Advent sends Loops an event (advent.nudge, with day, title, hours and
// missionUrl), and a workflow in Loops triggered by it ("every time") sends
// the email, whose words live there. A workflow email, unlike a
// transactional one, gets Loops' unsubscribe footer and skips anyone
// unsubscribed. Sending the event makes a Loops contact for anyone Loops
// doesn't know yet.
//
// Events are queued in the emails table and sent a few a second by the same
// once-a-minute worker as the Slack bot (src/lib/slackQueue.ts). It goes
// only to people taking part, at most once a day, and they can also turn it
// off at /app/settings.
import { LOOPS_API_KEY, LOOPS_NUDGE_EVENT } from 'astro:env/server';
import { and, asc, eq, exists, gte, inArray, isNotNull, isNull, notExists, sql } from 'drizzle-orm';
import { db, emails, submissions, users } from '../db';
import type { MissionWindow } from './schedule';
import { getSetting, setSetting } from './settings';
import { afternoonDueZones, afternoonHoursLeft, notMuted } from './slackMessages';

const LOOPS_URL = 'https://app.loops.so/api/v1/events/send';
/** Loops allows 10 requests a second per team; this keeps well inside it. */
const GAP = 250;
const MAX_ATTEMPTS = 3;

const site = () => import.meta.env.SITE ?? 'https://advent.hackclub.com';

export const emailConfigured = () => Boolean(LOOPS_API_KEY);

// ---------- on or off ----------

const AFTERNOON_ON = 'email_auto_afternoon';

export async function afternoonEmailOn(): Promise<boolean> {
  return (await getSetting(AFTERNOON_ON)) === 'true';
}

export async function setAfternoonEmailOn(on: boolean): Promise<void> {
  await setSetting(AFTERNOON_ON, on ? 'true' : 'false');
}

/** The event's properties (all strings), as set up on the event in Loops. */
export const NUDGE_PROPERTIES = ['day', 'title', 'hours', 'missionUrl'] as const;

function nudgeProperties(day: number, title: string, hours: string): Record<string, string> {
  return { day: String(day), title, hours, missionUrl: `${site()}/app/mission/${day}/` };
}

// ---------- sending ----------

type LoopsResult = { ok: true } | { ok: false; error: string; retry: boolean; retryAfter?: number };

/** Sends Loops one event for someone. The key stops Loops taking it twice. */
async function sendLoops(to: string, eventName: string, eventProperties: Record<string, string>, key?: string | null): Promise<LoopsResult> {
  if (!LOOPS_API_KEY) return { ok: false, error: "Loops isn't set up (LOOPS_API_KEY)", retry: false };
  let res: Response;
  try {
    res = await fetch(LOOPS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${LOOPS_API_KEY}`,
        'Content-Type': 'application/json',
        ...(key ? { 'Idempotency-Key': key.slice(0, 100) } : {}),
      },
      body: JSON.stringify({ email: to, eventName, eventProperties }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    return { ok: false, error: `Couldn't reach Loops: ${error instanceof Error ? error.message : error}`, retry: true };
  }
  // 409: Loops already has this key, so it was sent before
  if (res.ok || res.status === 409) return { ok: true };
  const body = (await res.json().catch(() => null)) as { message?: string; error?: { message?: string } } | null;
  const message = body?.message ?? body?.error?.message ?? res.statusText;
  if (res.status === 429) {
    return { ok: false, error: 'Rate limited by Loops', retry: true, retryAfter: Number(res.headers.get('retry-after')) || 2 };
  }
  return { ok: false, error: `Loops said ${res.status}: ${message}`, retry: res.status >= 500 };
}

// kept on globalThis so the dev server's reloads don't start a second one
const state = ((globalThis as { __adventEmail?: { draining: boolean } }).__adventEmail ??= { draining: false });

async function claimNext() {
  const next = db
    .select({ id: emails.id })
    .from(emails)
    .where(eq(emails.status, 'queued'))
    .orderBy(asc(emails.createdAt))
    .limit(1)
    .for('update', { skipLocked: true });
  const [email] = await db
    .update(emails)
    .set({ status: 'sending', attempts: sql`${emails.attempts} + 1` })
    .where(inArray(emails.id, next))
    .returning();
  return email ?? null;
}

async function sendOne(email: NonNullable<Awaited<ReturnType<typeof claimNext>>>): Promise<number> {
  const result = await sendLoops(email.to, email.event, email.data, email.dedupeKey);
  if (result.ok) {
    await db.update(emails).set({ status: 'sent', error: null, sentAt: new Date() }).where(eq(emails.id, email.id));
    return GAP;
  }
  const rateLimited = result.error.startsWith('Rate limited');
  const retry = rateLimited || (result.retry && email.attempts < MAX_ATTEMPTS);
  await db
    .update(emails)
    .set({
      status: retry ? 'queued' : 'failed',
      error: result.error,
      // being rate limited isn't the email's fault: it doesn't use up a try
      ...(rateLimited ? { attempts: email.attempts - 1 } : {}),
    })
    .where(eq(emails.id, email.id));
  if (rateLimited) return (result.retryAfter ?? 2) * 1000;
  return retry ? 5000 : GAP;
}

/** Starts sending whatever is queued, if it isn't already. Returns at once. */
export function kickEmails(): void {
  if (state.draining || !LOOPS_API_KEY) return;
  state.draining = true;
  (async () => {
    for (let email = await claimNext(); email; email = await claimNext()) {
      const wait = await sendOne(email);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  })()
    .catch((error) => console.error(`[email] the queue stopped: ${error}`))
    .finally(() => {
      state.draining = false;
    });
}

/** Anything left "sending" when the server last stopped goes back in the
 *  queue (the Idempotency-Key stops a second copy if it had gone). */
export async function requeueStuckEmails(): Promise<void> {
  await db.update(emails).set({ status: 'queued' }).where(eq(emails.status, 'sending'));
}

// ---------- the 3pm email ----------

/** Queues the 3pm email for everyone whose 3pm has come who sent an earlier
 *  mission but not this one (once each). Called every minute while it's
 *  open, like the Slack DM. */
export async function queueAfternoonEmails(day: number, title: string, w: MissionWindow, now = new Date()): Promise<number> {
  if (!emailConfigured() || !(await afternoonEmailOn())) return 0;
  const due = await afternoonDueZones(w, now);
  if (!due.size) return 0;
  const hours = afternoonHoursLeft(w, now);

  const people = await db
    .select({ userId: users.id, email: users.email })
    .from(users)
    .where(
      and(
        isNotNull(users.email),
        isNull(users.bannedAt),
        inArray(users.timezone, [...due]),
        notMuted('afternoon_email'),
        // taking part: sent an earlier mission...
        exists(db.select({ one: sql`1` }).from(submissions).where(eq(submissions.userId, users.id))),
        // ...but not this one
        notExists(db.select({ one: sql`1` }).from(submissions).where(and(eq(submissions.userId, users.id), eq(submissions.day, day)))),
        // and doesn't have theirs yet
        notExists(
          db.select({ one: sql`1` }).from(emails).where(eq(emails.dedupeKey, sql`${`afternoon:${day}:`} || ${users.id}::text`)),
        ),
      ),
    );
  const rows = people.map((p) => ({
    kind: 'afternoon',
    to: p.email!,
    userId: p.userId,
    event: LOOPS_NUDGE_EVENT,
    data: nudgeProperties(day, title, hours),
    dedupeKey: `afternoon:${day}:${p.userId}`,
  }));
  let queued = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const added = await db.insert(emails).values(rows.slice(i, i + 500)).onConflictDoNothing().returning({ id: emails.id });
    queued += added.length;
  }
  return queued;
}

/** Sends the event for an admin with made-up details, straight away, so
 *  the workflow emails them (if it's running in Loops). */
export async function sendAfternoonTest(user: { email: string | null }, mission: { day: number; title: string }) {
  if (!user.email) return { ok: false as const, error: 'Your account has no email address to send a test to.' };
  const result = await sendLoops(user.email, LOOPS_NUDGE_EVENT, nudgeProperties(mission.day, mission.title, '9'));
  return result.ok ? { ok: true as const, to: user.email } : { ok: false as const, error: result.error };
}

/** How the 3pm emails went since `since`, for the admin page. */
export async function emailCounts(since: Date): Promise<Record<'queued' | 'sending' | 'sent' | 'failed', number>> {
  const rows = await db
    .select({ status: emails.status, n: sql<number>`count(*)::int` })
    .from(emails)
    .where(and(eq(emails.kind, 'afternoon'), gte(emails.createdAt, since)))
    .groupBy(emails.status);
  const counts = { queued: 0, sending: 0, sent: 0, failed: 0 };
  for (const r of rows) counts[r.status] = r.n;
  return counts;
}

/** The latest failures' reasons, for the admin page. */
export async function recentEmailErrors(since: Date, limit = 5) {
  return db
    .select({ to: emails.to, error: emails.error, at: emails.createdAt })
    .from(emails)
    .where(and(eq(emails.status, 'failed'), gte(emails.createdAt, since)))
    .orderBy(sql`${emails.createdAt} desc`)
    .limit(limit);
}

/** Puts every failed email since `since` back in the queue. */
export async function retryFailedEmails(since: Date): Promise<void> {
  await db
    .update(emails)
    .set({ status: 'queued', error: null, attempts: 0 })
    .where(and(eq(emails.status, 'failed'), gte(emails.createdAt, since)));
  kickEmails();
}

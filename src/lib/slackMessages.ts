// What the Slack bot says, and to whom: the automatic messages (review
// updates, mission announcements, reminders), their templates (edited at
// /admin/slack/automatic), and the console's audiences (/admin/slack).
// Messages are only queued here; src/lib/slackQueue.ts sends them.
import { SLACK_ADVENT_CHANNEL } from 'astro:env/server';
import { and, eq, inArray, isNotNull, isNull, like, notExists, exists, sql } from 'drizzle-orm';
import { db, missions, settings, slackBatches, slackMessages, submissions, users, type Submission } from '../db';
import { setSetting } from './settings';

type Executor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

// ---------- text ----------

/** Makes someone's text safe to put in a Slack message (Slack reads <, >
 *  and & as the start of links and mentions). */
export function escapeSlack(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** Fills in {placeholders}; ones it doesn't know are left as they are. */
export function render(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? vars[key] : match));
}

const site = () => import.meta.env.SITE ?? 'https://advent.hackclub.com';
const missionLink = (day: number) => `${site()}/app/mission/${day}/`;

/** The placeholders every message to a person can use. */
function personVars(user: { name: string | null; slackId: string | null }): Record<string, string> {
  const name = escapeSlack(user.name?.trim() || 'there');
  return {
    name,
    first_name: name.split(/\s+/)[0],
    mention: user.slackId ? `<@${user.slackId}>` : name,
  };
}

// ---------- automatic messages ----------

export type AutoKind = 'received' | 'approved' | 'changes' | 'rejected' | 'announce' | 'reminder';

export interface AutoMessage {
  label: string;
  help: string;
  on: boolean;
  template: string;
  placeholders: string[];
}

const PERSON = ['{name}', '{first_name}', '{mention}'];
const MISSION = ['{day}', '{title}', '{link}'];

/** Each automatic message, with its defaults (admins can change both). */
export const AUTO: Record<AutoKind, AutoMessage> = {
  received: {
    label: 'Submission received',
    help: 'DMs someone when they send (or send again) a mission.',
    on: false,
    template:
      ":inbox_tray: Got it, {first_name}! Your day {day} project for *{title}* is in the review queue. We'll message you here when a reviewer has looked at it.",
    placeholders: [...PERSON, ...MISSION],
  },
  approved: {
    label: 'Approved',
    help: 'DMs someone when Ari approves their submission.',
    on: true,
    template: ':tada: Your day {day} project for *{title}* was approved! Great work, {first_name}.{note}',
    placeholders: [...PERSON, ...MISSION, '{note}'],
  },
  changes: {
    label: 'Changes asked',
    help: 'DMs someone when a reviewer asks for changes. They can send it again from the mission page.',
    on: true,
    template:
      ':pencil2: A reviewer asked for a few changes to your day {day} project for *{title}*.{note}\n\nMake them, then send it again here: {link}',
    placeholders: [...PERSON, ...MISSION, '{note}'],
  },
  rejected: {
    label: 'Rejected',
    help: 'DMs someone when their submission is rejected.',
    on: true,
    template:
      "Your day {day} project for *{title}* wasn't approved this time.{note}\n\nIf you think that's a mistake, ask in <#{channel}>. There's a new mission every day!",
    placeholders: [...PERSON, ...MISSION, '{note}', '{channel}'],
  },
  announce: {
    label: 'Mission opens',
    help: 'Posts in #advent when each published mission opens (within its first 2 hours).',
    on: false,
    template: ':christmas_tree: *Day {day} of Advent is open: {title}!* You have 24 hours (until midnight ET). Get started: {link}',
    placeholders: [...MISSION],
  },
  reminder: {
    label: 'Closing soon',
    help: "DMs people who sent an earlier mission but not today's, 3 hours before it closes.",
    on: false,
    template:
      ":hourglass_flowing_sand: Hey {first_name}, day {day} (*{title}*) closes in {hours} hours, at midnight ET. There's still time: {link}",
    placeholders: [...PERSON, ...MISSION, '{hours}'],
  },
};

export const AUTO_KINDS = Object.keys(AUTO) as AutoKind[];
const onKey = (kind: AutoKind) => `slack_auto_${kind}`;
const templateKey = (kind: AutoKind) => `slack_template_${kind}`;

/** Every automatic message as it's set now (the defaults, changed by admins). */
export async function autoSettings(): Promise<Record<AutoKind, AutoMessage>> {
  const rows = await db.select().from(settings).where(like(settings.key, 'slack_%'));
  const saved = new Map(rows.map((r) => [r.key, r.value]));
  return Object.fromEntries(
    AUTO_KINDS.map((kind) => {
      const on = saved.get(onKey(kind));
      return [
        kind,
        {
          ...AUTO[kind],
          on: on === undefined ? AUTO[kind].on : on === 'true',
          template: saved.get(templateKey(kind)) || AUTO[kind].template,
        },
      ];
    }),
  ) as Record<AutoKind, AutoMessage>;
}

export async function saveAuto(kind: AutoKind, on: boolean, template: string): Promise<void> {
  await setSetting(onKey(kind), on ? 'true' : 'false');
  // the default is kept as "" so a later change to the default reaches it
  const clean = template.trim().slice(0, 3000);
  await setSetting(templateKey(kind), clean === AUTO[kind].template ? '' : clean);
}

/** The reviewer's note, quoted, for {note} (nothing if there isn't one). */
function noteText(note: string | null): string {
  if (!note?.trim()) return '';
  const quoted = escapeSlack(note.trim()).split('\n').map((line) => `> ${line}`).join('\n');
  return `\n\nThe reviewer said:\n${quoted}`;
}

/** Queues the DM about a submission (received, approved, changes,
 *  rejected), if that message is on. Pass a transaction to queue it with
 *  the change that caused it. */
export async function queueSubmissionMessage(
  kind: Extract<AutoKind, 'received' | 'approved' | 'changes' | 'rejected'>,
  submissionId: string,
  executor: Executor = db,
): Promise<boolean> {
  const auto = (await autoSettings())[kind];
  if (!auto.on) return false;
  const [row] = await executor
    .select({ s: submissions, u: users, title: missions.title })
    .from(submissions)
    .innerJoin(users, eq(users.id, submissions.userId))
    .innerJoin(missions, eq(missions.day, submissions.day))
    .where(eq(submissions.id, submissionId))
    .limit(1);
  if (!row?.u.slackId) return false;
  const text = render(auto.template, {
    ...personVars(row.u),
    day: String(row.s.day),
    title: escapeSlack(row.title),
    link: missionLink(row.s.day),
    note: noteText(row.s.reviewNote),
    channel: SLACK_ADVENT_CHANNEL,
  });
  await executor.insert(slackMessages).values({
    kind,
    channel: row.u.slackId,
    userId: row.u.id,
    submissionId,
    text,
  });
  return true;
}

/** Which automatic message (if any) a review decision sends. */
export function reviewKind(status: Submission['status']): 'approved' | 'changes' | 'rejected' | null {
  return status === 'in_review' ? null : status;
}

/** Marks a once-only automatic message (say, day 3's announcement) as done.
 *  Resolves true only the first time, so it's never sent twice. */
async function claimOnce(key: string): Promise<boolean> {
  const added = await db
    .insert(settings)
    .values({ key, value: new Date().toISOString() })
    .onConflictDoNothing()
    .returning({ key: settings.key });
  return added.length > 0;
}

/** Posts a mission's opening in #advent (once). */
export async function queueAnnouncement(day: number, title: string): Promise<boolean> {
  const auto = (await autoSettings()).announce;
  if (!auto.on || !SLACK_ADVENT_CHANNEL) return false;
  if (!(await claimOnce(`slack_done_announce_${day}`))) return false;
  await db.insert(slackMessages).values({
    kind: 'announce',
    channel: SLACK_ADVENT_CHANNEL,
    text: render(auto.template, { day: String(day), title: escapeSlack(title), link: missionLink(day) }),
  });
  return true;
}

/** DMs everyone who sent an earlier mission but not this one (once). */
export async function queueReminders(day: number, title: string, hoursLeft: number): Promise<number> {
  const auto = (await autoSettings()).reminder;
  if (!auto.on) return 0;
  if (!(await claimOnce(`slack_done_reminder_${day}`))) return 0;
  const people = await recipients({ type: 'not_submitted', day, activeOnly: true });
  const rows = people.map((p) => ({
    kind: 'reminder',
    channel: p.slackId,
    userId: p.userId,
    text: render(auto.template, {
      ...personVars(p),
      day: String(day),
      title: escapeSlack(title),
      link: missionLink(day),
      hours: String(hoursLeft),
    }),
  }));
  for (let i = 0; i < rows.length; i += 500) await db.insert(slackMessages).values(rows.slice(i, i + 500));
  return rows.length;
}

// ---------- the console's audiences ----------

export type Audience =
  | { type: 'people'; slackIds: string[] }
  | { type: 'everyone' }
  | { type: 'submitted'; day: number; status: Submission['status'] | null }
  | { type: 'not_submitted'; day: number; activeOnly: boolean }
  | { type: 'channel' };

export interface Recipient {
  slackId: string;
  userId: string | null;
  name: string | null;
}

const SLACK_ID = /^[UW][A-Z0-9]{6,}$/;

/** Slack IDs from a box people paste into: commas, spaces or new lines
 *  between them, <@U123> mentions fine too. */
export function parseSlackIds(input: string): { ids: string[]; bad: string[] } {
  const parts = input.split(/[\s,]+/).map((p) => p.replace(/^<@|>$/g, '').trim()).filter(Boolean);
  const ids = [...new Set(parts.filter((p) => SLACK_ID.test(p)))];
  return { ids, bad: parts.filter((p) => !SLACK_ID.test(p)) };
}

/** Who an audience is, right now. Banned people are left out. */
export async function recipients(a: Audience): Promise<Recipient[]> {
  const person = { slackId: users.slackId, userId: users.id, name: users.name };
  const reachable = and(isNotNull(users.slackId), isNull(users.bannedAt));
  const sentDay = (day: number) =>
    db.select({ one: sql`1` }).from(submissions).where(and(eq(submissions.userId, users.id), eq(submissions.day, day)));
  let rows: { slackId: string | null; userId: string; name: string | null }[] = [];

  switch (a.type) {
    case 'channel':
      return [{ slackId: SLACK_ADVENT_CHANNEL, userId: null, name: '#advent' }];
    case 'people': {
      if (!a.slackIds.length) return [];
      const known = await db.select(person).from(users).where(inArray(users.slackId, a.slackIds));
      const byId = new Map(known.map((k) => [k.slackId!, k]));
      // people who've never signed in can still be messaged by their Slack ID
      return a.slackIds.map((id) => ({ slackId: id, userId: byId.get(id)?.userId ?? null, name: byId.get(id)?.name ?? null }));
    }
    case 'everyone':
      rows = await db.select(person).from(users).where(reachable);
      break;
    case 'submitted':
      rows = await db
        .selectDistinct(person)
        .from(users)
        .innerJoin(submissions, eq(submissions.userId, users.id))
        .where(and(reachable, eq(submissions.day, a.day), a.status ? eq(submissions.status, a.status) : undefined));
      break;
    case 'not_submitted':
      rows = await db
        .select(person)
        .from(users)
        .where(
          and(
            reachable,
            notExists(sentDay(a.day)),
            // "active": sent at least one other mission
            a.activeOnly
              ? exists(db.select({ one: sql`1` }).from(submissions).where(eq(submissions.userId, users.id)))
              : undefined,
          ),
        );
      break;
  }
  return rows.map((r) => ({ slackId: r.slackId!, userId: r.userId, name: r.name }));
}

const STATUS_WORDS: Record<Submission['status'], string> = {
  in_review: 'still in review',
  changes: 'with changes asked',
  approved: 'approved',
  rejected: 'rejected',
};

/** An audience in words, for the log. */
export function describeAudience(a: Audience): string {
  switch (a.type) {
    case 'channel': return 'Posted in #advent';
    case 'people': return a.slackIds.length === 1 ? `DM to ${a.slackIds[0]}` : `DMs to ${a.slackIds.length} people`;
    case 'everyone': return 'Everyone who has signed in';
    case 'submitted': return `Everyone who sent day ${a.day}${a.status ? ` (${STATUS_WORDS[a.status]})` : ''}`;
    case 'not_submitted':
      return a.activeOnly
        ? `Everyone who sent an earlier mission but not day ${a.day}`
        : `Everyone signed in who hasn't sent day ${a.day}`;
  }
}

/** Queues a console message to everyone in the audience, each with their
 *  own {name}s filled in. Resolves the batch's ID and how many it went to. */
export async function queueBroadcast(a: Audience, template: string, sentBy: string, kind = 'custom') {
  const people = await recipients(a);
  const [batch] = await db
    .insert(slackBatches)
    .values({ audience: describeAudience(a), text: template, sentBy })
    .returning({ id: slackBatches.id });
  const rows = people.map((p) => ({
    batchId: batch.id,
    kind,
    channel: p.slackId,
    userId: p.userId,
    // a channel post has no one person's name to fill in
    text: a.type === 'channel' ? template : render(template, personVars(p)),
  }));
  for (let i = 0; i < rows.length; i += 500) await db.insert(slackMessages).values(rows.slice(i, i + 500));
  return { batchId: batch.id, count: rows.length };
}

/** A console message with the first recipient's placeholders filled in, so
 *  admins can see what people will get. */
export function previewText(template: string, sample: Recipient | undefined, channel: boolean): string {
  return channel || !sample ? template : render(template, personVars(sample));
}

/** An automatic message filled in with made-up details, for "Send me a
 *  test" and the previews at /admin/slack/automatic. */
export function sampleText(
  kind: AutoKind,
  template: string,
  user: { name: string | null; slackId: string | null },
  mission: { day: number; title: string },
): string {
  return render(template, {
    ...personVars(user),
    day: String(mission.day),
    title: escapeSlack(mission.title),
    link: missionLink(mission.day),
    note: kind === 'received' ? '' : noteText('Nice work! Next time, add a screenshot of it running to your README.'),
    hours: '3',
    channel: SLACK_ADVENT_CHANNEL,
  });
}

// Submitting a day's mission: checks everything, saves it, sends it to Ari.
import { HACKATIME_MIN_MINUTES } from 'astro:env/server';
import { and, eq } from 'drizzle-orm';
import { db, submissions, type Mission, type Submission, type User } from '../db';
import { sendToAri } from './ari';
import { formatDuration, HackatimeError, listProjects, secondsBetween } from './hackatime';
import { missionWindow, windowState } from './schedule';
import { isOurScreenshot } from './storage';

export async function findSubmission(userId: string, day: number): Promise<Submission | null> {
  const [row] = await db
    .select()
    .from(submissions)
    .where(and(eq(submissions.userId, userId), eq(submissions.day, day)))
    .limit(1);
  return row ?? null;
}

/** Whether this person may send this mission now, and if not, why. */
export function canSubmit(user: User, mission: Mission, existing: Submission | null): string | null {
  if (user.bannedAt) return "Your account can't submit missions. Ask in #advent if you think that's a mistake.";
  if (!user.slackId) return 'Your Hack Club account has no Slack ID linked, which Hackatime needs.';
  if (!mission.published) return 'This mission is closed.';
  if (existing && existing.status !== 'changes') return "You've already sent this mission.";
  // after "changes", it can be sent again even once the day is over:
  // the time still has to come from the original 24 hours
  if (!existing && windowState(missionWindow(mission.date, user.timezone)) !== 'open') {
    return 'This mission is closed.';
  }
  return null;
}

function httpUrl(value: FormDataEntryValue | null): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

export type SubmitResult = { ok: true } | { ok: false; error: string };

export async function submitMission(
  user: User,
  mission: Mission,
  existing: Submission | null,
  form: FormData,
): Promise<SubmitResult> {
  const blocked = canSubmit(user, mission, existing);
  if (blocked) return { ok: false, error: blocked };

  const codeUrl = httpUrl(form.get('codeUrl'));
  const demoUrl = httpUrl(form.get('demoUrl'));
  const screenshotUrl = String(form.get('screenshotUrl') ?? '');
  const description = String(form.get('description') ?? '').trim();
  const projects = [...new Set(form.getAll('hackatimeProjects').map(String).filter(Boolean))];

  if (!codeUrl) return { ok: false, error: 'Add a link to your code (e.g. a GitHub repo).' };
  if (!demoUrl) return { ok: false, error: 'Add a link where people can try your project.' };
  if (!isOurScreenshot(screenshotUrl, user.id)) return { ok: false, error: 'Upload a screenshot of your project.' };
  if (description.length < 20) return { ok: false, error: 'Tell us a bit more about what you made (20 characters or more).' };
  if (description.length > 2000) return { ok: false, error: 'Keep the description under 2000 characters.' };
  if (!projects.length) return { ok: false, error: 'Pick the Hackatime project(s) you worked in.' };

  const window = existing
    ? { start: existing.windowStart, end: existing.windowEnd }
    : missionWindow(mission.date, user.timezone);
  const now = new Date();
  let seconds: number;
  try {
    const known = new Set(await listProjects(user.slackId!));
    if (projects.some((p) => !known.has(p))) return { ok: false, error: "One of those isn't one of your Hackatime projects." };
    seconds = await secondsBetween(user.slackId!, projects, window.start, now < window.end ? now : window.end);
  } catch (error) {
    if (error instanceof HackatimeError) return { ok: false, error: error.message };
    throw error;
  }
  if (seconds < HACKATIME_MIN_MINUTES * 60) {
    return {
      ok: false,
      error: `Hackatime shows ${formatDuration(seconds)} in those projects today: you need at least ${HACKATIME_MIN_MINUTES} minutes.`,
    };
  }

  const fields = {
    codeUrl,
    demoUrl,
    screenshotUrl,
    description,
    hackatimeProjects: projects,
    hackatimeSeconds: seconds,
    status: 'in_review' as const,
    ariError: null,
    reviewNote: null,
    reviewedAt: null,
    submittedAt: now,
  };
  let id: string;
  if (existing) {
    await db.update(submissions).set(fields).where(eq(submissions.id, existing.id));
    id = existing.id;
  } else {
    const [row] = await db
      .insert(submissions)
      .values({ ...fields, userId: user.id, day: mission.day, windowStart: window.start, windowEnd: window.end })
      .onConflictDoNothing()
      .returning({ id: submissions.id });
    if (!row) return { ok: false, error: "You've already sent this mission." };
    id = row.id;
  }

  await sendToAri(id, { resend: Boolean(existing) });
  return { ok: true };
}

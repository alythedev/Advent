// Copies every user to a Users table in Airtable, where staff look at
// program data, every 5 minutes, the way Fallen does (AirtableUsers there).
//
// The table is filled through Airtable's Sync API: each upload is the whole
// table as CSV, and Airtable adds, updates and (with the table's default
// deletion setting) removes records to match it, keyed on ID (Advent's user
// id). Set it up once in Airtable as a Sync API table with ID as its unique
// field; its sync settings show the sync id (AIRTABLE_USERS_SYNC_ID). A
// user deleted here drops out of Airtable on the next upload. Tokens never
// leave the app. https://airtable.com/developers/web/api/post-sync-api-endpoint
//
// AIRTABLE_API_KEY is a personal access token with data.records:write and
// schema.bases:write on AIRTABLE_BASE_ID. Unset, nothing is synced.
import { AIRTABLE_API_KEY, AIRTABLE_BASE_ID, AIRTABLE_USERS_SYNC_ID, AIRTABLE_USERS_TABLE } from 'astro:env/server';
import { asc, sql } from 'drizzle-orm';
import { db, submissions, users } from '../db';
import { addressShared } from './hca';

/** Airtable takes 10k rows and 2 MB per upload; anything bigger is refused
 *  here rather than half synced. */
const MAX_ROWS = 10_000;
const MAX_BYTES = 2 * 1024 * 1024;
const EVERY = 5 * 60_000;
/** The Advent mailing list in Loops, which every user who isn't banned is added to. */
const ADVENT_LOOPS_LIST = 'cmxqlp60e0ukw0kybaqkif4z0';

type Cell = string | number | boolean | null | undefined | string[];
type Row = Record<string, Cell>;

export const airtableConfigured = () => Boolean(AIRTABLE_API_KEY && AIRTABLE_BASE_ID && AIRTABLE_USERS_SYNC_ID);

// ---------- the Sync API ----------

/** RFC 4180: a cell with a comma, quote or line break is quoted, with quotes
 *  doubled. Arrays become a multiple select. */
function csvCell(value: Cell): string {
  const text = Array.isArray(value) ? value.join(',') : value == null ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function csv(rows: Row[]): string {
  const header = Object.keys(rows[0]);
  return [header, ...rows.map((row) => header.map((key) => row[key]))]
    .map((cells) => cells.map((cell) => csvCell(cell as Cell)).join(',') + '\n')
    .join('');
}

/** Uploads the whole table. Rows are objects with the same keys, which
 *  become the column names. A failed connection is tried a couple more
 *  times; since each upload is the whole table, sending again is safe. */
async function syncTable(table: string, syncId: string, rows: Row[]): Promise<void> {
  if (rows.length > MAX_ROWS) throw new Error(`Airtable sync of ${table} has ${rows.length} rows, over ${MAX_ROWS}`);
  const body = csv(rows);
  const bytes = Buffer.byteLength(body);
  if (bytes > MAX_BYTES) throw new Error(`Airtable sync of ${table} is ${bytes} bytes, over ${MAX_BYTES}`);

  const url = `https://api.airtable.com/v0/${AIRTABLE_BASE_ID}/${encodeURIComponent(table)}/sync/${encodeURIComponent(syncId)}`;
  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${AIRTABLE_API_KEY}`, 'Content-Type': 'text/csv' },
        body,
        signal: AbortSignal.timeout(60_000),
      });
    } catch (error) {
      if (attempt >= 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2 ** attempt * 1000));
      continue;
    }
    if (!res.ok) throw new Error(`Airtable sync of ${table} failed: ${res.status} ${(await res.text()).slice(0, 300)}`);
    return;
  }
}

// ---------- users ----------

const iso = (date: Date | string | null | undefined) => (date ? new Date(date).toISOString() : null);

export async function userRows(): Promise<Row[]> {
  const people = await db.select().from(users).orderBy(asc(users.createdAt));
  const stats = await db
    .select({
      userId: submissions.userId,
      total: sql<number>`count(*)::int`,
      approved: sql<number>`count(*) filter (where ${submissions.status} = 'approved')::int`,
      inReview: sql<number>`count(*) filter (where ${submissions.status} = 'in_review')::int`,
      changes: sql<number>`count(*) filter (where ${submissions.status} = 'changes')::int`,
      rejected: sql<number>`count(*) filter (where ${submissions.status} = 'rejected')::int`,
      seconds: sql<number>`coalesce(sum(${submissions.hackatimeSeconds}), 0)::int`,
      approvedSeconds: sql<number>`coalesce(sum(${submissions.hackatimeSeconds}) filter (where ${submissions.status} = 'approved'), 0)::int`,
      days: sql<number[]>`array_agg(${submissions.day} order by ${submissions.day})`,
      approvedDays: sql<number[] | null>`array_agg(${submissions.day} order by ${submissions.day}) filter (where ${submissions.status} = 'approved')`,
      first: sql<string | null>`min(${submissions.submittedAt})`,
      firstApproved: sql<string | null>`min(${submissions.reviewedAt}) filter (where ${submissions.status} = 'approved')`,
      last: sql<string | null>`max(${submissions.submittedAt})`,
    })
    .from(submissions)
    .groupBy(submissions.userId);
  const byUser = new Map(stats.map((s) => [s.userId, s]));

  return people.map((user) => {
    const s = byUser.get(user.id);
    return {
      ID: user.id,
      Name: user.name,
      Email: user.email,
      'HCA ID': user.hcaId,
      'Slack ID': user.slackId,
      'GitHub Username': user.githubUsername,
      Timezone: user.timezone,
      'Verification Status': user.verificationStatus,
      'YSWS Eligible': user.yswsEligible,
      Banned: Boolean(user.bannedAt),
      'Address Shared': addressShared(user),
      Submissions: s?.total ?? 0,
      Approved: s?.approved ?? 0,
      'In Review': s?.inReview ?? 0,
      'Changes Requested': s?.changes ?? 0,
      Rejected: s?.rejected ?? 0,
      Days: (s?.days ?? []).map((day) => `Day ${day}`),
      'Approved Days': (s?.approvedDays ?? []).map((day) => `Day ${day}`),
      Hours: Math.round(((s?.seconds ?? 0) / 3600) * 100) / 100,
      'Approved Hours': Math.round(((s?.approvedSeconds ?? 0) / 3600) * 100) / 100,
      'First Submission At': iso(s?.first),
      'Last Submission At': iso(s?.last),
      'Muted Messages': user.slackMuted,
      'Signed Up At': iso(user.createdAt),
      // Hack Club's Email Tools copies these to the person's Loops contact
      // (matched on Email): "Loops - x" sets the property x (left alone
      // when empty), and "Loops List - ..." adds them to that mailing list,
      // never re-subscribing someone who left it.
      // https://github.com/hackclub/email-tools
      'Loops - adventSignedUpAt': iso(user.createdAt),
      'Loops - adventFirstSubmittedAt': iso(s?.first),
      'Loops - adventLastSubmittedAt': iso(s?.last),
      'Loops - adventFirstApprovedAt': iso(s?.firstApproved),
      'Loops List - Advent': user.bannedAt ? null : ADVENT_LOOPS_LIST,
    };
  });
}

/** Uploads every user. Returns how many went. */
export async function syncUsers(): Promise<number> {
  const rows = await userRows();
  if (rows.length) await syncTable(AIRTABLE_USERS_TABLE, AIRTABLE_USERS_SYNC_ID!, rows);
  return rows.length;
}

// ---------- every 5 minutes ----------

// kept on globalThis so the dev server's reloads don't start a second one
const state = ((globalThis as { __adventAirtable?: { started: boolean; running: boolean } }).__adventAirtable ??= {
  started: false,
  running: false,
});

function tick(): void {
  if (state.running) return;
  state.running = true;
  syncUsers()
    .catch((error) => console.error(`[airtable] users sync failed: ${error}`))
    .finally(() => {
      state.running = false;
    });
}

/** Starts the sync (once per server), if Airtable is set up. */
export function startAirtableSync(): void {
  if (state.started || !airtableConfigured()) return;
  state.started = true;
  tick();
  setInterval(tick, EVERY).unref();
}

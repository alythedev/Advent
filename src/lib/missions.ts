import { asc } from 'drizzle-orm';
import { marked } from 'marked';
import { db, missions, type Mission } from '../db';
import { addDays, FIRST_DATE, TOTAL_DAYS } from './schedule';

/** All the calendar's missions, creating empty drafts for any missing day. */
export async function allMissions(): Promise<Mission[]> {
  const rows = await db.select().from(missions).orderBy(asc(missions.day));
  if (rows.length >= TOTAL_DAYS) return rows;
  await db
    .insert(missions)
    .values(
      Array.from({ length: TOTAL_DAYS }, (_, i) => ({
        day: i + 1,
        date: addDays(FIRST_DATE, i),
        title: `Day ${i + 1}`,
      })),
    )
    .onConflictDoNothing();
  return db.select().from(missions).orderBy(asc(missions.day));
}

/** A mission's guide as HTML. Only admins write guides, so it's trusted. */
export function renderGuide(markdown: string): string {
  return marked.parse(markdown, { async: false });
}

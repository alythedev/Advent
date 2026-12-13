// Site-wide settings kept in the database (edited at /admin).
import { eq } from 'drizzle-orm';
import { db, settings } from '../db';

export async function getSetting(key: string): Promise<string | null> {
  const [row] = await db.select().from(settings).where(eq(settings.key, key)).limit(1);
  return row?.value ?? null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
}

/** The YouTube (or YouTube Music) playlist the platform's music player plays. */
export const MUSIC_PLAYLIST = 'music_playlist';

/** Accepts a playlist link (youtube.com or music.youtube.com) or a bare ID. */
export function parsePlaylistId(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  let id = text;
  try {
    id = new URL(text).searchParams.get('list') ?? '';
  } catch {
    // not a link: treat it as the ID itself
  }
  return /^[A-Za-z0-9_-]{10,64}$/.test(id) ? id : null;
}

/** "true" once organisers open the platform at /admin. Until then the landing
 *  page only takes RSVPs and only admins can sign in. */
export const PLATFORM_OPEN = 'platform_open';

export async function platformOpen(): Promise<boolean> {
  return (await getSetting(PLATFORM_OPEN)) === 'true';
}

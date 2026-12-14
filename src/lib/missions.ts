import { asc } from 'drizzle-orm';
import { marked, type Token, type TokensList } from 'marked';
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

/** One section of a guide: everything from one "# Heading" to the next.
 *  Each section is its own page in the guide; its "## Headings" are the
 *  parts listed under it in the navigation. */
export interface GuideSection {
  title: string;
  html: string;
  parts: { id: string; title: string }[];
}

/** HTML -> plain text, for the names in the navigation */
function plain(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();
}

/** A guide split into its sections (see GuideSection). Anything written
 *  before the first "# Heading" becomes a section called "Introduction"
 *  (or "Guide", if there are no "# Headings" at all). */
export function guideSections(markdown: string): GuideSection[] {
  const tokens = marked.lexer(markdown);
  const groups: { title: string; tokens: Token[] }[] = [];
  for (const token of tokens) {
    if (token.type === 'heading' && token.depth === 1) {
      groups.push({ title: plain(marked.parseInline(token.text, { async: false })), tokens: [token] });
    } else {
      if (!groups.length) {
        if (token.type === 'space') continue;
        groups.push({ title: '', tokens: [] });
      }
      groups.at(-1)!.tokens.push(token);
    }
  }

  return groups.map((group, i) => {
    const parts: GuideSection['parts'] = [];
    const list = Object.assign(group.tokens, { links: tokens.links }) as TokensList;
    const html = marked
      .parser(list, { async: false })
      // give each "## Heading" an id, so the navigation can jump to it
      .replace(/<h2>([\s\S]*?)<\/h2>/g, (_, inner: string) => {
        const id = `part-${i + 1}-${parts.length + 1}`;
        parts.push({ id, title: plain(inner) });
        return `<h2 id="${id}">${inner}</h2>`;
      })
      // links to other sites open in a new tab, so the guide stays open
      .replace(/<a href="(https?:)/g, '<a target="_blank" rel="noopener" href="$1');
    return { title: group.title || (groups.length > 1 ? 'Introduction' : 'Guide'), html, parts };
  });
}

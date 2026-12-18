// ClubAPI (clubapi.hackclub.com, https://clubapi.hackclub.com/openapi.yaml):
// which clubs someone leads or belongs to, by their Slack ID and email (a
// club's records don't always have a Slack ID for everyone, but nearly always
// an email). One request, /person, answers both. Needs CLUBAPI_KEY (a key with Read permission).
import { CLUBAPI_KEY, CLUBAPI_URL } from 'astro:env/server';

export type ClubRole = 'leader' | 'co-leader' | 'member';

export interface ClubLink {
  /** ClubAPI's ID for the club (its Airtable record ID) */
  id: string;
  name: string;
  role: ClubRole;
}

/** Whether there's a key, i.e. whether clubs are turned on at all. */
export const clubsEnabled = Boolean(CLUBAPI_KEY);

interface LeaderMatch { found?: boolean; club_name?: string; club_status?: string; role?: string }
interface MemberMatch { found?: boolean; club_name?: string }
interface PersonResponse {
  leader?: { by_slack?: LeaderMatch; by_email?: Record<string, LeaderMatch> };
  member?: { by_slack?: MemberMatch; by_email?: Record<string, MemberMatch> };
  clubs?: Record<string, { id?: string; fields?: { status?: string } }>;
}

// clubs that stopped meeting don't count
const inactive = (status?: string) => /dormant|closed/i.test(status ?? '');

/**
 * The clubs this person leads, co-leads or belongs to (each club once, as the
 * highest role). Returns null
 * if ClubAPI can't be asked or didn't answer properly, which is different
 * from [] ("no club"): callers must not drop anyone from a club on null.
 */
export async function clubsFor(who: { slackId?: string | null; email?: string | null }): Promise<ClubLink[] | null> {
  if (!CLUBAPI_KEY || (!who.slackId && !who.email)) return null;
  try {
    const url = new URL('person', CLUBAPI_URL.replace(/\/?$/, '/'));
    if (who.slackId) url.searchParams.set('slackid', who.slackId);
    if (who.email) url.searchParams.set('email', who.email);
    const response = await fetch(url, {
      headers: { Authorization: CLUBAPI_KEY },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`ClubAPI said ${response.status}`);
    const body = (await response.json()) as PersonResponse;

    const found = new Map<string, ClubLink>();
    const add = (name: string | undefined, role: ClubRole, status?: string) => {
      const record = name ? body.clubs?.[name] : undefined;
      if (!name || !record?.id || inactive(status ?? record.fields?.status)) return;
      // a leader of a club who's also on its member list is just its leader
      if (!found.has(record.id)) found.set(record.id, { id: record.id, name, role });
    };

    // leaders first, so someone who's both is recorded as a leader
    for (const leader of [body.leader?.by_slack, ...Object.values(body.leader?.by_email ?? {})]) {
      if (leader?.found) add(leader.club_name, leader.role === 'co-leader' ? 'co-leader' : 'leader', leader.club_status);
    }
    for (const member of [body.member?.by_slack, ...Object.values(body.member?.by_email ?? {})]) {
      if (member?.found) add(member.club_name, 'member');
    }
    return [...found.values()];
  } catch (error) {
    console.error(`Couldn't ask ClubAPI about a person: ${error}`);
    return null;
  }
}

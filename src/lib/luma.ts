// Community events from our Luma calendar (luma.com/hack-club-advent).
// Uses the same public list Luma's own calendar page loads, so no API key
// is needed. Checked at most every 10 minutes; if Luma is down we keep
// showing the last list we got.

export const LUMA_URL = 'https://luma.com/hack-club-advent';
const CALENDAR_ID = 'cal-aMsiQGvgqqgIWNz';
const FRESH = 10 * 60_000;

export interface CommunityEvent {
  name: string;
  /** e.g. "5pm EST, 16/12", in the event's own time zone */
  when: string;
  url: string;
}

let cache: { events: CommunityEvent[]; at: number } | null = null;

/** The next few upcoming events, soonest first. */
export async function communityEvents(limit = 3): Promise<CommunityEvent[]> {
  if (cache && Date.now() - cache.at < FRESH) return cache.events.slice(0, limit);
  try {
    const response = await fetch(
      `https://api.lu.ma/calendar/get-items?calendar_api_id=${CALENDAR_ID}&period=future&pagination_limit=20`,
      { signal: AbortSignal.timeout(3000) },
    );
    if (!response.ok) throw new Error(`Luma said ${response.status}`);
    const body = (await response.json()) as {
      entries?: { event?: { name?: string; start_at?: string; timezone?: string; url?: string } }[];
    };
    const events = (body.entries ?? [])
      .map((entry) => entry.event)
      .filter((event) => event?.name && event.start_at)
      .sort((a, b) => Date.parse(a!.start_at!) - Date.parse(b!.start_at!))
      .map((event) => ({
        name: event!.name!,
        when: formatWhen(event!.start_at!, event!.timezone || 'America/New_York'),
        url: event!.url ? `https://luma.com/${event!.url}` : LUMA_URL,
      }));
    cache = { events, at: Date.now() };
    return events.slice(0, limit);
  } catch (error) {
    console.error(`Couldn't get the Luma events: ${error}`);
    return (cache?.events ?? []).slice(0, limit);
  }
}

// "5pm EST, 16/12" (or "5:30pm EST, 16/12")
function formatWhen(iso: string, timeZone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone, hour: 'numeric', minute: '2-digit', hour12: true,
      day: '2-digit', month: '2-digit', timeZoneName: 'short',
    }).formatToParts(new Date(iso)).map((p) => [p.type, p.value]),
  );
  const minute = parts.minute === '00' ? '' : `:${parts.minute}`;
  return `${Number(parts.hour)}${minute}${parts.dayPeriod.toLowerCase()} ${parts.timeZoneName}, ${parts.day}/${parts.month}`;
}

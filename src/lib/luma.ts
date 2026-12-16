// Community events from our Luma calendar (luma.com/hack-club-advent).
// Uses the same public list Luma's own calendar page loads, so no API key
// is needed.
//
// Pages never wait for Luma: they show the last list we got (or "Nothing
// here yet!" before the first one), and a fresh one is fetched in the
// background at most every 10 minutes. If Luma fails (it sometimes answers
// 429, "too many requests"), we wait 5 minutes before asking again, so we
// don't keep hammering it.

export const LUMA_URL = 'https://luma.com/hack-club-advent';
const CALENDAR_ID = 'cal-aMsiQGvgqqgIWNz';
const FRESH = 10 * 60_000;      // how long a list we got is good for
const RETRY_AFTER = 5 * 60_000; // how long to wait after Luma fails

export interface CommunityEvent {
  name: string;
  /** e.g. "5pm EST, 16/12", in the event's own time zone */
  when: string;
  url: string;
}

let events: CommunityEvent[] = [];
let nextCheck = 0;                       // when we may ask Luma again
let checking: Promise<void> | null = null;

/** The next few upcoming events, soonest first. Never waits for Luma. */
export function communityEvents(limit = 3): CommunityEvent[] {
  if (!checking && Date.now() >= nextCheck) {
    checking = refresh().finally(() => { checking = null; });
  }
  return events.slice(0, limit);
}

async function refresh(): Promise<void> {
  try {
    const response = await fetch(
      `https://api2.luma.com/calendar/get-items?calendar_api_id=${CALENDAR_ID}&period=future&pagination_limit=20`,
      {
        // Luma answers 429 to requests that don't say who they are (Node's
        // default), so say we're Advent
        headers: { Accept: 'application/json', 'User-Agent': 'Hack Club Advent (advent.hackclub.com)' },
        signal: AbortSignal.timeout(5000),
      },
    );    if (!response.ok) throw new Error(`Luma said ${response.status}`);
    const body = (await response.json()) as {
      entries?: { event?: { name?: string; start_at?: string; timezone?: string; url?: string } }[];
    };
    events = (body.entries ?? [])
      .map((entry) => entry.event)
      .filter((event) => event?.name && event.start_at && Date.parse(event.start_at) > Date.now() - 3 * 3600_000)
      .sort((a, b) => Date.parse(a!.start_at!) - Date.parse(b!.start_at!))
      .map((event) => ({
        name: event!.name!,
        when: formatWhen(event!.start_at!, event!.timezone || 'America/New_York'),
        url: event!.url ? `https://luma.com/${event!.url}` : LUMA_URL,
      }));
    nextCheck = Date.now() + FRESH;
  } catch (error) {
    console.error(`Couldn't get the Luma events (trying again in 5 minutes): ${error}`);
    nextCheck = Date.now() + RETRY_AFTER;   // keep showing the last list we got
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

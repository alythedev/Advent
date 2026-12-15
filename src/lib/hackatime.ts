// Hackatime (hackatime.hackclub.com): coding time, read from its public
// stats API by Slack ID. People who turned off public stats get a 403.
import { HACKATIME_URL } from 'astro:env/server';

export class HackatimeError extends Error {}

async function get<T>(path: string, params: Record<string, string> = {}): Promise<T> {
  const url = new URL(`/api/v1/users/${path}`, HACKATIME_URL);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  let res: Response;
  try {
    res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new HackatimeError("Hackatime didn't answer. Try again in a minute.");
  }
  if (res.status === 404) {
    throw new HackatimeError("We couldn't find you on Hackatime. Sign up at hackatime.hackclub.com with your Slack account.");
  }
  if (res.status === 403) {
    throw new HackatimeError('Your Hackatime stats are private. Turn on public stats in your Hackatime settings.');
  }
  if (!res.ok) throw new HackatimeError(`Hackatime didn't answer (${res.status}). Try again in a minute.`);
  return res.json() as Promise<T>;
}

/** Names of the person's Hackatime projects. */
export async function listProjects(slackId: string): Promise<string[]> {
  const body = await get<{ projects: string[] }>(`${encodeURIComponent(slackId)}/projects`);
  return body.projects ?? [];
}

// Hackatime's own placeholders, never something you worked on
const IGNORED = new Set(['Other', '<<LAST_PROJECT>>', 'Unknown']);

export interface ProjectOption {
  name: string;
  /** seconds in the window asked for (today's mission, on the submit page) */
  seconds: number;
  /** when you last coded in it (ISO), or null */
  lastActive: string | null;
}

type Details = { projects?: { name: string; total_seconds: number; last_heartbeat: string | null; archived?: boolean }[] };

/**
 * The projects for the picker: only ones with time since `since`, each with
 * the time in it between `start` and `end` and when it was last worked on.
 * Most recent first, archived ones left out.
 */
export async function projectOptions(slackId: string, since: Date, start: Date, end: Date): Promise<ProjectOption[]> {
  const id = encodeURIComponent(slackId);
  const range = (from: Date) => ({ start_date: from.toISOString(), end_date: end.toISOString() });
  const [recent, today] = await Promise.all([
    get<Details>(`${id}/projects/details`, range(since)),
    get<Details>(`${id}/projects/details`, range(start)),
  ]);
  const inWindow = new Map((today.projects ?? []).map((p) => [p.name, p.total_seconds ?? 0]));
  return (recent.projects ?? [])
    .filter((p) => p.name && !IGNORED.has(p.name) && !p.archived && (p.total_seconds ?? 0) > 0)
    .map((p) => ({ name: p.name, seconds: Math.round(inWindow.get(p.name) ?? 0), lastActive: p.last_heartbeat ?? null }))
    .sort((a, b) => (b.lastActive ? Date.parse(b.lastActive) : 0) - (a.lastActive ? Date.parse(a.lastActive) : 0));
}

/** Seconds coded in these projects between `start` and `end`. */
export async function secondsBetween(
  slackId: string,
  projects: string[],
  start: Date,
  end: Date,
): Promise<number> {
  if (!projects.length) return 0;
  const body = await get<{ total_seconds: number }>(`${encodeURIComponent(slackId)}/stats`, {
    start_date: start.toISOString(),
    end_date: end.toISOString(),
    filter_by_project: projects.join(','),
    total_seconds: 'true',
    boundary_aware: 'true',
  });
  return Math.round(body.total_seconds ?? 0);
}

/** "1h 25m" */
export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

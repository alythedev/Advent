// Cachet (cachet.dunkirk.sh): a cache of Hack Club Slack profiles, used for
// people's Slack photo and username, so we never show their real name.

const FRESH = 60 * 60_000;
const names = new Map<string, { name: string | null; at: number }>();

/** Someone's Slack username (display name), or null if Cachet doesn't know it. */
export async function slackUsername(slackId: string): Promise<string | null> {
  const cached = names.get(slackId);
  if (cached && Date.now() - cached.at < FRESH) return cached.name;
  try {
    const response = await fetch(`https://cachet.dunkirk.sh/users/${encodeURIComponent(slackId)}`, {
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) throw new Error(`Cachet said ${response.status}`);
    const body = (await response.json()) as { displayName?: string };
    const name = body.displayName?.trim() || null;
    names.set(slackId, { name, at: Date.now() });
    return name;
  } catch (error) {
    console.error(`Couldn't get ${slackId}'s Slack username: ${error}`);
    return cached?.name ?? null;
  }
}

/** Someone's Slack photo. */
export function slackAvatar(slackId: string): string {
  return `https://cachet.dunkirk.sh/users/${encodeURIComponent(slackId)}/r`;
}

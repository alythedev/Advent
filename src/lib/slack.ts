// Advent's Slack bot (SLACK_BOT_TOKEN, made from slack-manifest.yml).
import { SLACK_ADVENT_CHANNEL, SLACK_BOT_TOKEN } from 'astro:env/server';

type SlackResponse = { ok: boolean; error?: string; [key: string]: unknown };

/** Calls a Slack Web API method as the bot. Resolves with Slack's answer,
 *  which may be { ok: false }; rejects if Slack can't be reached. The
 *  arguments go form-encoded: some methods (users.lookupByEmail) ignore a
 *  JSON body and answer invalid_arguments. */
async function slack(method: string, params: Record<string, string>): Promise<SlackResponse> {
  const response = await fetch(`https://slack.com/api/${method}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${SLACK_BOT_TOKEN}` },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(5000),
  });
  return (await response.json()) as SlackResponse;
}

/** Adds someone to #advent (SLACK_ADVENT_CHANNEL). Resolves true if they've
 *  just been added, false if they were already in it or it didn't work. The
 *  bot must be in the channel. */
async function invite(slackId: string): Promise<boolean> {
  const body = await slack('conversations.invite', { channel: SLACK_ADVENT_CHANNEL, users: slackId });
  // already_in_channel is fine; guests (cant_invite, user_is_restricted)
  // can't be added by a bot
  if (!body.ok && body.error !== 'already_in_channel') {
    console.error(`Couldn't add ${slackId} to #advent: ${body.error}`);
  }
  return body.ok;
}

const enabled = () => Boolean(SLACK_BOT_TOKEN && SLACK_ADVENT_CHANNEL);

/** Adds someone who signed in to #advent. Runs in the background and never
 *  throws: sign-in shouldn't fail or slow down because of Slack. */
export function addToAdventChannel(slackId: string | null | undefined): void {
  if (!enabled() || !slackId) return;
  invite(slackId).catch((error) => console.error(`Couldn't add ${slackId} to #advent: ${error}`));
}

/** Adds whoever has this email in Slack to #advent, and DMs them to say so:
 *  nothing checks that the email was theirs, so they should know why. Runs
 *  in the background and never throws. */
export function addRsvpToAdventChannel(email: string): void {
  if (!enabled()) return;
  (async () => {
    const found = await slack('users.lookupByEmail', { email });
    if (!found.ok) {
      // users_not_found just means they're not in the Slack
      if (found.error !== 'users_not_found') console.error(`Couldn't look up an RSVP in Slack: ${found.error}`);
      return;
    }
    const slackId = (found.user as { id: string }).id;
    if (!(await invite(slackId))) return;
    const sent = await slack('chat.postMessage', {
      channel: slackId,
      text:
        `Hey! You've been added to <#${SLACK_ADVENT_CHANNEL}> because your email was used to RSVP ` +
        `for Advent (https://advent.hackclub.com). If that wasn't you, feel free to leave the channel.`,
    });
    if (!sent.ok) console.error(`Couldn't DM ${slackId} about #advent: ${sent.error}`);
  })().catch((error) => console.error(`Couldn't add an RSVP to #advent: ${error}`));
}

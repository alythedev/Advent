// Hack Club Auth sends people back here after they sign in.
import type { APIRoute } from 'astro';
import { db, users } from '../../db';
import { exchangeCode, fetchIdentity } from '../../lib/hca';
import { startSession } from '../../lib/session';
import { isAdmin } from '../../lib/admin';
import { platformOpen } from '../../lib/settings';
import { addRsvp, cleanEmail } from '../../lib/rsvps';
import { addToAdventChannel } from '../../lib/slack';
import { syncClubs } from '../../lib/clubs';

export const prerender = false;

export const GET: APIRoute = async ({ url, cookies, redirect }) => {
  const state = cookies.get('advent_oauth_state')?.value;
  const timezone = cookies.get('advent_tz')?.value ?? 'UTC';
  cookies.delete('advent_oauth_state', { path: '/auth' });
  cookies.delete('advent_tz', { path: '/auth' });

  const code = url.searchParams.get('code');
  if (!code || !state || url.searchParams.get('state') !== state) {
    return new Response('That sign-in link expired. Go back and try again.', { status: 400 });
  }

  const accessToken = await exchangeCode({
    code,
    redirectUri: new URL('/auth/callback', url).toString(),
  });
  const identity = await fetchIdentity(accessToken);
  // everyone who signs in (or RSVPs by signing in) joins #advent
  addToAdventChannel(identity.slack_id);

  // Before the platform opens only organisers get in. Anyone else is
  // RSVPed with their Hack Club email and sent back to the landing page.
  if (!(await isAdmin({ slackId: identity.slack_id ?? null })) && !(await platformOpen())) {
    const email = cleanEmail(identity.primary_email);
    if (email) await addRsvp(email, timezone);
    return redirect('/?rsvp=thanks');
  }

  const details = {
    slackId: identity.slack_id ?? null,
    email: identity.primary_email ?? null,
    name: [identity.first_name, identity.last_name].filter(Boolean).join(' ') || null,
    verificationStatus: identity.verification_status ?? null,
    yswsEligible: identity.ysws_eligible === true,
  };
  const [user] = await db
    .insert(users)
    // the time zone is only set the first time: it decides when missions open
    .values({ hcaId: identity.id, timezone, ...details })
    .onConflictDoUpdate({ target: users.hcaId, set: details })
    .returning();

  // attach them to their club(s), if ClubAPI knows of any. In the background:
  // sign-in never waits for it, and never fails because of it
  void syncClubs(user!, true);
  await startSession(cookies, user!.id);
  return redirect('/app/');
};

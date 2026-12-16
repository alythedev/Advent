// Runs before every server-rendered page and API route: works out who's
// signed in, and keeps signed-out people out of the platform, everyone but
// admins out of it before it opens, and non-admins out of /admin (the
// Clubs Team may open /admin/clubs).
import { defineMiddleware } from 'astro:middleware';
import type { APIContext, MiddlewareNext } from 'astro';
import { currentUser } from './lib/session';
import { isAdmin, isClubsTeam } from './lib/admin';
import { platformOpen } from './lib/settings';
import { startSlackWorker } from './lib/slackQueue';

// Sent with every page: no other site may show ours in a frame (so nobody
// can trick an organiser into clicking "Open the platform" through one),
// and other sites aren't told which page someone came from.
const SECURITY_HEADERS = {
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "frame-ancestors 'none'",
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Content-Type-Options': 'nosniff',
};

// Pages rendered on request depend on who's asking, so no cache in front of
// us (Cloudflare caches by file extension, .csv included) may keep a copy
// and hand one person's page, or the admin RSVP export, to someone else.
const NO_STORE = 'private, no-store';

export const onRequest = defineMiddleware(async (context, next) => {
  const response = await guard(context, next);
  try {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      if (!response.headers.has(name)) response.headers.set(name, value);   // a stricter one of its own stays
    }
    // screenshots (/uploads/...) are the same for everyone and set their own
    if (!context.isPrerendered && !context.url.pathname.startsWith('/uploads/')) {
      response.headers.set('Cache-Control', NO_STORE);
    }
  } catch {
    // some responses' headers can't be changed: send them as they are
  }
  return response;
});

async function guard(context: APIContext, next: MiddlewareNext): Promise<Response> {
  context.locals.user = null;
  context.locals.isAdmin = false;
  context.locals.isClubsTeam = false;
  // prerendered pages (the landing page) are built ahead of time: no user
  if (context.isPrerendered) return next();
  // the Slack bot's queue and its once-a-minute checks (started once)
  startSlackWorker();

  const user = await currentUser(context.cookies);
  context.locals.user = user;
  context.locals.isAdmin = await isAdmin(user);
  // Clubs Team members only get /admin/clubs. (They have no early access to
  // the platform: before it opens they can't sign in, like anyone else.)
  context.locals.isClubsTeam = !context.locals.isAdmin && (await isClubsTeam(user));

  const path = context.url.pathname;
  if (path.startsWith('/admin')) {
    if (!user) return context.redirect('/auth/login');
    const clubsPage = path === '/admin/clubs' || path.startsWith('/admin/clubs/');
    if (!context.locals.isAdmin && !(context.locals.isClubsTeam && clubsPage)) {
      return new Response('Not found', { status: 404 });
    }
    return next();
  }

  const platform = path.startsWith('/app') || path.startsWith('/api/uploads') || path.startsWith('/api/model-files');
  if (platform && !context.locals.isAdmin && !(await platformOpen())) {
    // not open yet (switch at /admin): back to the landing page's RSVP box
    return context.redirect('/');
  }
  if (platform && !user) return context.redirect('/auth/login');
  return next();
}

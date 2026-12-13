// Runs before every server-rendered page and API route: works out who's
// signed in, and keeps signed-out people out of the platform, everyone but
// admins out of it before it opens, and non-admins out of /admin.
import { defineMiddleware } from 'astro:middleware';
import { currentUser } from './lib/session';
import { isAdmin } from './lib/admin';
import { platformOpen } from './lib/settings';

export const onRequest = defineMiddleware(async (context, next) => {
  context.locals.user = null;
  context.locals.isAdmin = false;
  // prerendered pages (the landing page) are built ahead of time: no user
  if (context.isPrerendered) return next();

  const user = await currentUser(context.cookies);
  context.locals.user = user;
  context.locals.isAdmin = await isAdmin(user);

  const path = context.url.pathname;
  if (path.startsWith('/admin')) {
    if (!user) return context.redirect('/auth/login');
    if (!context.locals.isAdmin) return new Response('Not found', { status: 404 });
    return next();
  }

  const platform = path.startsWith('/app') || path.startsWith('/api/uploads');
  if (platform && !context.locals.isAdmin && !(await platformOpen())) {
    // not open yet (switch at /admin): back to the landing page's RSVP box
    return context.redirect('/');
  }
  if (platform && !user) return context.redirect('/auth/login');
  return next();
});

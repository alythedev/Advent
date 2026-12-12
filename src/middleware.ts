// Runs before every server-rendered page and API route: works out who's
// signed in, and keeps signed-out people out of the platform and
// non-admins out of /admin.
import { defineMiddleware } from 'astro:middleware';
import { currentUser } from './lib/session';
import { isAdmin } from './lib/admin';

export const onRequest = defineMiddleware(async (context, next) => {
  context.locals.user = null;
  context.locals.isAdmin = false;
  // prerendered pages (the landing page) are built ahead of time: no user
  if (context.isPrerendered) return next();

  const user = await currentUser(context.cookies);
  context.locals.user = user;
  context.locals.isAdmin = isAdmin(user);

  const path = context.url.pathname;
  const needsUser = path.startsWith('/app') || path.startsWith('/admin') || path.startsWith('/api/uploads');
  if (needsUser && !user) return context.redirect('/auth/login');
  if (path.startsWith('/admin') && !context.locals.isAdmin) {
    return new Response('Not found', { status: 404 });
  }
  return next();
});

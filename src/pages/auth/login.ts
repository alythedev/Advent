// Start signing in with Hack Club Auth.
// /auth/login?tz=Europe/London&email=... (the landing page's sign-up form
// sends both). Without tz, a tiny page asks the browser for it first.
// /auth/login?address=1&return_to=/app/... also asks Hack Club Auth for
// their address (the submit page sends people here, as Fallen does), and
// works when they're already signed in.
import type { APIRoute } from 'astro';
import { authorizeUrl } from '../../lib/hca';
import { isValidTimeZone } from '../../lib/schedule';
import { randomToken, safeReturnTo } from '../../lib/session';

export const prerender = false;

export const GET: APIRoute = ({ url, cookies, redirect, locals }) => {
  const address = url.searchParams.has('address');
  if (locals.user && !address) return redirect('/app/');

  const tz = url.searchParams.get('tz') ?? '';
  if (!tz) {
    // add the browser's time zone and come back
    return new Response(
      `<!DOCTYPE html><meta charset="utf-8"><title>Signing in…</title>` +
        `<script>const u=new URL(location.href);` +
        `u.searchParams.set('tz',Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC');` +
        `location.replace(u)</script>` +
        `<noscript>Advent needs JavaScript to sign in.</noscript>`,
      { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    );
  }

  const state = randomToken(24);
  const opts = { path: '/auth', httpOnly: true, secure: import.meta.env.PROD, sameSite: 'lax' as const, maxAge: 600 };
  cookies.set('advent_oauth_state', state, opts);
  cookies.set('advent_tz', isValidTimeZone(tz) ? tz : 'UTC', opts);
  const returnTo = safeReturnTo(url.searchParams.get('return_to'));
  if (returnTo) cookies.set('advent_return_to', returnTo, opts);
  else cookies.delete('advent_return_to', { path: '/auth' });

  const email = url.searchParams.get('email')?.trim();
  return redirect(
    authorizeUrl({
      redirectUri: new URL('/auth/callback', url).toString(),
      state,
      loginHint: email || undefined,
      address,
    }),
  );
};

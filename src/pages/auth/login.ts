// Start signing in with Hack Club Auth.
// /auth/login?tz=Europe/London&email=... (the landing page's sign-up form
// sends both). Without tz, a tiny page asks the browser for it first.
import type { APIRoute } from 'astro';
import { authorizeUrl } from '../../lib/hca';
import { isValidTimeZone } from '../../lib/schedule';
import { randomToken } from '../../lib/session';

export const prerender = false;

export const GET: APIRoute = ({ url, cookies, redirect, locals }) => {
  if (locals.user) return redirect('/app/');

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

  const email = url.searchParams.get('email')?.trim();
  return redirect(
    authorizeUrl({
      redirectUri: new URL('/auth/callback', url).toString(),
      state,
      loginHint: email || undefined,
    }),
  );
};

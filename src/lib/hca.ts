// Hack Club Auth (auth.hackclub.com): OAuth 2 / OpenID Connect sign-in.
// Docs: https://auth.hackclub.com/docs/oidc-guide
import { HCA_CLIENT_ID, HCA_CLIENT_SECRET, HCA_ISSUER, HCA_SCOPE } from 'astro:env/server';

export function authorizeUrl(opts: { redirectUri: string; state: string; loginHint?: string }): string {
  const params = new URLSearchParams({
    client_id: HCA_CLIENT_ID,
    redirect_uri: opts.redirectUri,
    response_type: 'code',
    scope: HCA_SCOPE,
    state: opts.state,
  });
  if (opts.loginHint) params.set('login_hint', opts.loginHint);
  return `${HCA_ISSUER}/oauth/authorize?${params}`;
}

export async function exchangeCode(opts: { code: string; redirectUri: string }): Promise<string> {
  const res = await fetch(`${HCA_ISSUER}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_id: HCA_CLIENT_ID,
      client_secret: HCA_CLIENT_SECRET,
      redirect_uri: opts.redirectUri,
      code: opts.code,
      grant_type: 'authorization_code',
    }),
  });
  if (!res.ok) throw new Error(`Hack Club Auth token exchange failed: ${res.status} ${await res.text()}`);
  const body = (await res.json()) as { access_token?: string };
  if (!body.access_token) throw new Error('Hack Club Auth returned no access token');
  return body.access_token;
}

/** What /api/v1/me returns. Fields only appear for granted scopes, and
 *  blank or false values are left out (so ysws_eligible is missing when false). */
export interface HcaIdentity {
  id: string;
  first_name?: string;
  last_name?: string;
  primary_email?: string;
  slack_id?: string;
  verification_status?: 'needs_submission' | 'pending' | 'verified' | 'ineligible';
  ysws_eligible?: boolean;
}

export async function fetchIdentity(accessToken: string): Promise<HcaIdentity> {
  const res = await fetch(`${HCA_ISSUER}/api/v1/me`, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`Hack Club Auth /api/v1/me failed: ${res.status} ${await res.text()}`);
  const body = (await res.json()) as { identity?: HcaIdentity };
  if (!body.identity?.id) throw new Error('Hack Club Auth returned no identity');
  return body.identity;
}

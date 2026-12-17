// POST {repo} -> the pre-ship checks for a hardware mission's GitHub repo
// (src/lib/shipChecks.ts), for the submit page's checklist. Sending the form
// runs them again, so this is only to show them early.
import type { APIRoute } from 'astro';
import { githubRepo } from '../../lib/submissions';
import { hardwareChecks } from '../../lib/shipChecks';

export const prerender = false;

// each person can check a few times a minute, so nobody can use up what
// GitHub lets us ask (src/lib/shipChecks.ts)
const LIMIT = 15;
const PER = 5 * 60_000;
const asked = ((globalThis as { __adventShipCheckUses?: Map<string, number[]> }).__adventShipCheckUses ??= new Map<string, number[]>());

export const POST: APIRoute = async ({ request, locals }) => {
  const user = locals.user!; // the middleware only lets signed-in people here
  const now = Date.now();
  const recent = (asked.get(user.id) ?? []).filter((at) => now - at < PER);
  if (recent.length >= LIMIT) {
    return Response.json({ error: "That's a lot of checks: wait a few minutes, then check again." }, { status: 429 });
  }
  asked.set(user.id, [...recent, now]);
  if (asked.size > 5000) for (const [id, times] of asked) if (times.every((at) => now - at >= PER)) asked.delete(id);

  if (Number(request.headers.get('content-length') ?? 0) > 2000) {
    return Response.json({ error: 'Paste your GitHub repo link (github.com/you/project).' }, { status: 400 });
  }
  const body = (await request.json().catch(() => null)) as { repo?: string } | null;
  let repo: { owner: string; repo: string } | null = null;
  try {
    repo = githubRepo(String(body?.repo ?? '').trim());
  } catch {
    repo = null;
  }
  if (!repo) return Response.json({ error: 'Paste your GitHub repo link (github.com/you/project).' }, { status: 400 });
  return Response.json({ checks: await hardwareChecks(repo.owner, repo.repo) });
};

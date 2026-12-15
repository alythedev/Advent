// /git/<submission id>.git/...: a CAD submission as a read-only git repo, for
// Ari to clone (see src/lib/gitrepo.ts). Public like any repo link, but only
// someone who has a submission's ID can find it.
import type { APIRoute } from 'astro';
import { and, eq } from 'drizzle-orm';
import { db, missions, submissions } from '../../../db';
import { buildCadRepo, serveRepoFile } from '../../../lib/gitrepo';

export const prerender = false;

const SUBMISSION_ID = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\.git)?$/i;

const notFound = () => new Response('Not found', { status: 404 });

export const GET: APIRoute = async ({ params }) => {
  const id = SUBMISSION_ID.exec(params.repo ?? '')?.[1];
  if (!id) return notFound();

  const [row] = await db
    .select({ s: submissions, title: missions.title })
    .from(submissions)
    .innerJoin(missions, eq(missions.day, submissions.day))
    .where(and(eq(submissions.id, id), eq(missions.cad, true)))
    .limit(1);
  if (!row) return notFound();
  const { s, title } = row;

  const file = serveRepoFile(
    buildCadRepo({
      day: s.day,
      missionTitle: title,
      description: s.description,
      printablesUrl: s.codeUrl,
      screenshotUrl: s.screenshotUrl,
      hackatimeProjects: s.hackatimeProjects,
      hackatimeSeconds: s.hackatimeSeconds,
      submittedAt: s.submittedAt,
    }),
    params.path ?? '',
  );
  if (!file) return notFound();
  return new Response(file.body, { headers: { 'Content-Type': file.type } });
};

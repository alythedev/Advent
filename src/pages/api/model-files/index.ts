// FilePond's server end for CAD files (its FormPostStore; see
// src/lib/modelFiles.ts). The files themselves are kept in R2.
// POST a file (multipart, under "modelFiles") -> its ID, as plain text
// GET or HEAD ?id=<id> -> one of your files back (FilePond shows the files you
//   already sent when you send it again after "changes")
// DELETE ?id=<id> -> removes it, if it isn't on a submission yet
import type { APIRoute } from 'astro';
import { and, eq, isNull } from 'drizzle-orm';
import { db, modelFiles } from '../../../db';
import { cleanName, isStepName, looksLikeStep, MAX_MODEL_BYTES, MAX_MODEL_FILES, modelKey } from '../../../lib/modelFiles';
import { randomToken } from '../../../lib/session';
import { deleteObject, getObject, NOT_SET_UP, putObject, storageConfigured } from '../../../lib/storage';

export const prerender = false;

const text = (message: string, status = 200) => new Response(message, { status, headers: { 'Content-Type': 'text/plain' } });

export const POST: APIRoute = async ({ request, locals }) => {
  const user = locals.user!; // the middleware only lets signed-in people here
  if (!storageConfigured()) return text(NOT_SET_UP, 503);

  if (Number(request.headers.get('content-length')) > MAX_MODEL_BYTES + 64 * 1024) {
    return text('Files can be up to 50 MB.', 413);
  }
  const form = await request.formData().catch(() => null);
  const file = form?.getAll('modelFiles').find((v): v is File => typeof v !== 'string');
  if (!file) return text('No file came through. Try again.', 400);

  const name = cleanName(file.name);
  if (!name) return text("That isn't a CAD file we take: STEP, STL, 3MF, OBJ, F3D, FCStd, Solidworks or ZIP.", 400);
  if (file.size === 0 || file.size > MAX_MODEL_BYTES) return text('Files can be up to 50 MB.', 413);

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isStepName(name) && !looksLikeStep(bytes)) {
    return text("That doesn't look like a STEP file. Export it again as STEP (.step).", 400);
  }

  // unsent uploads per person are capped, so the bucket can't be filled up
  const pending = await db
    .select({ id: modelFiles.id })
    .from(modelFiles)
    .where(and(eq(modelFiles.userId, user.id), isNull(modelFiles.submissionId)));
  if (pending.length >= MAX_MODEL_FILES * 2) {
    return text('Too many files waiting to be sent. Remove some first.', 429);
  }

  const id = randomToken(16);
  const key = modelKey(id, name);
  await putObject(key, bytes, 'application/octet-stream');
  await db.insert(modelFiles).values({ id, userId: user.id, name, size: bytes.length, key });
  return text(id);
};

async function ownFile(id: string | null, userId: string) {
  if (!id) return null;
  const [row] = await db
    .select()
    .from(modelFiles)
    .where(and(eq(modelFiles.id, id), eq(modelFiles.userId, userId)))
    .limit(1);
  return row ?? null;
}

const download = (name: string, size: number) => ({
  'Content-Type': 'application/octet-stream',
  'Content-Length': String(size),
  'Content-Disposition': `attachment; filename="${name.replace(/"/g, '')}"`,
});

export const HEAD: APIRoute = async ({ url, locals }) => {
  const row = await ownFile(url.searchParams.get('id'), locals.user!.id);
  if (!row) return new Response(null, { status: 404 });
  return new Response(null, { headers: download(row.name, row.size) });
};

export const GET: APIRoute = async ({ url, locals }) => {
  const row = await ownFile(url.searchParams.get('id'), locals.user!.id);
  const data = row && (await getObject(row.key));
  if (!row || !data) return text('Not found', 404);
  return new Response(new Uint8Array(data), { headers: download(row.name, data.length) });
};

export const DELETE: APIRoute = async ({ url, locals }) => {
  const row = await ownFile(url.searchParams.get('id'), locals.user!.id);
  // a file already on a submission stays until the submission is sent again
  // without it (src/lib/submissions.ts)
  if (row && !row.submissionId) {
    await db.delete(modelFiles).where(eq(modelFiles.id, row.id));
    await deleteObject(row.key).catch(() => {});
  }
  return new Response(null, { status: 200 });
};

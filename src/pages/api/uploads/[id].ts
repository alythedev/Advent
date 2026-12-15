// PUT the picture itself (see src/lib/storage.ts): it's put in R2. Only to an
// upload this person started, only once.
import type { APIRoute } from 'astro';
import { and, eq, isNull } from 'drizzle-orm';
import { db, screenshots } from '../../../db';
import { IMAGE_TYPES, looksLike, MAX_IMAGE_BYTES, NOT_SET_UP, putObject, screenshotKey, storageConfigured } from '../../../lib/storage';

export const prerender = false;

export const PUT: APIRoute = async ({ params, request, locals }) => {
  const user = locals.user!; // the middleware only lets signed-in people here
  const [row] = await db
    .select({ type: screenshots.type })
    .from(screenshots)
    .where(and(eq(screenshots.id, params.id!), eq(screenshots.userId, user.id), isNull(screenshots.data), isNull(screenshots.storedAt)))
    .limit(1);
  if (!row) return Response.json({ error: "That upload has expired. Pick the picture again." }, { status: 404 });

  const type = row.type as keyof typeof IMAGE_TYPES;
  if (request.headers.get('content-type') !== type) {
    return Response.json({ error: 'Screenshots must be PNG, JPEG, WebP or GIF.' }, { status: 400 });
  }
  if (Number(request.headers.get('content-length')) > MAX_IMAGE_BYTES) {
    return Response.json({ error: 'Screenshots can be up to 8 MB.' }, { status: 413 });
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) {
    return Response.json({ error: 'Screenshots can be up to 8 MB.' }, { status: 413 });
  }
  if (!looksLike(type, bytes)) {
    return Response.json({ error: "That file doesn't look like a picture. Try a PNG or JPEG." }, { status: 400 });
  }

  if (!storageConfigured()) return Response.json({ error: NOT_SET_UP }, { status: 503 });
  await putObject(screenshotKey(params.id!, type), bytes, type);
  await db.update(screenshots).set({ storedAt: new Date() }).where(eq(screenshots.id, params.id!));
  return new Response(null, { status: 204 });
};

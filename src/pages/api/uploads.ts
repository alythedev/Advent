// POST {type, size} -> a presigned URL to upload one screenshot to.
import type { APIRoute } from 'astro';
import { IMAGE_TYPES, MAX_IMAGE_BYTES, presignScreenshot, storageConfigured } from '../../lib/storage';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
  const user = locals.user!; // the middleware only lets signed-in people here
  if (!storageConfigured()) return Response.json({ error: 'Screenshot uploads are not set up yet.' }, { status: 503 });

  const body = (await request.json().catch(() => null)) as { type?: string; size?: number } | null;
  const type = body?.type;
  const size = Number(body?.size);
  if (!type || !(type in IMAGE_TYPES)) {
    return Response.json({ error: 'Screenshots must be PNG, JPEG, WebP or GIF.' }, { status: 400 });
  }
  if (!Number.isInteger(size) || size <= 0 || size > MAX_IMAGE_BYTES) {
    return Response.json({ error: 'Screenshots can be up to 8 MB.' }, { status: 400 });
  }
  return Response.json(await presignScreenshot(user.id, type as keyof typeof IMAGE_TYPES, size));
};

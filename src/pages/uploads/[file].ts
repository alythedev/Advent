// A screenshot kept in our database (see src/lib/storage.ts), at
// /uploads/<id>.<extension>. Public, so reviewers on Ari can see it.
import type { APIRoute } from 'astro';
import { and, eq, isNotNull } from 'drizzle-orm';
import { db, screenshots } from '../../db';
import { IMAGE_TYPES } from '../../lib/storage';

export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
  const match = /^([A-Za-z0-9_-]+)\.(png|jpg|webp|gif)$/.exec(params.file ?? '');
  if (!match) return new Response('Not found', { status: 404 });
  const [row] = await db
    .select({ type: screenshots.type, data: screenshots.data })
    .from(screenshots)
    .where(and(eq(screenshots.id, match[1]), isNotNull(screenshots.data)))
    .limit(1);
  // the extension has to match too
  if (!row?.data || IMAGE_TYPES[row.type as keyof typeof IMAGE_TYPES] !== match[2]) {
    return new Response('Not found', { status: 404 });
  }
  return new Response(new Uint8Array(row.data), {
    headers: {
      'Content-Type': row.type,
      'Content-Length': String(row.data.length),
      // never changes: browsers (and Cloudflare) can keep it for a year
      'Cache-Control': 'public, max-age=31536000, immutable',
      // just a picture: nothing in it may run
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    },
  });
};

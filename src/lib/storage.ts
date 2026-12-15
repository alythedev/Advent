// Screenshots. Two ways to keep them:
// - an S3-compatible bucket, when the S3_ settings are filled in: the browser
//   uploads straight to it with a short-lived presigned URL
// - otherwise, our own database (the "screenshots" table): the browser
//   uploads to /api/uploads/<id> and the picture is served at
//   /uploads/<id>.<extension>. Nothing to set up.
// Either way the browser does the same thing: ask /api/uploads where to put
// the file, PUT it there, then send the public URL with the form.
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  S3_ACCESS_KEY_ID,
  S3_BUCKET,
  S3_ENDPOINT,
  S3_PUBLIC_URL,
  S3_REGION,
  S3_SECRET_ACCESS_KEY,
} from 'astro:env/server';
import { and, eq, isNotNull } from 'drizzle-orm';
import { db, screenshots } from '../db';
import { randomToken } from './session';

export const IMAGE_TYPES = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
} as const;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB

let client: S3Client | null = null;

export function storageConfigured(): boolean {
  return Boolean(S3_ENDPOINT && S3_BUCKET && S3_ACCESS_KEY_ID && S3_SECRET_ACCESS_KEY && S3_PUBLIC_URL);
}

function s3(): S3Client {
  client ??= new S3Client({
    endpoint: S3_ENDPOINT,
    region: S3_REGION,
    forcePathStyle: true,
    credentials: { accessKeyId: S3_ACCESS_KEY_ID!, secretAccessKey: S3_SECRET_ACCESS_KEY! },
  });
  return client;
}

/** A URL the browser can PUT the image to, and where it'll be public after.
 *  origin: the address this site is being visited at (for the database way). */
export async function startScreenshotUpload(userId: string, type: keyof typeof IMAGE_TYPES, size: number, origin: string) {
  if (!storageConfigured()) {
    const id = randomToken(12);
    await db.insert(screenshots).values({ id, userId, type });
    return { uploadUrl: `/api/uploads/${id}`, publicUrl: `${origin}/uploads/${id}.${IMAGE_TYPES[type]}` };
  }
  const key = `screenshots/${userId}/${randomToken(12)}.${IMAGE_TYPES[type]}`;
  const uploadUrl = await getSignedUrl(
    s3(),
    new PutObjectCommand({ Bucket: S3_BUCKET, Key: key, ContentType: type, ContentLength: size }),
    { expiresIn: 300 },
  );
  return { uploadUrl, publicUrl: `${S3_PUBLIC_URL!.replace(/\/$/, '')}/${key}` };
}

/** Only accept screenshots this person uploaded (to our bucket, or our database). */
export async function isOurScreenshot(url: string, userId: string): Promise<boolean> {
  // the database way: /uploads/<id>.<extension> on this site, uploaded by them
  const local = /^https?:\/\/[^/]+\/uploads\/([A-Za-z0-9_-]+)\.(png|jpg|webp|gif)$/.exec(url);
  if (local) {
    const host = new URL(url).hostname;
    if (host !== new URL(import.meta.env.SITE).hostname && host !== 'localhost' && host !== '127.0.0.1') return false;
    const [row] = await db
      .select({ id: screenshots.id })
      .from(screenshots)
      .where(and(eq(screenshots.id, local[1]), eq(screenshots.userId, userId), isNotNull(screenshots.data)))
      .limit(1);
    return Boolean(row);
  }
  if (!S3_PUBLIC_URL) return false;
  const base = `${S3_PUBLIC_URL.replace(/\/$/, '')}/screenshots/${userId}/`;
  // just a file name after the person's folder: no "../" or extra folders
  return url.startsWith(base) && /^[A-Za-z0-9_-]+\.(png|jpg|webp|gif)$/.test(url.slice(base.length));
}

/** Whether these bytes really start like a picture of this type. */
export function looksLike(type: keyof typeof IMAGE_TYPES, bytes: Uint8Array): boolean {
  const starts = (...b: number[]) => b.every((v, i) => bytes[i] === v);
  switch (type) {
    case 'image/png': return starts(0x89, 0x50, 0x4e, 0x47);
    case 'image/jpeg': return starts(0xff, 0xd8, 0xff);
    case 'image/gif': return starts(0x47, 0x49, 0x46, 0x38);
    case 'image/webp': return starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  }
}

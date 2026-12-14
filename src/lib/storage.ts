// Screenshots: the browser uploads straight to an S3-compatible bucket
// with a short-lived presigned URL, so files never pass through the server.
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

/** A URL the browser can PUT the image to, and where it'll be public after. */
export async function presignScreenshot(userId: string, type: keyof typeof IMAGE_TYPES, size: number) {
  const key = `screenshots/${userId}/${randomToken(12)}.${IMAGE_TYPES[type]}`;
  const uploadUrl = await getSignedUrl(
    s3(),
    new PutObjectCommand({ Bucket: S3_BUCKET, Key: key, ContentType: type, ContentLength: size }),
    { expiresIn: 300 },
  );
  return { uploadUrl, publicUrl: `${S3_PUBLIC_URL!.replace(/\/$/, '')}/${key}` };
}

/** Only accept screenshots this person uploaded to our own bucket. */
export function isOurScreenshot(url: string, userId: string): boolean {
  if (!S3_PUBLIC_URL) return false;
  const base = `${S3_PUBLIC_URL.replace(/\/$/, '')}/screenshots/${userId}/`;
  // just a file name after the person's folder: no "../" or extra folders
  return url.startsWith(base) && /^[A-Za-z0-9_-]+\.(png|jpg|webp|gif)$/.test(url.slice(base.length));
}

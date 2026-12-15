// Moves screenshots still kept in the database (from before R2) into R2, at
// the same place new ones go (screenshots/<id>.<extension>), then empties
// them out of the database and gives the space back. Their addresses
// (/uploads/<id>.<extension>) don't change. `pnpm start` runs it after the
// migrations; once everything is moved it does nothing.
import { HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import postgres from 'postgres';

try {
  process.loadEnvFile();
} catch {}

const { DATABASE_URL, S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_REGION = 'auto' } = process.env;
if (!(S3_ENDPOINT && S3_BUCKET && S3_ACCESS_KEY_ID && S3_SECRET_ACCESS_KEY)) {
  console.warn("R2 isn't set up (S3_ settings), so screenshots in the database stay there for now.");
  process.exit(0);
}

const EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const s3 = new S3Client({
  endpoint: S3_ENDPOINT,
  region: S3_REGION,
  forcePathStyle: true,
  credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY },
});
const sql = postgres(DATABASE_URL, { max: 1, onnotice: () => {} });

let moved = 0;
let failed = 0;
let lastId = ''; // ids are compared as text, and every id is after ''
try {
  // one at a time, so a big backlog never has to fit in memory
  for (;;) {
    const [row] = await sql`
      select id, type, data from screenshots
      where data is not null and id > ${lastId}
      order by id limit 1`;
    if (!row) break;
    lastId = row.id;
    const key = `screenshots/${row.id}.${EXTENSIONS[row.type] ?? 'bin'}`;
    try {
      await s3.send(new PutObjectCommand({ Bucket: S3_BUCKET, Key: key, Body: row.data, ContentType: row.type }));
      // only empty it out once R2 really has it
      const head = await s3.send(new HeadObjectCommand({ Bucket: S3_BUCKET, Key: key }));
      if (head.ContentLength !== row.data.length) throw new Error(`size mismatch for ${key}`);
      await sql`update screenshots set data = null, stored_at = now() where id = ${row.id}`;
      moved++;
    } catch (error) {
      failed++;
      console.error(`Couldn't move screenshot ${row.id} to R2:`, error.message);
    }
  }
  if (moved) {
    // emptied rows keep their space until the table is rewritten
    await sql`vacuum full screenshots`;
    console.log(`Moved ${moved} screenshot(s) from the database to R2.`);
  }
  if (failed) console.error(`${failed} screenshot(s) couldn't be moved; they stay in the database and are tried again next start.`);
} finally {
  await sql.end();
}

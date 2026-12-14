// /admin/rsvps.csv: every RSVP, for emailing people when the platform opens.
// (The middleware keeps non-admins out of /admin.)
import type { APIRoute } from 'astro';
import { asc } from 'drizzle-orm';
import { db, rsvps } from '../../db';

export const prerender = false;

// quotes a value for CSV (and stops spreadsheets treating it as a formula)
function cell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export const GET: APIRoute = async () => {
  const rows = await db.select().from(rsvps).orderBy(asc(rsvps.createdAt));
  const lines = [
    'email,timezone,rsvped_at',
    ...rows.map((r) => [r.email, r.timezone ?? '', r.createdAt.toISOString()].map(cell).join(',')),
  ];
  return new Response(lines.join('\n') + '\n', {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="advent-rsvps.csv"',
      // never kept by Cloudflare or any other shared cache (the middleware
      // says so too; this file must not depend on it)
      'Cache-Control': 'private, no-store',
    },
  });
};

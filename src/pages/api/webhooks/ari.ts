// Ari calls this when a review changes. Set its URL in Ari to
// https://advent.hackclub.com/api/webhooks/ari
import type { APIRoute } from 'astro';
import { Ari, type AriWebhookEvent } from '@hackclub/ari';
import { ARI_WEBHOOK_SECRET } from 'astro:env/server';
import { eq } from 'drizzle-orm';
import { ariDeliveries, db, submissions } from '../../../db';

export const prerender = false;

type Status = (typeof submissions.$inferSelect)['status'];

const decisions: Partial<Record<AriWebhookEvent['event'], Status>> = {
  'review.approved': 'approved',
  'review.changes': 'changes',
  'review.rejected': 'rejected',
  // a decision was undone: back to waiting
  'review.reverted': 'in_review',
  'review.requeued': 'in_review',
};

const handler = ARI_WEBHOOK_SECRET
  ? Ari.webhooks.createHandler({
      secret: ARI_WEBHOOK_SECRET,
      async on_event(event, { delivery_id }) {
        const name = event.event === 'unknown' ? event.event_name : event.event;
        await db.transaction(async (tx) => {
          // a delivery Ari resends after a timeout is only applied once
          const fresh = await tx
            .insert(ariDeliveries)
            .values({ deliveryId: delivery_id, event: name })
            .onConflictDoNothing()
            .returning();
          if (!fresh.length || event.event === 'unknown') return;

          const status = decisions[event.event];
          if (status) {
            const note = 'review' in event ? event.review.note_to_maker || null : null;
            await tx
              .update(submissions)
              .set({
                status,
                ariId: event.id,
                reviewNote: status === 'in_review' ? null : note,
                reviewedAt: status === 'in_review' ? null : new Date(),
              })
              .where(eq(submissions.id, event.external_id));
          } else if (event.event === 'review.fraud' && event.fraud.verdict === 'failed') {
            console.warn('[ari] fraud check failed', event.external_id, event.fraud.checks);
          }
        });
      },
    })
  : null;

export const POST: APIRoute = ({ request }) =>
  handler ? handler(request) : new Response('Ari webhooks are not set up', { status: 503 });

// Ari only POSTs here. A GET is someone checking the address (a browser, an
// uptime check, or Ari testing the destination URL): just say it's here.
export const GET: APIRoute = () =>
  new Response('This is where Ari sends review updates (by POST).', {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });

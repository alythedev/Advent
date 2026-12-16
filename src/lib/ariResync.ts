// Sending every open submission to Ari again, as it would be sent today.
// Why: ships sent before 2026-12-16 carried time Ari also measures itself
// (program_minutes, and minutes on CAD journal entries), so Ari counted the
// same work two or three times. Ari keeps a ship's time from when it was
// sent, and refuses an update to a ship still in its queue, so each one is
// withdrawn and sent again (sendToAri's replace).
//
// It runs in the background, one ship at a time, so a slow page or a second
// click can't start it twice. Advent is one Node process, so the state here
// is the only copy.
import { and, eq, isNotNull } from 'drizzle-orm';
import { db, submissions } from '../db';
import { sendToAri } from './ari';

export interface ResyncState {
  running: boolean;
  total: number;
  done: number;
  /** the submission Ari refused, which stopped the run (its ariError says why) */
  failedId: string | null;
  /** held in Ari (a decision waiting in second pass): neither withdrawn nor
   *  sent, so left as it was. Return each to the queue in Ari, then run again. */
  skippedIds: string[];
  startedAt: Date | null;
  finishedAt: Date | null;
}

let state: ResyncState = {
  running: false, total: 0, done: 0, failedId: null, skippedIds: [], startedAt: null, finishedAt: null,
};

export function resyncState(): ResyncState {
  return { ...state };
}

/** Submissions Ari has and hasn't decided on: the ones a resend can correct. */
export async function openInAri(): Promise<{ id: string }[]> {
  return db
    .select({ id: submissions.id })
    .from(submissions)
    .where(and(eq(submissions.status, 'in_review'), isNotNull(submissions.ariId)));
}

/** Start the run, unless one is going. Resolves once it has started. */
export async function startResync(): Promise<boolean> {
  if (state.running) return false;
  state = { running: true, total: 0, done: 0, failedId: null, skippedIds: [], startedAt: new Date(), finishedAt: null };
  try {
    const ids = await openInAri();
    state.total = ids.length;
    void run(ids.map((r) => r.id));
  } catch (error) {
    console.error('[ari] resync could not start', error);
    state.running = false;
    state.finishedAt = new Date();
  }
  return true;
}

async function run(ids: string[]): Promise<void> {
  try {
    for (const id of ids) {
      // stop at the first one Ari doesn't take, so a problem leaves at most
      // one ship withdrawn rather than all of them
      const ok = await sendToAri(id, {
        replace: true,
        updateMessage: "Sent again with corrected time: Advent no longer adds time Ari measures itself.",
      });
      if (!ok) {
        // already_queued after the withdrawal found nothing open (not_queued):
        // Ari is holding it in second pass. Nothing was withdrawn, so it's
        // safe to leave it and go on.
        const [row] = await db.select({ e: submissions.ariError }).from(submissions).where(eq(submissions.id, id));
        if (row?.e?.includes('already_queued')) {
          state.skippedIds.push(id);
          continue;
        }
        state.failedId = id;
        break;
      }
      state.done++;
    }
  } catch (error) {
    console.error('[ari] resync stopped', error);
  } finally {
    state.running = false;
    state.finishedAt = new Date();
    console.info(
      `[ari] resync finished: ${state.done}/${state.total}` +
        (state.skippedIds.length ? `, ${state.skippedIds.length} held in Ari: ${state.skippedIds.join(', ')}` : '') +
        (state.failedId ? `, stopped at ${state.failedId}` : ''),
    );
  }
}

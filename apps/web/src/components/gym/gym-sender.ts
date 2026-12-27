import type { SendResult } from '@/app/(app)/gym/actions';
import type { FinishedSession } from '@/domain/gym-book';
import { settleWithin } from '../offline-queue';
import type { GymStore } from './gym-store';

/** How long one session may take to send, or a saved one to change, before it is given up for now. */
export const SEND_TIMEOUT_MS = 30_000;

const same = (a: FinishedSession, b: FinishedSession) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Sends the waiting sessions, one at a time and in order. A session leaves the phone only on the
 * server's word that it is saved. Without a clear answer (an error, a sign-in, a dropped connection,
 * an old page after a deploy) it stays, and so does everything after it. Sending again is safe,
 * because the server saves an id once.
 */
export function createGymSender({
  store,
  send,
  online,
  refresh,
}: {
  store: GymStore;
  send: (s: FinishedSession) => Promise<SendResult | undefined>;
  online: () => boolean;
  refresh: () => void;
}): { sendAll(): Promise<void> } {
  let sending: Promise<void> | null = null;

  const pass = async () => {
    let anySaved = false;
    while (online()) {
      // Read again each time: another tab may have sent or corrected the next one.
      store.reload();
      const next = store.getState().waiting.find((w) => w.refused === null)?.session;
      if (!next) break;
      const result = await settleWithin<SendResult | undefined>(SEND_TIMEOUT_MS, () => send(next), undefined);
      if (result && 'saved' in result) {
        // By the id it was sent with. Left waiting under another spelling, it would be sent without end.
        store.sent({ ...result.saved, id: next.id }, result.book, result.loadedAt);
        anySaved = true;
      } else if (result && 'refused' in result) {
        store.reload();
        const now = store.getState().waiting.find((w) => w.session.id === next.id);
        // Corrected in another tab meanwhile: the refusal was of the old version, so the new one is sent.
        if (now && same(now.session, next)) store.refuse(next.id, result.refused);
      } else break;
    }
    if (anySaved) refresh();
  };

  return {
    sendAll() {
      // Cleared only after it has been set, even when the pass ends at once.
      sending ??= pass().finally(() => {
        sending = null;
      });
      return sending;
    },
  };
}

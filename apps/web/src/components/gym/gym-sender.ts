import type { SendResult } from '@/app/(app)/gym/actions';
import type { FinishedSession } from '@/domain/gym-book';
import { settleWithin } from '../offline-queue';
import type { GymStore } from './gym-store';

/** How long one session may take to send, or a saved one to change, before it is given up for now. */
export const SEND_TIMEOUT_MS = 30_000;
/** How long a request given up on may keep the next one back. */
const UNDER_WAY_MS = 5 * 60_000;
/** How often a waiting session is tried again. On weak signal the phone never counts as offline, so nothing else sets off a try. */
const RETRY_MS = 60_000;

const same = (a: FinishedSession, b: FinishedSession) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Sends the waiting sessions, one at a time and in order. A session leaves the phone only on the
 * server's word that it is saved. Without a clear answer (an error, a sign-in, a dropped connection,
 * an old page after a deploy) it stays, and so does everything after it. Sending again is safe,
 * because the server saves an id once.
 *
 * A request given up on is still under way, and Next runs a page's server actions one after another,
 * so nothing more is sent until it ends: each try would wait behind it and hold up the owner's next change.
 * Browsers end a dead request themselves; one that goes on past UNDER_WAY_MS is no longer waited for.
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
  let underWaySince: number | null = null;
  const underWay = () => underWaySince !== null && Date.now() - underWaySince < UNDER_WAY_MS;

  const sendOne = async (session: FinishedSession) => {
    const since = Date.now();
    underWaySince = since;
    try {
      return await send(session);
    } finally {
      // Not when a later one has started since.
      if (underWaySince === since) underWaySince = null;
    }
  };

  const pass = async () => {
    let anySaved = false;
    while (online() && !underWay()) {
      // Read again each time: another tab may have sent or corrected the next one.
      store.reload();
      const next = store.getState().waiting.find((w) => w.refused === null)?.session;
      if (!next) break;
      const result = await settleWithin<SendResult | undefined>(SEND_TIMEOUT_MS, () => sendOne(next), undefined);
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

/**
 * Sends again every minute while a session that was not refused is waiting and the page is on the
 * screen. The timer exists only while there is one. Returns what ends it.
 */
export function retryWhileWaiting({
  store,
  sendAll,
  visible,
}: {
  store: GymStore;
  sendAll: () => unknown;
  visible: () => boolean;
}): () => void {
  let timer: ReturnType<typeof setInterval> | undefined;
  const stop = () => {
    clearInterval(timer);
    timer = undefined;
  };
  const follow = () => {
    if (!store.getState().waiting.some(({ refused }) => refused === null)) stop();
    else timer ??= setInterval(() => visible() && sendAll(), RETRY_MS);
  };
  const unsubscribe = store.subscribe(follow);
  follow();
  return () => {
    unsubscribe();
    stop();
  };
}

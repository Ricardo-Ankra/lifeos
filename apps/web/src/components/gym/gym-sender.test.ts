import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SendResult } from '@/app/(app)/gym/actions';
import { emptyBook, type FinishedSession } from '@/domain/gym-book';
import { SOMETHING_WRONG } from '@/server/errors';
import { createGymSender, retryWhileWaiting } from './gym-sender';
import { createGymStore } from './gym-store';
import { DAY, finished, phoneStorage } from './gym-test-helpers';

type Send = (s: FinishedSession) => Promise<SendResult | undefined>;

const ok = (s: FinishedSession, loadedAt = 1): SendResult => ({
  saved: { id: s.id, day: s.day, kcal: 300, isEstimate: true },
  book: emptyBook(DAY),
  loadedAt,
});

function setUp(answer: Send, online = () => true) {
  const storage = phoneStorage();
  const store = createGymStore(storage);
  const sent: string[] = [];
  const refresh = vi.fn();
  const send: Send = (s) => {
    sent.push(s.id);
    return answer(s);
  };
  const sender = createGymSender({ store, send, online, refresh });
  const waiting = () => store.getState().waiting.map((w) => [w.session.id, w.refused]);
  return { storage, store, sent, refresh, sender, waiting };
}

afterEach(() => void vi.useRealTimers());

describe('sendAll', () => {
  it('sends in the order finished, keeping each result and the latest book, and refreshes once', async () => {
    let clock = 10;
    const { store, sent, refresh, sender, waiting } = setUp(async (s) => ok(s, clock++));
    store.finish(finished('a'));
    store.finish(finished('b'));
    await sender.sendAll();
    expect(sent).toEqual(['a', 'b']);
    expect(waiting()).toEqual([]);
    expect(Object.keys(store.getState().results)).toEqual(['a', 'b']);
    expect(store.getState().book?.loadedAt).toBe(11);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('keeps a refused session with its message, goes on, and sends it again only once corrected', async () => {
    const { storage, store, sent, sender, refresh, waiting } = setUp(async (s) =>
      s.kcal === 9000 ? { refused: 'Too much.' } : ok(s),
    );
    store.finish(finished('a', { kcal: 9000 }));
    store.finish(finished('b'));
    await sender.sendAll();
    expect(sent).toEqual(['a', 'b']);
    expect(waiting()).toEqual([['a', 'Too much.']]);
    expect(createGymStore(storage).getState().waiting).toEqual(store.getState().waiting);

    await sender.sendAll();
    expect(sent).toEqual(['a', 'b']);
    store.correct(finished('a'));
    await sender.sendAll();
    expect(sent).toEqual(['a', 'b', 'a']);
    expect(waiting()).toEqual([]);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('does not refresh when nothing was saved', async () => {
    const { store, refresh, sender } = setUp(async () => ({ refused: 'No.' }));
    store.finish(finished('a'));
    await sender.sendAll();
    expect(refresh).not.toHaveBeenCalled();
  });

  it.each<[string, Send]>([
    ['the server stumbles', async () => ({ error: SOMETHING_WRONG })],
    ['the owner is signed out', async () => undefined],
    ['the connection drops', () => Promise.reject(new TypeError('Failed to fetch'))],
    [
      'the call throws at once',
      () => {
        throw new Error('Failed to find Server Action. This request might be from an older or newer deployment.');
      },
    ],
    ['the answer is of a shape this page does not know', async () => ({ done: true }) as unknown as SendResult],
  ])('keeps every session, unmarked and on the phone, when %s', async (_why, answer) => {
    const { storage, store, sent, refresh, sender, waiting } = setUp(answer);
    store.finish(finished('a'));
    store.finish(finished('b'));
    await sender.sendAll();
    expect(sent).toEqual(['a']);
    expect(waiting()).toEqual([
      ['a', null],
      ['b', null],
    ]);
    expect(refresh).not.toHaveBeenCalled();

    // The page is opened again, now with a server that answers.
    const reopened = createGymStore(storage);
    const again: string[] = [];
    await createGymSender({
      store: reopened,
      online: () => true,
      refresh: vi.fn(),
      send: async (s) => {
        again.push(s.id);
        return ok(s);
      },
    }).sendAll();
    expect(again).toEqual(['a', 'b']);
    expect(reopened.getState().waiting).toEqual([]);
  });

  it('refreshes for what was saved before a failure', async () => {
    const { store, refresh, sender, waiting } = setUp(async (s) => (s.id === 'a' ? ok(s) : undefined));
    store.finish(finished('a'));
    store.finish(finished('b'));
    await sender.sendAll();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(waiting()).toEqual([['b', null]]);
  });

  it.each<[string, (end: { resolve: (r: undefined) => void; reject: (e: Error) => void }) => void]>([
    ['fails', (end) => end.reject(new TypeError('Failed to fetch'))],
    ['is answered', (end) => end.resolve(undefined)],
  ])('gives up on an answer after 30 seconds, and sends nothing more until that request %s', async (_how, settle) => {
    vi.useFakeTimers();
    let end: Parameters<typeof settle>[0] | null = null;
    const { store, sent, sender, waiting } = setUp((s) =>
      end ? Promise.resolve(ok(s)) : new Promise((resolve, reject) => (end = { resolve, reject })),
    );
    store.finish(finished('a'));
    const first = sender.sendAll();
    await vi.advanceTimersByTimeAsync(30_000);
    await first;
    expect(waiting()).toEqual([['a', null]]);

    // Next runs a page's server actions one after another, so another try would only wait behind this one.
    store.finish(finished('b'));
    await sender.sendAll();
    await sender.sendAll();
    expect(sent).toEqual(['a']);

    settle(end!);
    await vi.advanceTimersByTimeAsync(0);
    await sender.sendAll();
    expect(sent).toEqual(['a', 'a', 'b']);
    expect(waiting()).toEqual([]);
  });

  it('sends again after 5 minutes when a request never ends at all', async () => {
    vi.useFakeTimers();
    const { store, sent, sender, waiting } = setUp((s) => (sent.length === 1 ? new Promise(() => {}) : Promise.resolve(ok(s))));
    store.finish(finished('a'));
    void sender.sendAll();
    await vi.advanceTimersByTimeAsync(5 * 60_000 - 1);
    await sender.sendAll();
    expect(sent).toEqual(['a']);
    await vi.advanceTimersByTimeAsync(1);
    await sender.sendAll();
    expect(sent).toEqual(['a', 'a']);
    expect(waiting()).toEqual([]);
  });

  it('sends each session once when asked twice at once', async () => {
    const { store, sent, refresh, sender } = setUp(async (s) => {
      await new Promise((resolve) => setTimeout(resolve, 2));
      return ok(s);
    });
    store.finish(finished('a'));
    store.finish(finished('b'));
    await Promise.all([sender.sendAll(), sender.sendAll()]);
    expect(sent).toEqual(['a', 'b']);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('also sends a session finished while another is on its way', async () => {
    const { store, sent, sender, waiting } = setUp(async (s) => {
      if (s.id === 'a') store.finish(finished('b'));
      return ok(s);
    });
    store.finish(finished('a'));
    await sender.sendAll();
    expect(sent).toEqual(['a', 'b']);
    expect(waiting()).toEqual([]);
  });

  it('sends nothing offline, and stops when the connection goes', async () => {
    let online = false;
    const { store, sent, sender, waiting } = setUp(async (s) => {
      online = false;
      return ok(s);
    }, () => online);
    store.finish(finished('a'));
    store.finish(finished('b'));
    await sender.sendAll();
    expect(sent).toEqual([]);
    online = true;
    await sender.sendAll();
    expect(sent).toEqual(['a']);
    expect(waiting()).toEqual([['b', null]]);
  });

  it('does not send what another tab has already sent', async () => {
    const { storage, store, sent, sender } = setUp(async (s) => {
      if (s.id === 'a') createGymStore(storage).sent({ id: 'b', day: DAY, kcal: 300, isEstimate: true }, emptyBook(DAY), 1);
      return ok(s);
    });
    store.finish(finished('a'));
    store.finish(finished('b'));
    await sender.sendAll();
    expect(sent).toEqual(['a']);
  });

  it('turns down a correction while the session is on its way, so none is lost unnoticed', async () => {
    const corrected: boolean[] = [];
    const { store, sender, waiting } = setUp(async (s) => {
      corrected.push(store.correct(finished('a', { minutes: 30 })));
      return ok(s);
    });
    store.finish(finished('a'));
    await sender.sendAll();
    corrected.push(store.correct(finished('a', { minutes: 30 })));
    expect(corrected).toEqual([false, false]);
    expect(waiting()).toEqual([]);
  });

  it('takes a saved session off once, under the id it was sent with, when the answer spells the id differently', async () => {
    let answers = 0;
    const { store, sent, sender, waiting } = setUp(async (s) => {
      // Ends the test, not the machine, if it is ever sent without end.
      if (++answers > 3) return undefined;
      return ok({ ...s, id: s.id.toLowerCase() });
    });
    store.finish(finished('A'));
    store.finish(finished('B'));
    await sender.sendAll();
    expect(sent).toEqual(['A', 'B']);
    expect(waiting()).toEqual([]);
    expect(store.getState().results).toMatchObject({ A: { id: 'A' }, B: { id: 'B' } });
  });

  it('does not mark a correction with the refusal of the version before it', async () => {
    const { storage, store, sent, sender, waiting } = setUp(async (s) => {
      if (s.kcal !== 9000) return ok(s);
      // The other tab had this refused first, and the owner corrected it there.
      const tab = createGymStore(storage);
      tab.refuse('a', 'Too much.');
      tab.correct(finished('a'));
      return { refused: 'Too much.' };
    });
    store.finish(finished('a', { kcal: 9000 }));
    await sender.sendAll();
    expect(sent).toEqual(['a', 'a']);
    expect(waiting()).toEqual([]);
  });
});

describe('retryWhileWaiting', () => {
  const minute = () => vi.advanceTimersByTimeAsync(60_000);

  it('tries again every minute while a session waits, and has no timer once the list is empty', async () => {
    vi.useFakeTimers();
    let up = false;
    const { store, sent, sender } = setUp(async (s) => (up ? ok(s) : undefined));
    const stop = retryWhileWaiting({ store, sendAll: sender.sendAll, visible: () => true });
    expect(vi.getTimerCount()).toBe(0);

    store.finish(finished('a'));
    await vi.advanceTimersByTimeAsync(59_999);
    expect(sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent).toEqual(['a']);
    up = true;
    await minute();
    expect(sent).toEqual(['a', 'a']);
    expect(vi.getTimerCount()).toBe(0);

    // It starts again for the next one, and ends when the page goes.
    store.finish(finished('b'));
    expect(vi.getTimerCount()).toBe(1);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    store.finish(finished('c'));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('starts at once for a session already waiting, and leaves a refused one alone', async () => {
    vi.useFakeTimers();
    const { store, sent, sender } = setUp(async () => ({ refused: 'No.' }));
    store.finish(finished('a'));
    retryWhileWaiting({ store, sendAll: sender.sendAll, visible: () => true });
    await minute();
    expect(sent).toEqual(['a']);
    expect(vi.getTimerCount()).toBe(0);
    store.correct(finished('a'));
    expect(vi.getTimerCount()).toBe(1);
  });

  it('sends nothing while the page is hidden', async () => {
    vi.useFakeTimers();
    let visible = false;
    const { store, sent, sender } = setUp(async (s) => ok(s));
    store.finish(finished('a'));
    retryWhileWaiting({ store, sendAll: sender.sendAll, visible: () => visible });
    await minute();
    expect(sent).toEqual([]);
    visible = true;
    await minute();
    expect(sent).toEqual(['a']);
  });

  it('does not send a second time while a slow send is still going', async () => {
    vi.useFakeTimers();
    const { store, sent, sender } = setUp(async (s) => {
      await new Promise((resolve) => setTimeout(resolve, 25_000));
      return ok(s);
    });
    for (const id of ['a', 'b', 'c', 'd']) store.finish(finished(id));
    retryWhileWaiting({ store, sendAll: sender.sendAll, visible: () => true });
    await minute();
    await minute(); // 60 seconds into the pass, with the third on its way
    expect(sent).toEqual(['a', 'b', 'c']);
    await minute();
    expect(sent).toEqual(['a', 'b', 'c', 'd']);
    expect(vi.getTimerCount()).toBe(0);
  });
});

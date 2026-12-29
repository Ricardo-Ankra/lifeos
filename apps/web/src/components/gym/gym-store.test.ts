import { describe, expect, it, vi } from 'vitest';
import { addSession, emptyBook, findExercise, type FinishedSession } from '@/domain/gym-book';
import { fromFinished, toFinished } from './draft';
import { bookFor, createGymStore, type GymState, type GymStore } from './gym-store';
import { BOOK_KEY, DAY, DRAFT_KEY, draftOf, finished, phoneStorage, WAITING_KEY } from './gym-test-helpers';

const waitingIds = (state: GymState) => state.waiting.map((w) => w.session.id);
const saved = (id: string) => ({ id, day: DAY, kcal: 300, isEstimate: true });
const stored = (key: 'draft' | 'waiting', value: unknown) => JSON.stringify({ v: 1, [key]: value });
const bookWith = (...sessions: FinishedSession[]) => sessions.reduce(addSession, emptyBook(DAY));

describe('what the phone keeps', () => {
  it('gives back the draft, the waiting sessions and the book after the app is closed', () => {
    const storage = phoneStorage();
    const store = createGymStore(storage);
    store.offerBook(bookWith(finished('old')), 5);
    expect(store.start(draftOf('a'))).toBe(true);
    store.finish(finished('a', { kcal: 250 }));
    store.finish(finished('b'));
    store.refuse('b', 'Choose today or an earlier day.');
    store.start(draftOf('c'));
    store.change({ type: 'type', exercise: 0, set: 0, field: 'weight', text: '82,5' });
    store.change({ type: 'tick', exercise: 0, set: 0, at: '2026-12-16T11:10:00.000Z' });

    const again = createGymStore(storage).getState();
    expect(again).toEqual(store.getState());
    expect(again.draft?.exercises[0].sets[0]).toEqual({ weight: '82,5', reps: '5', doneAt: '2026-12-16T11:10:00.000Z' });
    expect(again.waiting).toEqual([
      { session: finished('a', { kcal: 250 }), refused: null },
      { session: finished('b'), refused: 'Choose today or an earlier day.' },
    ]);
    expect(again.book?.loadedAt).toBe(5);
    expect(again).toMatchObject({ storageWorks: true, unreadable: false });
  });

  it('keeps the plan of a session in progress and of a waiting one after the app is closed', () => {
    const storage = phoneStorage();
    const store = createGymStore(storage);
    store.finish(finished('a', { plannedId: 'p1' }));
    store.finish(finished('b', { plannedId: 'p2' }));
    store.refuse('b', 'No.');
    store.start({ ...draftOf('c'), plannedId: 'p3' });
    store.change({ type: 'rename', name: 'Push' });

    const again = createGymStore(storage);
    expect(again.getState()).toEqual(store.getState());
    expect(again.getState().draft).toMatchObject({ id: 'c', name: 'Push', plannedId: 'p3' });
    expect(again.getState().waiting.map((w) => w.session.plannedId)).toEqual(['p1', 'p2']);
    // The refused one, corrected as the screen does it.
    const draft = fromFinished(again.getState().waiting[1].session, emptyBook(DAY));
    expect(again.correct(toFinished(draft, { minutes: 30, hard: false }))).toBe(true);
    expect(createGymStore(storage).getState().waiting[1]).toEqual({
      session: finished('b', { plannedId: 'p2', minutes: 30 }),
      refused: null,
    });
  });

  it('opens a session in progress and a waiting one kept before plans existed', () => {
    const exercise = '{"id":"bench","name":"Bench press","kind":"weighted"}';
    const start = '"day":"2026-12-16","startedAt":"2026-12-16T11:00:00.000Z"';
    const storage = phoneStorage({
      [DRAFT_KEY]:
        `{"v":1,"draft":{"id":"a","name":"Chest",${start},"live":true,` +
        `"exercises":[{"exercise":${exercise},"sets":[{"weight":"80","reps":"5","doneAt":"2026-12-16T11:10:00.000Z"}]}],` +
        '"book":{"upTo":"2026-12-16","starts":[],"exercises":[]}}}',
      [WAITING_KEY]:
        `{"v":1,"waiting":[{"session":{"id":"b","name":"Session b",${start},` +
        `"exercises":[{"exercise":${exercise},"sets":[{"weightKg":80,"reps":5}]}],"minutes":60,"hard":false},"refused":null}]}`,
    });
    const store = createGymStore(storage);
    expect(store.getState()).toMatchObject({ unreadable: false, storageWorks: true });
    expect(store.getState().waiting).toEqual([{ session: finished('b'), refused: null }]);
    const draft = store.getState().draft!;
    expect(draft).toMatchObject({ id: 'a', name: 'Chest' });

    const session = toFinished(draft, { minutes: 60, hard: false });
    expect(session).toEqual(finished('a', { name: 'Chest' }));
    store.finish(session);
    expect(store.getState().draft).toBeNull();
    expect(waitingIds(createGymStore(storage).getState())).toEqual(['b', 'a']);
  });

  it.each([5, null, { id: 'p1' }])('drops a plan id that is not text (%j), and keeps the session', (plannedId) => {
    const storage = phoneStorage({
      [DRAFT_KEY]: stored('draft', { ...draftOf('a'), plannedId }),
      [WAITING_KEY]: stored('waiting', [{ session: { ...finished('b'), plannedId }, refused: null }]),
    });
    const { draft, waiting, unreadable } = createGymStore(storage).getState();
    expect(unreadable).toBe(false);
    expect(draft).toStrictEqual(draftOf('a'));
    expect(waiting).toStrictEqual([{ session: finished('b'), refused: null }]);
  });

  it('keeps one session in progress at a time', () => {
    const storage = phoneStorage();
    const store = createGymStore(storage);
    store.start(draftOf('a'));
    const before = store.getState();
    const text = storage.items.get(DRAFT_KEY);
    expect(store.start(draftOf('b'))).toBe(false);
    expect(store.getState()).toBe(before);
    expect(storage.items.get(DRAFT_KEY)).toBe(text);
  });

  it('discards the session in progress for good', () => {
    const storage = phoneStorage();
    const store = createGymStore(storage);
    store.start(draftOf('a'));
    store.discard('a');
    expect(store.getState().draft).toBeNull();
    expect(createGymStore(storage).getState().draft).toBeNull();
    expect(store.start(draftOf('b'))).toBe(true);
  });

  it('leaves another session in progress when a waiting one is corrected', () => {
    const store = createGymStore(phoneStorage());
    for (const id of ['a', 'b', 'c']) store.finish(finished(id));
    store.refuse('b', 'No.');
    store.start(draftOf('d'));
    expect(store.correct(finished('b', { minutes: 30 }))).toBe(true);
    expect(waitingIds(store.getState())).toEqual(['a', 'b', 'c']);
    expect(store.getState().waiting[1]).toEqual({ session: finished('b', { minutes: 30 }), refused: null });
    expect(store.getState().draft?.id).toBe('d');
  });

  it.each<[string, (store: GymStore) => void]>([
    ['still waits unrefused', () => {}],
    ['has been sent', (store) => store.sent(saved('a'), bookWith(finished('a')), 1)],
    [
      'was dropped',
      (store) => {
        store.refuse('a', 'No.');
        store.drop('a');
      },
    ],
  ])('does not correct a session that %s', (_what, before) => {
    const storage = phoneStorage();
    const store = createGymStore(storage);
    store.finish(finished('a'));
    before(store);
    const state = store.getState();
    const texts = new Map(storage.items);
    expect(store.correct(finished('a', { minutes: 30 }))).toBe(false);
    expect(store.getState()).toBe(state);
    expect(storage.items).toEqual(texts);
  });

  it('does not correct a refused session the other tab has corrected and sent', () => {
    const storage = phoneStorage();
    const app = createGymStore(storage);
    app.finish(finished('a'));
    app.refuse('a', 'No.');
    const tab = createGymStore(storage);
    expect(tab.correct(finished('a', { minutes: 40 }))).toBe(true);
    expect(app.correct(finished('a', { minutes: 30 }))).toBe(false);
    expect(app.getState().waiting).toEqual([{ session: finished('a', { minutes: 40 }), refused: null }]);
    tab.sent(saved('a'), bookWith(), 1);
    expect(app.correct(finished('a', { minutes: 30 }))).toBe(false);
    expect(createGymStore(storage).getState().waiting).toEqual([]);
  });

  it('drops a refused session, and no other', () => {
    const storage = phoneStorage();
    const store = createGymStore(storage);
    for (const id of ['a', 'b']) store.finish(finished(id));
    store.refuse('a', 'No.');
    expect(store.drop('b')).toBe(false);
    expect(store.drop('a')).toBe(true);
    expect(store.drop('a')).toBe(false);
    expect(waitingIds(createGymStore(storage).getState())).toEqual(['b']);
  });

  it('does not drop a session that another tab has corrected', () => {
    const storage = phoneStorage();
    const store = createGymStore(storage);
    store.finish(finished('a'));
    store.refuse('a', 'No.');
    createGymStore(storage).correct(finished('a', { minutes: 30 }));
    expect(store.drop('a')).toBe(false);
    expect(createGymStore(storage).getState().waiting).toEqual([{ session: finished('a', { minutes: 30 }), refused: null }]);
  });

  it('takes a sent session off the list and keeps its result for this visit only', () => {
    const storage = phoneStorage();
    const store = createGymStore(storage);
    store.finish(finished('a'));
    store.sent(saved('a'), bookWith(finished('a')), 7);
    expect(store.getState()).toMatchObject({ waiting: [], results: { a: saved('a') }, book: { loadedAt: 7 } });
    expect(createGymStore(storage).getState()).toMatchObject({ waiting: [], results: {}, book: { loadedAt: 7 } });
  });

  it('keeps which plan a sent session came from, and when the server answered', () => {
    const store = createGymStore(phoneStorage());
    store.finish(finished('a', { plannedId: 'p1' }));
    store.finish(finished('b'));
    store.sent(saved('a'), bookWith(finished('a')), 7);
    store.sent(saved('b'), bookWith(finished('b')), 8);
    const { a, b } = store.getState().results;
    expect(a).toEqual({ ...saved('a'), plannedId: 'p1', answeredAt: 7 });
    expect(b).toEqual({ ...saved('b'), plannedId: undefined, answeredAt: 8 });
  });

  it('keeps the same state until something changes, and tells subscribers only then', () => {
    const store = createGymStore(phoneStorage());
    store.start(draftOf('a'));
    const heard = vi.fn();
    const leave = store.subscribe(heard);
    const before = store.getState();
    store.reload();
    store.change({ type: 'removeExercise', exercise: 9 });
    store.drop('none');
    store.refuse('none', 'No.');
    expect(store.getState()).toBe(before);
    expect(heard).not.toHaveBeenCalled();
    store.change({ type: 'rename', name: 'Push' });
    expect(store.getState()).not.toBe(before);
    expect(heard).toHaveBeenCalledTimes(1);
    leave();
    store.discard('a');
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('does nothing on a change or discard with no session in progress', () => {
    const storage = phoneStorage();
    const store = createGymStore(storage);
    const before = store.getState();
    store.change({ type: 'rename', name: 'Push' });
    store.discard('a');
    expect(store.getState()).toBe(before);
    expect(storage.log).toEqual([]);
  });
});

describe('the app closing between two writes', () => {
  const inProgress = () => {
    const storage = phoneStorage();
    createGymStore(storage).start(draftOf('a'));
    storage.log.length = 0;
    return storage;
  };

  it('writes a finished session before it removes the draft', () => {
    const storage = inProgress();
    createGymStore(storage).finish(finished('a'));
    expect(storage.log).toEqual([`set ${WAITING_KEY}`, `remove ${DRAFT_KEY}`]);
  });

  it.each([
    [0, 'a', []],
    [1, undefined, ['a']],
    [2, undefined, ['a']],
  ])('has the session exactly once after %i of the writes of Finish', (writes, draft, waiting) => {
    const storage = inProgress();
    const store = createGymStore(storage);
    storage.dieAfter(writes);
    store.finish(finished('a'));
    storage.openAgain();
    const state = createGymStore(storage).getState();
    expect(state.draft?.id).toBe(draft);
    expect(waitingIds(state)).toEqual(waiting);
  });

  it('does not bring a draft back once its session, held as both, has been sent', () => {
    const storage = inProgress();
    const store = createGymStore(storage);
    storage.dieAfter(1);
    store.finish(finished('a'));
    storage.openAgain();
    expect(storage.items.has(DRAFT_KEY)).toBe(true);

    createGymStore(storage).sent(saved('a'), bookWith(finished('a')), 1);
    expect(createGymStore(storage).getState()).toMatchObject({ draft: null, waiting: [] });
  });

  it('never shows a sent session as in progress, wherever the app closes while its old draft is still stored', () => {
    for (let writes = 0; writes <= 3; writes++) {
      const storage = inProgress();
      const store = createGymStore(storage);
      storage.refused.add(DRAFT_KEY);
      store.finish(finished('a'));
      storage.refused.clear();
      expect(storage.items.has(DRAFT_KEY)).toBe(true);
      storage.dieAfter(writes);
      store.sent(saved('a'), bookWith(finished('a')), 1);
      storage.openAgain();
      expect(createGymStore(storage).getState().draft).toBeNull();
    }
  });

  it('has the session waiting or in the book at every point of taking a sent one off', () => {
    for (let writes = 0; writes <= 2; writes++) {
      const storage = phoneStorage();
      const store = createGymStore(storage);
      store.finish(finished('a'));
      storage.dieAfter(writes);
      store.sent(saved('a'), bookWith(finished('a')), 1);
      storage.openAgain();
      const state = createGymStore(storage).getState();
      expect(findExercise(bookFor(state, null, DAY), 'Bench press')?.last?.id).toBe('a');
    }
  });
});

describe('stored text that cannot be read', () => {
  const badDraft = { ...draftOf('a'), exercises: 'none' };
  it.each([
    ['not JSON', DRAFT_KEY, '{oops'],
    ['of another version', DRAFT_KEY, JSON.stringify({ v: 2, draft: draftOf('a') })],
    ['of another shape', DRAFT_KEY, stored('draft', badDraft)],
    ['with a start that is no time', DRAFT_KEY, stored('draft', { ...draftOf('a'), startedAt: 'noon' })],
    ['null', DRAFT_KEY, 'null'],
    ['not JSON', WAITING_KEY, '[{'],
    ['of another version', WAITING_KEY, JSON.stringify({ v: 2, waiting: [] })],
    ['of another shape', WAITING_KEY, stored('waiting', { a: 1 })],
    ['a list with no sessions in it', WAITING_KEY, stored('waiting', [{ session: { id: 'a' }, refused: null }])],
  ])('%s: loads %s as none and keeps the text', (_what, key, text) => {
    const storage = phoneStorage({ [key]: text });
    const store = createGymStore(storage);
    expect(store.getState()).toMatchObject({ draft: null, waiting: [], unreadable: true, storageWorks: true });

    // Still kept once the key is used again, and after the app is opened with a readable one.
    store.start(draftOf('b'));
    store.finish(finished('b'));
    store.start(draftOf('c'));
    createGymStore(storage);
    expect(storage.items.get(`${key}-unreadable`)).toBe(text);
    expect(createGymStore(storage).getState()).toMatchObject({ draft: { id: 'c' }, unreadable: false });
  });

  it('keeps the sessions of a list that can be read, with the whole text kept aside', () => {
    const text = stored('waiting', [
      { session: finished('a'), refused: null },
      { session: { id: 'b' }, refused: null },
    ]);
    const storage = phoneStorage({ [WAITING_KEY]: text });
    const { waiting, unreadable } = createGymStore(storage).getState();
    expect(waiting).toEqual([{ session: finished('a'), refused: null }]);
    expect(unreadable).toBe(true);
    expect(storage.items.get(`${WAITING_KEY}-unreadable`)).toBe(text);
  });

  it('keeps a draft whose book cannot be read, with an empty book', () => {
    const storage = phoneStorage({ [DRAFT_KEY]: stored('draft', { ...draftOf('a'), book: { upTo: DAY } }) });
    const store = createGymStore(storage);
    expect(store.getState()).toMatchObject({ unreadable: false, storageWorks: true });
    expect(store.getState().draft).toEqual({ ...draftOf('a'), book: emptyBook(DAY) });
    store.change({ type: 'rename', name: 'Push' });
    expect(createGymStore(storage).getState().draft?.name).toBe('Push');
  });

  it('never loses an earlier unreadable copy to a later or an empty one', () => {
    const copy = `${DRAFT_KEY}-unreadable`;
    const storage = phoneStorage({ [DRAFT_KEY]: '{first' });
    createGymStore(storage);
    createGymStore(storage);
    expect(storage.items.get(copy)).toBe('{first');
    storage.items.set(DRAFT_KEY, '');
    expect(createGymStore(storage).getState().unreadable).toBe(false);
    expect(storage.items.get(copy)).toBe('{first');
    storage.items.set(DRAFT_KEY, '{second');
    createGymStore(storage);
    expect(storage.items.get(copy)).toContain('{first');
    expect(storage.items.get(copy)).toContain('{second');
  });

  it('does not write over unreadable text it could not copy', () => {
    const storage = phoneStorage({ [DRAFT_KEY]: '{oops' });
    storage.refused.add(`${DRAFT_KEY}-unreadable`);
    const store = createGymStore(storage);
    store.start(draftOf('b'));
    expect(storage.items.get(DRAFT_KEY)).toBe('{oops');
    expect(store.getState()).toMatchObject({ draft: { id: 'b' }, storageWorks: false });

    storage.refused.clear();
    store.change({ type: 'rename', name: 'Push' });
    expect(store.getState().storageWorks).toBe(true);
    expect(storage.items.get(`${DRAFT_KEY}-unreadable`)).toBe('{oops');
    expect(createGymStore(storage).getState().draft?.name).toBe('Push');
  });

  it('ignores an unreadable book, which can be loaded again', () => {
    const storage = phoneStorage({ [BOOK_KEY]: JSON.stringify({ v: 1, book: { book: { upTo: DAY }, loadedAt: 9 } }) });
    const store = createGymStore(storage);
    expect(store.getState()).toMatchObject({ book: null, unreadable: false });
    store.offerBook(bookWith(), 1);
    expect(createGymStore(storage).getState().book?.loadedAt).toBe(1);
    expect(storage.items.has(`${BOOK_KEY}-unreadable`)).toBe(false);
  });

  it('keeps a session finished with minutes or energy that were not numbers, for the server to refuse', () => {
    // JSON has no NaN, so it comes back as null.
    const storage = phoneStorage();
    createGymStore(storage).finish(finished('a', { minutes: Number.NaN, kcal: Number.NaN }));
    const { waiting, unreadable } = createGymStore(storage).getState();
    expect(waiting[0].session).toEqual(finished('a', { minutes: Number.NaN, kcal: Number.NaN }));
    expect(unreadable).toBe(false);
  });
});

describe('storage that refuses', () => {
  it('works in memory and says so when every write is refused', () => {
    const storage = phoneStorage();
    storage.refused.add('*');
    const store = createGymStore(storage);
    expect(store.start(draftOf('a'))).toBe(true);
    expect(store.getState()).toMatchObject({ draft: { id: 'a' }, storageWorks: false });
    store.change({ type: 'rename', name: 'Push' });
    expect(store.getState().draft?.name).toBe('Push');
    store.finish(finished('a'));
    expect(store.getState()).toMatchObject({ draft: null, waiting: [{ refused: null }], storageWorks: false });
  });

  it('works in memory when even reading throws', () => {
    const blocked = () => {
      throw new Error('SecurityError');
    };
    const store = createGymStore({ getItem: blocked, setItem: blocked, removeItem: blocked });
    expect(store.getState()).toMatchObject({ draft: null, waiting: [], storageWorks: false });
    store.start(draftOf('a'));
    store.finish(finished('a'));
    expect(waitingIds(store.getState())).toEqual(['a']);
  });

  it('does not warn when only the book could not be written', () => {
    const storage = phoneStorage();
    storage.refused.add(BOOK_KEY);
    const store = createGymStore(storage);
    store.offerBook(bookWith(finished('old')), 1);
    store.start(draftOf('a'));
    expect(store.getState()).toMatchObject({ book: { loadedAt: 1 }, storageWorks: true });
    storage.refused.add(DRAFT_KEY);
    store.change({ type: 'rename', name: 'Push' });
    expect(store.getState().storageWorks).toBe(false);
  });

  it('writes everything it holds as soon as storage takes it again', () => {
    const storage = phoneStorage();
    const store = createGymStore(storage);
    storage.refused.add('*');
    store.finish(finished('a'));
    store.start(draftOf('b'));
    storage.refused.clear();
    store.change({ type: 'rename', name: 'Push' });
    expect(store.getState().storageWorks).toBe(true);
    expect(createGymStore(storage).getState()).toMatchObject({
      draft: { id: 'b', name: 'Push' },
      waiting: [{ session: { id: 'a' } }],
    });
  });

  it('leaves the draft on the phone when the finished session could not be written', () => {
    const storage = phoneStorage();
    const store = createGymStore(storage);
    store.start(draftOf('a'));
    storage.refused.add(WAITING_KEY);
    store.finish(finished('a'));
    expect(store.getState()).toMatchObject({ draft: null, storageWorks: false });
    expect(createGymStore(storage).getState().draft?.id).toBe('a');
  });

  it('does not start the next session over a draft that is the only copy of a finished one', () => {
    const storage = phoneStorage();
    const store = createGymStore(storage);
    store.start(draftOf('a'));
    storage.refused.add(WAITING_KEY);
    store.finish(finished('a'));
    store.start(draftOf('b'));
    store.change({ type: 'rename', name: 'Legs' });
    expect(createGymStore(storage).getState().draft?.id).toBe('a');
    expect(store.getState()).toMatchObject({ draft: { id: 'b' }, storageWorks: false });

    // Once a has been sent there is nothing left to protect.
    storage.refused.clear();
    store.sent(saved('a'), bookWith(finished('a')), 1);
    expect(store.getState().storageWorks).toBe(true);
    expect(createGymStore(storage).getState()).toMatchObject({ draft: { id: 'b', name: 'Legs' }, waiting: [] });
  });
});

describe('a draft in storage that is not the one on the screen', () => {
  /** Both ways it comes about: `store` has b in progress, unwritten, and storage has a. */
  const cases: [string, () => { storage: ReturnType<typeof phoneStorage>; store: GymStore }][] = [
    [
      'the first read failed',
      () => {
        const storage = phoneStorage();
        createGymStore(storage).start(draftOf('a'));
        let blocked = true;
        const store = createGymStore({
          ...storage,
          getItem: (key) => {
            if (blocked) throw new Error('SecurityError');
            return storage.getItem(key);
          },
        });
        store.start(draftOf('b'));
        blocked = false;
        return { storage, store };
      },
    ],
    [
      'this tab could not write when the other one started',
      () => {
        const storage = phoneStorage();
        const store = createGymStore(storage);
        storage.refused.add('*');
        store.start(draftOf('b'));
        storage.refused.clear();
        createGymStore(storage).start(draftOf('a'));
        return { storage, store };
      },
    ],
  ];

  it.each(cases)('is not written over, and the screen says its own is not saved, when %s', (_why, make) => {
    const { storage, store } = make();
    store.change({ type: 'rename', name: 'Push' });
    expect(store.getState()).toMatchObject({ draft: { id: 'b', name: 'Push' }, storageWorks: false });
    expect(createGymStore(storage).getState().draft?.id).toBe('a');
  });

  it.each(cases)('is in progress once the one on the screen is finished, when %s', (_why, make) => {
    const { storage, store } = make();
    store.change({ type: 'rename', name: 'Push' });
    store.finish(finished('b'));
    for (const { getState } of [store, createGymStore(storage)]) {
      expect(getState()).toMatchObject({ draft: { id: 'a' }, storageWorks: true });
      expect(waitingIds(getState())).toEqual(['b']);
    }
  });

  it.each(cases)('is in progress once the one on the screen is discarded, when %s', (_why, make) => {
    const { storage, store } = make();
    store.discard('b');
    expect(store.getState()).toMatchObject({ draft: { id: 'a' }, storageWorks: true });
    expect(createGymStore(storage).getState().draft?.id).toBe('a');
  });

  it('no longer stands in the way once the other tab has finished it', () => {
    const { storage, store } = cases[1][1]();
    store.reload();
    const tab = createGymStore(storage);
    // The other tab closes before it can remove the draft.
    storage.dieAfter(1);
    tab.finish(finished('a'));
    storage.openAgain();
    store.reload();
    expect(store.getState()).toMatchObject({ draft: { id: 'b' }, storageWorks: true });
    const again = createGymStore(storage).getState();
    expect(again.draft?.id).toBe('b');
    expect(waitingIds(again)).toEqual(['a']);
  });
});

describe('two tabs over the same storage', () => {
  it('adds to the waiting list the other tab wrote', () => {
    const storage = phoneStorage();
    const app = createGymStore(storage);
    const tab = createGymStore(storage);
    app.finish(finished('a'));
    tab.finish(finished('b'));
    expect(waitingIds(createGymStore(storage).getState())).toEqual(['a', 'b']);
    app.reload();
    expect(waitingIds(app.getState())).toEqual(['a', 'b']);
  });

  it('never starts over, or brings back, the other tab\'s session in progress', () => {
    const storage = phoneStorage();
    const app = createGymStore(storage);
    const tab = createGymStore(storage);
    app.start(draftOf('a'));
    expect(tab.start(draftOf('b'))).toBe(false);
    expect(tab.getState().draft?.id).toBe('a');
    app.change({ type: 'rename', name: 'Push' });
    tab.change({ type: 'removeExercise', exercise: 0 });
    expect(createGymStore(storage).getState().draft).toMatchObject({ name: 'Push', exercises: [] });

    app.finish(finished('a'));
    tab.change({ type: 'rename', name: 'Late' });
    expect(createGymStore(storage).getState()).toMatchObject({ draft: null, waiting: [{ session: { id: 'a' } }] });
  });

  it('discards only the draft it was asked to', () => {
    const storage = phoneStorage();
    const app = createGymStore(storage);
    app.start(draftOf('a'));
    const tab = createGymStore(storage);
    tab.discard('a');
    tab.start(draftOf('b'));
    // This tab still shows a.
    app.discard('a');
    expect(app.getState().draft?.id).toBe('b');
    expect(createGymStore(storage).getState().draft?.id).toBe('b');
  });

  it('starts the next session when the other tab closed half way through finishing one', () => {
    const storage = phoneStorage();
    const app = createGymStore(storage);
    const tab = createGymStore(storage);
    tab.start(draftOf('a'));
    storage.dieAfter(1);
    tab.finish(finished('a'));
    storage.openAgain();
    expect(app.start(draftOf('b'))).toBe(true);
    expect(createGymStore(storage).getState()).toMatchObject({ draft: { id: 'b' }, waiting: [{ session: { id: 'a' } }] });
  });

  it('keeps the results of this visit when the other tab changes something', () => {
    const storage = phoneStorage();
    const app = createGymStore(storage);
    app.finish(finished('a'));
    app.sent(saved('a'), bookWith(), 1);
    createGymStore(storage).finish(finished('b'));
    app.reload();
    expect(app.getState()).toMatchObject({ results: { a: saved('a') }, waiting: [{ session: { id: 'b' } }] });
  });

  it('keeps both lists when this tab could not write its own', () => {
    const storage = phoneStorage();
    const app = createGymStore(storage);
    storage.refused.add(WAITING_KEY);
    app.finish(finished('a'));
    storage.refused.clear();
    createGymStore(storage).finish(finished('b'));
    app.reload();
    expect(waitingIds(createGymStore(storage).getState()).sort()).toEqual(['a', 'b']);
  });
});

describe('the book', () => {
  it('keeps the one loaded later', () => {
    const storage = phoneStorage();
    const store = createGymStore(storage);
    const later = bookWith(finished('a'));
    store.offerBook(later, 20);
    const before = store.getState();
    store.offerBook(bookWith(), 10);
    store.offerBook(bookWith(), 20);
    expect(store.getState()).toBe(before);
    store.sent(saved('b'), bookWith(), 15);
    expect(store.getState().book?.book).toBe(later);
    // The other tab has a later one still.
    createGymStore(storage).offerBook(bookWith(), 30);
    store.offerBook(bookWith(finished('c')), 25);
    expect(store.getState().book?.loadedAt).toBe(30);
  });

  it('counts waiting sessions up to the day, with a book from an earlier one', () => {
    const store = createGymStore(phoneStorage());
    store.offerBook(emptyBook('2026-12-14'), 1);
    const sets = (weightKg: number) => [{ ...finished('x').exercises[0], sets: [{ weightKg, reps: 5 }] }];
    store.finish(finished('tue', { day: '2026-12-15', exercises: sets(80) }));
    store.finish(finished('wed', { day: DAY, exercises: sets(90) }));
    store.refuse('wed', 'No.');

    const today = bookFor(store.getState(), null, DAY);
    expect(today.upTo).toBe(DAY);
    expect(findExercise(today, 'Bench press')).toMatchObject({ last: { id: 'wed' }, bests: { heaviest: { value: 90 } } });
    const tuesday = bookFor(store.getState(), emptyBook('2026-12-15'), '2026-12-15');
    expect(findExercise(tuesday, 'Bench press')).toMatchObject({ last: { id: 'tue' }, bests: { heaviest: { value: 80 } } });
    expect(tuesday.starts.map((s) => s.id)).toEqual(['tue']);
  });

  it('is the waiting sessions alone when none was ever loaded', () => {
    const store = createGymStore(phoneStorage());
    store.finish(finished('a'));
    expect(bookFor(store.getState(), null, DAY)).toEqual(bookWith(finished('a')));
  });

  it('does not count a session twice when the book already holds it', () => {
    const store = createGymStore(phoneStorage());
    store.finish(finished('a'));
    expect(bookFor(store.getState(), bookWith(finished('a')), DAY)).toEqual(bookWith(finished('a')));
  });
});

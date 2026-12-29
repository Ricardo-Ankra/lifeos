import type { Day } from '@/domain/dates';
import { addSession, emptyBook, type FinishedSession, type GymBook } from '@/domain/gym-book';
import { EXERCISE_KINDS } from '@/domain/strength';
import type { SavedSession } from '@/server/gym-sessions';
import { changeDraft, type Draft, type DraftAction } from './draft';

export type Waiting = { session: FinishedSession; refused: string | null };
/** A session sent this visit. With `answeredAt`, by the server's clock, a page can tell whether it was drawn since. */
export type SentSession = SavedSession & { plannedId?: string; answeredAt: number };
export type GymState = {
  draft: Draft | null;
  waiting: Waiting[];
  book: { book: GymBook; loadedAt: number } | null;
  results: Record<string, SentSession>; // this visit only
  storageWorks: boolean;
  unreadable: boolean;
};
export type GymStore = {
  /** The same object until something changes. */
  getState(): GymState;
  subscribe(fn: () => void): () => void;
  /** Reads storage again, for a change another tab made. */
  reload(): void;
  /** Keeps whichever book was loaded later, by the server's clock. */
  offerBook(book: GymBook, loadedAt: number): void;
  /** False when a session is already in progress. */
  start(d: Draft): boolean;
  change(a: DraftAction): void;
  /** Does nothing when another session is in progress by now. */
  discard(id: string): void;
  finish(s: FinishedSession): void;
  /**
   * Replaces a refused session, to be sent again. False, with nothing changed, for any other: it may be on
   * its way or saved already, and the server answers a repeated id with what it saved first.
   */
  correct(s: FinishedSession): boolean;
  /** Deletes a refused session. False, with nothing changed, for any other, as with `correct`. */
  drop(id: string): boolean;
  sent(saved: SavedSession, book: GymBook, loadedAt: number): void;
  refuse(id: string, message: string): void;
};

const VERSION = 1;
const KEYS = { draft: 'lifeos-gym-draft', waiting: 'lifeos-gym-waiting', book: 'lifeos-gym-book' } as const;
type Part = keyof typeof KEYS;
type Kept = Pick<GymState, Part>;
const PARTS = Object.keys(KEYS) as Part[];

type Fields = Record<string, unknown>;
const isFields = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string';
const isNumber = (v: unknown): v is number => typeof v === 'number';
const isTextOrNull = (v: unknown) => v === null || isText(v);
const isDay = (v: unknown) => isText(v) && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isTime = (v: unknown) => isText(v) && !Number.isNaN(Date.parse(v));
const isListOf = (v: unknown, is: (item: unknown) => boolean) => Array.isArray(v) && v.every(is);

const isSet = (v: unknown) => isFields(v) && (v.weightKg === null || isNumber(v.weightKg)) && isNumber(v.reps);
const isExercise = (v: unknown) =>
  isFields(v) && isText(v.id) && isText(v.name) && EXERCISE_KINDS.some((kind) => kind === v.kind);
const isEntry = (v: unknown, set: (item: unknown) => boolean) =>
  isFields(v) && isExercise(v.exercise) && isListOf(v.sets, set);
const isSession = (v: unknown, set = isSet) =>
  isFields(v) &&
  isText(v.id) &&
  isText(v.name) &&
  isDay(v.day) &&
  isTime(v.startedAt) &&
  isListOf(v.exercises, (entry) => isEntry(entry, set));
const isLast = (v: unknown) =>
  v === null || (isFields(v) && isText(v.id) && isDay(v.day) && isTime(v.startedAt) && isListOf(v.sets, isSet));
const isBest = (v: unknown) => isFields(v) && isNumber(v.value) && isSet(v.set) && isDay(v.day);
const isBook = (v: unknown) =>
  isFields(v) &&
  isDay(v.upTo) &&
  isListOf(v.starts, (start) => isSession(start)) &&
  isListOf(
    v.exercises,
    (held) => isExercise(held) && isFields(held) && isLast(held.last) && isFields(held.bests) && Object.values(held.bests).every(isBest),
  );
const isDraftSet = (v: unknown) =>
  isFields(v) && isText(v.weight) && isText(v.reps) && (v.doneAt === null || isTime(v.doneAt));
const isDraft = (v: unknown) =>
  isFields(v) && isSession(v, isDraftSet) && typeof v.live === 'boolean';

/** A plan id that is not text is dropped, and never the session. One kept from before plans existed has none. */
function withPlanIdRead<T extends { plannedId?: unknown }>(session: T): T {
  if (session.plannedId === undefined || isText(session.plannedId)) return session;
  const kept = { ...session };
  delete kept.plannedId;
  return kept;
}

function readWaiting(v: unknown): Waiting | null {
  if (!isFields(v) || !isTextOrNull(v.refused) || !isFields(v.session) || !isSession(v.session)) return null;
  const { minutes, kcal, hard } = v.session;
  // JSON turns a figure that was not a number into null. The session is still kept, for the server to refuse.
  const isFigure = (figure: unknown) => figure === null || isNumber(figure);
  if (typeof hard !== 'boolean' || !isFigure(minutes) || (kcal !== undefined && !isFigure(kcal))) return null;
  const session = { ...v.session, minutes: minutes ?? Number.NaN, ...(kcal === null ? { kcal: Number.NaN } : {}) };
  return { session: withPlanIdRead(session as FinishedSession), refused: v.refused as string | null };
}

/** `whole` is false when some of the text could not be read. */
type Read<T> = { value: T; whole: boolean };

function valueIn(raw: string, part: Part): unknown {
  try {
    const parsed: unknown = JSON.parse(raw);
    return isFields(parsed) && parsed.v === VERSION ? parsed[part] : undefined;
  } catch {
    return undefined;
  }
}

function readDraft(raw: string | null): Read<Draft | null> {
  if (!raw) return { value: null, whole: true };
  const value = valueIn(raw, 'draft');
  if (!isDraft(value)) return { value: null, whole: false };
  const draft = withPlanIdRead(value as Draft);
  // The book only serves the marks, so a bad one does not cost the session.
  return { value: isBook(draft.book) ? draft : { ...draft, book: emptyBook(draft.day) }, whole: true };
}

/** A session that cannot be read does not hold back the ones that can. */
function readWaitingList(raw: string | null): Read<Waiting[]> {
  if (!raw) return { value: [], whole: true };
  const list = valueIn(raw, 'waiting');
  if (!Array.isArray(list)) return { value: [], whole: false };
  const value = list.flatMap((item) => readWaiting(item) ?? []);
  return { value, whole: value.length === list.length };
}

function readBook(raw: string | null): GymState['book'] {
  const value = raw ? valueIn(raw, 'book') : null;
  return isFields(value) && isBook(value.book) && isNumber(value.loadedAt) ? (value as GymState['book']) : null;
}

const holds = (waiting: Waiting[], id: string) => waiting.some((w) => w.session.id === id);

const isRefused = (waiting: Waiting[], id: string) =>
  waiting.some((w) => w.session.id === id && w.refused !== null);

/** In its place when it already waits, else at the end. */
function put(waiting: Waiting[], session: FinishedSession): Waiting[] {
  const entry: Waiting = { session, refused: null };
  if (!holds(waiting, session.id)) return [...waiting, entry];
  return waiting.map((w) => (w.session.id === session.id ? entry : w));
}

const later = (a: GymState['book'], b: GymState['book']) => (a && b ? (b.loadedAt > a.loadedAt ? b : a) : (a ?? b));

/**
 * The session in progress, the finished ones not yet sent, and the last book, kept in `storage`.
 *
 * Storage is read again before every change, so two tabs build on each other. A write can be refused,
 * and the app can close between any two of them, so a session is only taken from one place once it is
 * safe in the next. What could not be written stays in memory, and is tried again with every change.
 */
export function createGymStore(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): GymStore {
  let state: GymState = { draft: null, waiting: [], book: null, results: {}, storageWorks: true, unreadable: false };
  // What storage holds, as last read or written. A part of the state that is another object still has to be written.
  const stored: Kept = { draft: state.draft, waiting: state.waiting, book: state.book };
  const texts: Partial<Record<Part, string | null>> = {};
  // Text that could not be read and is not copied yet, so its key must not be written over.
  const uncopied = new Map<Part, string>();
  // A stored draft that turned up while this tab had another one it had not been able to write.
  let other: Draft | null = null;
  const listeners = new Set<() => void>();

  const set = (patch: Partial<GymState>) => {
    const changed = (Object.keys(patch) as (keyof GymState)[]).some((key) => patch[key] !== state[key]);
    if (changed) state = { ...state, ...patch };
  };

  const setAside = (part: Part, text: string) => {
    uncopied.set(part, text);
    set({ unreadable: true });
  };

  const takeIn = (part: Part, text: string | null) => {
    texts[part] = text;
    uncopied.delete(part);
    const written = state[part] === stored[part];
    if (part === 'draft') {
      const { value, whole } = readDraft(text);
      if (!whole) setAside(part, text!);
      stored.draft = value;
      other = null;
      if (written || !state.draft) set({ draft: value });
      else if (value?.id !== state.draft.id) other = value;
    } else if (part === 'waiting') {
      const { value, whole } = readWaitingList(text);
      if (!whole) setAside(part, text!);
      const added = value.filter(({ session: { id } }) => !holds(stored.waiting, id) && !holds(state.waiting, id));
      stored.waiting = value;
      set({ waiting: written ? value : [...state.waiting, ...added] });
    } else {
      // A book that is gone or unreadable is no loss: the one in memory stays, and the next one is written.
      stored.book = readBook(text) ?? state.book;
      set({ book: written ? stored.book : later(state.book, stored.book) });
    }
  };

  /** Takes in what storage holds now. False when it cannot be read. */
  const read = (): boolean => {
    try {
      const now = PARTS.map((part) => [part, storage.getItem(KEYS[part])] as const);
      for (const [part, text] of now) if (text !== texts[part]) takeIn(part, text);
      return true;
    } catch {
      return false;
    }
  };

  const copyUnreadable = (part: Part) => {
    const text = uncopied.get(part);
    if (text === undefined) return;
    const key = `${KEYS[part]}-unreadable`;
    const held = storage.getItem(key);
    if (!held?.includes(text)) storage.setItem(key, held ? `${held}\n${text}` : text);
    uncopied.delete(part);
  };

  const write = (part: Part) => {
    const value = state[part];
    try {
      copyUnreadable(part);
      if (value === stored[part]) return;
      const text = value && JSON.stringify({ v: VERSION, [part]: value });
      if (text === null) storage.removeItem(KEYS[part]);
      else storage.setItem(KEYS[part], text);
      texts[part] = text;
      Object.assign(stored, { [part]: value });
    } catch {
      // Full or blocked. It stays in memory, and `storageWorks` says so.
    }
  };

  /** Finished means no longer in progress, also when the app closed before the draft could go. */
  const settleDraft = () => {
    if (state.draft && holds(state.waiting, state.draft.id)) set({ draft: null });
    if (other && holds(state.waiting, other.id)) other = null;
    if (other && !state.draft) {
      set({ draft: other });
      other = null;
    }
  };

  const writeDraft = () => {
    // Kept where it is until the one on the screen is finished or discarded. `storageWorks` says that one is not saved.
    if (other) return;
    // When the waiting list could not be written, the old draft is the only stored copy of a finished session.
    const id = stored.draft?.id;
    if (id !== undefined && holds(state.waiting, id) && !holds(stored.waiting, id)) return;
    write('draft');
  };

  const save = () => {
    // The book first: a session just sent is then in the book before it leaves the waiting list.
    write('book');
    // The draft on both sides of the list. A draft left over from a sent session goes before the list
    // forgets that session, and a finished session is on the list before its draft goes.
    writeDraft();
    write('waiting');
    writeDraft();
  };

  const update = (change: (s: GymState) => Partial<GymState>) => {
    const before = state;
    const readable = read();
    settleDraft();
    set(change(state));
    settleDraft();
    // Unread storage may hold a session this tab has not seen, so it is not written over.
    if (readable) save();
    // Not the book: it can be loaded again, and the warning is about losing a session.
    const kept = state.draft === stored.draft && state.waiting === stored.waiting;
    set({ storageWorks: readable && uncopied.size === 0 && kept });
    if (state !== before) for (const fn of [...listeners]) fn();
  };

  const reload = () => update(() => ({}));
  reload();

  return {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    reload,
    offerBook: (book, loadedAt) => update((s) => ({ book: later(s.book, { book, loadedAt }) })),
    start(draft) {
      let started = false;
      update((s) => {
        started = !s.draft;
        return started ? { draft } : {};
      });
      return started;
    },
    change: (action) => update((s) => ({ draft: s.draft && changeDraft(s.draft, action) })),
    discard: (id) => update((s) => (s.draft?.id === id ? { draft: null } : {})),
    finish: (session) => update((s) => ({ waiting: put(s.waiting, session) })),
    correct(session) {
      let corrected = false;
      update((s) => {
        corrected = isRefused(s.waiting, session.id);
        return corrected ? { waiting: put(s.waiting, session) } : {};
      });
      return corrected;
    },
    drop(id) {
      let dropped = false;
      update((s) => {
        dropped = isRefused(s.waiting, id);
        return dropped ? { waiting: s.waiting.filter((w) => w.session.id !== id) } : {};
      });
      return dropped;
    },
    sent: (saved, book, loadedAt) =>
      update((s) => ({
        waiting: holds(s.waiting, saved.id) ? s.waiting.filter((w) => w.session.id !== saved.id) : s.waiting,
        results: {
          ...s.results,
          [saved.id]: {
            ...saved,
            plannedId: s.waiting.find((w) => w.session.id === saved.id)?.session.plannedId,
            answeredAt: loadedAt,
          },
        },
        // Loaded after the save, so it wins a tie with a book from before it.
        book: later({ book, loadedAt }, s.book),
      })),
    refuse: (id, message) =>
      update((s) =>
        s.waiting.some((w) => w.session.id === id && w.refused !== message)
          ? { waiting: s.waiting.map((w) => (w.session.id === id ? { ...w, refused: message } : w)) }
          : {},
      ),
  };
}

/**
 * The history as far as this phone knows it: `base`, or else the stored book, with the sessions still
 * waiting. Refused ones count too, since those sets were lifted. A `base` for an earlier day has to be
 * loaded for that day, because later sets cannot be taken out of a book.
 */
export function bookFor(state: GymState, base: GymBook | null, upTo: Day): GymBook {
  const book = base ?? state.book?.book ?? emptyBook(upTo);
  return state.waiting.reduce((held, { session }) => addSession(held, session), { ...book, upTo });
}

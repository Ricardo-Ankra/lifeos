'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useTransition } from 'react';
import { askAboutCopy, mayRefresh, useSavedCopy } from './saved-copy';
import { noteText, quietButton } from './ui';
import { useOnline } from './use-online';

/** Says when Today is the copy saved on this phone, and brings it up to date once a newer page has come. */
export function SavedCopyNote({ renderedAt }: { renderedAt: string }) {
  const router = useRouter();
  const [loading, startLoading] = useTransition();
  const online = useOnline();
  const copy = useSavedCopy();
  const isCopy = copy.renderedAt === renderedAt;
  const refreshNow = isCopy && copy.newer;

  useEffect(() => askAboutCopy(renderedAt), [renderedAt]);
  useEffect(() => {
    if (refreshNow && mayRefresh(renderedAt)) router.refresh();
  }, [refreshNow, renderedAt, router]);

  return (
    <div className={isCopy ? 'flex flex-col items-start' : '-mt-6'}>
      <div role="status">
        {isCopy && <p className={noteText}>Showing what was last loaded. Anything logged since then is not in it yet.</p>}
      </div>
      {/* Without a connection it would only load this same copy again, and clear what is typed. */}
      {isCopy && online && (
        <button
          type="button"
          disabled={loading}
          onClick={() => startLoading(() => router.refresh())}
          className={`${quietButton} -ml-4`}
        >
          {loading ? 'Loading' : 'Show the latest'}
        </button>
      )}
    </div>
  );
}

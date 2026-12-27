'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { noteText } from './ui';

/**
 * On weak or no signal the service worker opens Today from its saved copy. This says so, as food
 * logged since then is missing from it, and refreshes the page once a newer one has come. It waits
 * for the worker's word, because a refresh that cannot reach the server loads the whole page again.
 */
export function SavedCopyNote({ renderedAt }: { renderedAt: string }) {
  const router = useRouter();
  // Which rendering is the saved copy: any refresh brings another, and the note goes.
  const [copy, setCopy] = useState<string | null>(null);

  useEffect(() => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = ({ data }) => {
      if (data === 'copy') setCopy(renderedAt);
      if (data === 'newer') router.refresh();
    };
    navigator.serviceWorker?.controller?.postMessage('from-saved-copy?', [port2]);
    return () => port1.close();
    // Asked once: the worker answers for the page load, not for what is refreshed into it later.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div role="status" className="empty:-mt-6">
      {copy === renderedAt && (
        <p className={noteText}>Showing what was last loaded. Anything logged since then is not in it yet.</p>
      )}
    </div>
  );
}

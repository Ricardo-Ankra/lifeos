import { OfflineIcon } from '@/components/icons';
import { darkButton, noteText, pageTitle } from '@/components/ui';

export default function OfflinePage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-start gap-3 px-5 pt-16">
      <span className="mb-2 grid size-14 place-items-center rounded-full bg-panel text-ink">
        <OfflineIcon size={26} />
      </span>
      <h1 className={pageTitle}>You’re offline.</h1>
      <p className={noteText}>
        Today, Week and Progress show what was last loaded, and you can still log a gym session. Other changes need a
        connection.
      </p>
      {/* A full page load, so the service worker can answer it from what it saved. */}
      <a href="/today" className={`${darkButton} mt-3`}>
        Open Today
      </a>
    </main>
  );
}

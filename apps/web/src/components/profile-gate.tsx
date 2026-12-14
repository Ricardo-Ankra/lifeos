import Link from 'next/link';

/** Shown on Today and Progress until the profile has what the burn calculation needs. */
export function ProfileGate() {
  return (
    <div className="flex flex-col gap-3 rounded border border-neutral-300 p-4">
      <p>Finish your profile so LifeOS can work out your burn.</p>
      <Link
        href="/settings"
        className="flex min-h-11 items-center justify-center rounded bg-neutral-900 px-6 text-base text-white"
      >
        Open Settings
      </Link>
    </div>
  );
}

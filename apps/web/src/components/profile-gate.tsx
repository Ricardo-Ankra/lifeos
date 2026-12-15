import Link from 'next/link';
import { darkButton, panel } from './ui';

/** Shown on Today and Progress until the profile has what the burn calculation needs. */
export function ProfileGate() {
  return (
    <div className={`${panel} flex flex-col gap-5 p-6`}>
      <p className="text-xl leading-7 font-bold tracking-[-0.01em]">
        Finish your profile so LifeOS can work out your burn.
      </p>
      <Link href="/settings" className={darkButton}>
        Open Settings
      </Link>
    </div>
  );
}

import Link from 'next/link';
import type { Missing } from '@/server/body';
import { goalHref } from './nav-links';
import { darkButton, panel } from './ui';

/** Shown in place of a screen's figures until the profile, and then a goal, are there to work them out from. */
export function ProfileGate({ missing }: { missing: Missing[] }) {
  const onlyGoal = missing.length === 1 && missing[0] === 'goal';
  return (
    <div className={`${panel} flex flex-col gap-5 p-6`}>
      <p className="text-xl leading-7 font-bold tracking-[-0.01em]">
        {onlyGoal
          ? 'Set a goal so LifeOS can work out what to eat.'
          : 'Finish your profile so LifeOS can work out your burn.'}
      </p>
      <Link href={onlyGoal ? goalHref('progress') : '/settings'} className={darkButton}>
        {onlyGoal ? 'Set a goal' : 'Open Settings'}
      </Link>
    </div>
  );
}

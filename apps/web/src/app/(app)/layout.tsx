import { requireOwner } from '@/auth/session';
import { GymSync } from '@/components/gym/gym-sync';

// Every signed-in screen renders inside this layout, so the session is checked here
// even if a page forgets to. Server actions still call requireOwner() themselves.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireOwner();
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col pb-[calc(6rem+env(safe-area-inset-bottom))]">
      {children}
      <GymSync />
    </div>
  );
}

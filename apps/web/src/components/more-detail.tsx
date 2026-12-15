import type { ReactNode } from 'react';
import { ChevronIcon } from './icons';

/** Fields most entries never need, folded away so the save button stays in reach. */
export function MoreDetail({ summary, open, children }: { summary: string; open: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group -mt-1">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-bold text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
        <ChevronIcon size={16} className="transition-transform duration-200 group-open:rotate-90" />
        {summary}
      </summary>
      <div className="flex flex-col gap-4 pt-2">{children}</div>
    </details>
  );
}

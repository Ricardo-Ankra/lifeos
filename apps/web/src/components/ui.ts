/** Shared class names for the LifeOS look, so every screen builds from the same parts. */

export const panel = 'rounded-panel bg-panel';

export const pagePad = 'px-5 pt-5';

export const pageTitle = 'text-[1.625rem] leading-8 font-bold tracking-[-0.02em]';

export const sectionTitle = 'text-base leading-6 font-bold';

const pillBase =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-full text-base font-bold whitespace-nowrap transition-[background-color,transform] duration-150 active:scale-[0.98] motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:opacity-55';

const primaryTone = 'bg-mint text-ink hover:bg-mint-press';
const secondaryTone = 'bg-panel text-ink ring-[1.5px] ring-inset ring-ink hover:bg-sunken';

export const primaryButton = `${pillBase} px-6 ${primaryTone}`;

export const secondaryButton = `${pillBase} px-6 ${secondaryTone}`;

/** Two pills side by side on a small phone: less padding so the labels never wrap. */
export const primaryPair = `${pillBase} px-3 ${primaryTone}`;

export const secondaryPair = `${pillBase} px-3 ${secondaryTone}`;

export const darkButton = `${pillBase} px-6 bg-ink text-white hover:bg-ink-hover`;

export const quietButton =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-bold text-ink hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-55';

export const dangerButton =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-bold text-danger hover:bg-danger-soft disabled:cursor-not-allowed disabled:opacity-55';

export const fieldLabel = 'flex flex-col gap-1.5 text-sm font-semibold text-muted';

const inputBase =
  'min-h-12 w-full rounded-2xl border-0 bg-sunken text-base font-semibold text-ink outline-none ring-[1.5px] ring-transparent transition-shadow placeholder:font-medium focus:bg-panel focus:ring-ink aria-[invalid=true]:bg-danger-soft aria-[invalid=true]:ring-danger';

export const input = `${inputBase} px-4`;

/** A short figure in a row with others, such as a set's weight and reps. */
export const tightInput = `${inputBase} min-w-0 px-2 text-center`;

export const errorText = 'text-sm font-semibold text-danger';

export const noteText = 'text-sm leading-5 font-medium text-muted';

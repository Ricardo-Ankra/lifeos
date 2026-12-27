import { dangerButton, quietButton } from '../ui';

/** Asks once more, in place, before something is thrown away. */
export function Confirm({
  text,
  yes,
  disabled = false,
  onYes,
  onNo,
}: {
  text: string;
  yes: string;
  disabled?: boolean;
  onYes: () => void;
  onNo: () => void;
}) {
  return (
    <div role="group" aria-label={text} className="flex flex-col gap-1 rounded-2xl bg-danger-soft p-3">
      <p className="text-sm leading-5 font-semibold [overflow-wrap:anywhere]">{text}</p>
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          disabled={disabled}
          onClick={onYes}
          className={`${dangerButton} disabled:cursor-not-allowed disabled:opacity-55`}
        >
          {yes}
        </button>
        <button type="button" autoFocus onClick={onNo} className={quietButton}>
          Keep it
        </button>
      </div>
    </div>
  );
}

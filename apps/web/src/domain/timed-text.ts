/** "24:31", or "1:12:05" from an hour up. */
export function timeText(seconds: number): string {
  const s = Math.round(seconds);
  const two = (n: number) => String(n).padStart(2, '0');
  const [hours, minutes] = [Math.floor(s / 3600), Math.floor(s / 60) % 60];
  return hours > 0 ? `${hours}:${two(minutes)}:${two(s % 60)}` : `${minutes}:${two(s % 60)}`;
}

/** "8.2 km", or "400 m" below a kilometre. */
export function distanceText(metres: number): string {
  return metres < 1000 ? `${metres} m` : `${Math.round(metres / 10) / 100} km`;
}

export function paceText(metres: number, seconds: number): string {
  return `${timeText(seconds / (metres / 1000))} a km`;
}

/**
 * What a time box shows after each key. A phone's number pad has no colon, so the digits fill it from the
 * right, as on a timer: 2, 4, 3, 1 is 24:31.
 */
export function typedTime(raw: string): string {
  const digits = raw.replace(/\D/g, '').replace(/^0+/, '').slice(0, 6);
  if (digits === '') return '';
  const padded = digits.padStart(3, '0');
  const [hours, minutes, seconds] = [padded.slice(0, -4), padded.slice(-4, -2), padded.slice(-2)];
  return hours ? `${hours}:${minutes}:${seconds}` : `${minutes}:${seconds}`;
}

/** The seconds of a time as `typedTime` writes it; null when blank or no real time. */
export function readTime(text: string): number | null {
  const match = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!match) return null;
  const [hours, minutes, seconds] = [Number(match[1] ?? 0), Number(match[2]), Number(match[3])];
  if (seconds > 59 || (match[1] !== undefined && minutes > 59)) return null;
  return hours * 3600 + minutes * 60 + seconds;
}

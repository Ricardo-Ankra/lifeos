const MAX_NAME = 200;

/** The name a photo meal is logged under: the typed note if there is one, else the line names. */
export function photoEntryName(note: string, lineNames: string[]): string {
  const trimmed = note.trim();
  return (trimmed !== '' ? trimmed : lineNames.join(', ')).slice(0, MAX_NAME);
}

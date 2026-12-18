import type { Photo } from '@/server/meal-ai';

const TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

/** The photo field of a form, or null for a missing file or a type outside the three allowed. */
export async function photoFromForm(form: FormData): Promise<Photo | null> {
  const photo = form.get('photo');
  if (!(photo instanceof Blob)) return null;
  const mediaType = TYPES.find((t) => t === photo.type);
  if (!mediaType) return null;
  return { bytes: new Uint8Array(await photo.arrayBuffer()), mediaType };
}

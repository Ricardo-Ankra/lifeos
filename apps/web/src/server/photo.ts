import type { Db } from '@/db/client';
import { kjToKcal } from '@/domain/energy';
import { cleanFibre } from '@/domain/fibre';
import { energyMismatch, normaliseName, per100gProblem, type Per100g } from '@/domain/nutrition';
import { ValidationError } from './errors';
import { MAX_SERVING_G, listSavedRefs } from './ingredients';
import type { LabelReading, Photo } from './meal-ai';
import type { MealServices } from './meal-services';
import { workOutLines, type WorkedLine } from './work-out';

export const MAX_PHOTO_BYTES = 1_572_864;
export const MAX_NOTE = 2000;
const MAX_LINES = 40;
const MAX_NAME = 200;
const MAX_SERVING_NAME = 40;
const PHOTO_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];

export type LabelDraft = {
  name: string;
  per100g: Per100g | null;
  servingG: number | null;
  servingName: string | null;
  needsCheck: boolean;
};
export type PhotoResult = { kind: 'meal'; lines: WorkedLine[] } | { kind: 'label'; label: LabelDraft };

/** The photo shows neither food nor a label that could be read. */
export class NothingInPhotoError extends Error {
  constructor() {
    super('Nothing to log in that photo.');
    this.name = 'NothingInPhotoError';
  }
}

/**
 * A label reading as figures per 100 g (1 ml counts as 1 g). Figures that fail the usual limits are
 * kept but flagged. Fibre that cannot be right is left out instead, and never asks for a check.
 */
export function labelPer100g(r: LabelReading): { per100g: Per100g | null; needsCheck: boolean } {
  const kcal = r.energy.unit === 'kj' ? kjToKcal(r.energy.value) : r.energy.value;
  let per100g: Per100g = { kcal, proteinG: r.proteinG, carbsG: r.carbsG, fatG: r.fatG, fibreG: cleanFibre(r.fibreG) };
  if (r.basis === 'perServing') {
    if (r.servingG === null || !Number.isFinite(r.servingG) || r.servingG <= 0) {
      return { per100g: null, needsCheck: true };
    }
    const k = 100 / r.servingG;
    per100g = {
      kcal: kcal * k,
      proteinG: r.proteinG * k,
      carbsG: r.carbsG * k,
      fatG: r.fatG * k,
      fibreG: r.fibreG === null ? null : cleanFibre(r.fibreG * k),
    };
  }
  // kJ read as kcal passes every limit on a low-energy label, so compare with the macro energy.
  return { per100g, needsCheck: per100gProblem(per100g) !== null || energyMismatch(per100g) };
}

/** A label reading as a draft the owner can check: figures per 100 g, a tidy name and a serving. */
export function labelDraft(r: LabelReading): LabelDraft {
  const { per100g, needsCheck } = labelPer100g(r);
  const name = r.name.trim().slice(0, MAX_NAME).trim() || 'Packaged food';
  // A serving outside what a saved food accepts is dropped here, so saving the draft never fails on it.
  const servingG =
    typeof r.servingG === 'number' && Number.isFinite(r.servingG) && r.servingG > 0 && r.servingG <= MAX_SERVING_G
      ? r.servingG
      : null;
  const servingName = servingG !== null ? r.servingName?.trim().slice(0, MAX_SERVING_NAME).trim() || null : null;
  return { name, per100g, servingG, servingName, needsCheck };
}

/** The photo was sent to be scanned as a label, but shows no nutrition label. */
export class NotALabelError extends Error {
  constructor() {
    super('No nutrition label in that photo.');
    this.name = 'NotALabelError';
  }
}

function checkPhoto(photo: Photo): void {
  if (photo.bytes.length === 0 || photo.bytes.length > MAX_PHOTO_BYTES || !PHOTO_TYPES.includes(photo.mediaType)) {
    throw new ValidationError({ photo: "Couldn't use that photo. Try taking it again from the camera." });
  }
}

/** Reads one nutrition label photo into a draft. Exactly one AI call, and nothing is saved. */
export async function readLabel(db: Db, userId: string, photo: Photo, services: MealServices): Promise<LabelDraft> {
  checkPhoto(photo);
  const refs = await listSavedRefs(db, userId);
  const reading = await services.ai.readPhoto(photo, null, refs, 'label');
  if (reading.kind !== 'label') throw new NotALabelError();
  return labelDraft(reading.label);
}

export async function workOutPhoto(
  db: Db,
  userId: string,
  photo: Photo,
  note: string,
  services: MealServices,
): Promise<PhotoResult> {
  checkPhoto(photo);
  if (note.length > MAX_NOTE) throw new ValidationError({ text: 'Keep the note to 2,000 characters.' });

  const refs = await listSavedRefs(db, userId);
  const reading = await services.ai.readPhoto(photo, note.trim() || null, refs);
  if (reading.kind === 'none') throw new NothingInPhotoError();
  if (reading.kind === 'meal') {
    const named = reading.lines.filter((l) => normaliseName(l.name) !== '');
    if (named.length === 0) throw new NothingInPhotoError();
    if (named.length > MAX_LINES) throw new ValidationError({ photo: 'Keep it to 40 foods. Take a closer photo.' });
    const lines = await workOutLines(db, userId, named, services, new Set(refs.map((r) => r.id)));
    return { kind: 'meal', lines };
  }
  return { kind: 'label', label: labelDraft(reading.label) };
}

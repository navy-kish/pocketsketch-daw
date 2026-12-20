import type { MelodyNote } from '../types/music';

/**
 * Selects all notes starting at or after the earliest currently selected note.
 */
export function selectFollowingNoteIds(
  notes: MelodyNote[],
  selectedIds: string[]
): string[] {
  if (selectedIds.length === 0) return [];
  const selectedSet = new Set(selectedIds);
  const selectedNotes = notes.filter((n) => selectedSet.has(n.id));
  if (selectedNotes.length === 0) return [];
  const anchorTick = Math.min(...selectedNotes.map((n) => n.startTick));
  return notes.filter((n) => n.startTick >= anchorTick).map((n) => n.id);
}

/**
 * Selects all notes starting at or before the latest (or anchor) currently selected note.
 */
export function selectPrecedingNoteIds(
  notes: MelodyNote[],
  selectedIds: string[]
): string[] {
  if (selectedIds.length === 0) return [];
  const selectedSet = new Set(selectedIds);
  const selectedNotes = notes.filter((n) => selectedSet.has(n.id));
  if (selectedNotes.length === 0) return [];
  const anchorTick = Math.max(...selectedNotes.map((n) => n.startTick));
  return notes.filter((n) => n.startTick <= anchorTick).map((n) => n.id);
}

/**
 * Inverts selection (selected <-> unselected) within the current section.
 */
export function invertSelectedNoteIds(
  notes: MelodyNote[],
  selectedIds: string[]
): string[] {
  const selectedSet = new Set(selectedIds);
  return notes.filter((n) => !selectedSet.has(n.id)).map((n) => n.id);
}

/**
 * Computes a group-clamped tick delta so moving multiple selected notes
 * preserves their exact relative timing without crushing notes at section bounds.
 */
export function clampGroupTickDelta(
  notes: MelodyNote[],
  selectedIds: string[],
  requestedDelta: number,
  maxTick: number
): number {
  if (selectedIds.length === 0 || requestedDelta === 0) return 0;
  const selectedSet = new Set(selectedIds);
  const selected = notes.filter((n) => selectedSet.has(n.id));
  if (selected.length === 0) return 0;

  let minAllowed = -Infinity;
  let maxAllowed = Infinity;
  for (const n of selected) {
    minAllowed = Math.max(minAllowed, -n.startTick);
    maxAllowed = Math.min(maxAllowed, maxTick - (n.startTick + n.durationTick));
  }
  if (minAllowed > maxAllowed) return 0;
  return Math.max(minAllowed, Math.min(maxAllowed, requestedDelta));
}

/**
 * Computes a group-clamped semitone delta so transposing multiple notes
 * preserves exact intervals/harmonies without flattening notes at pitch bounds.
 */
export function clampGroupPitchDelta(
  notes: MelodyNote[],
  selectedIds: string[],
  requestedSemitones: number,
  minMidi = 48,
  maxMidi = 91
): number {
  if (selectedIds.length === 0 || requestedSemitones === 0) return 0;
  const selectedSet = new Set(selectedIds);
  const selected = notes.filter((n) => selectedSet.has(n.id));
  if (selected.length === 0) return 0;

  let minAllowed = -Infinity;
  let maxAllowed = Infinity;
  for (const n of selected) {
    minAllowed = Math.max(minAllowed, minMidi - n.midi);
    maxAllowed = Math.min(maxAllowed, maxMidi - n.midi);
  }
  if (minAllowed > maxAllowed) return 0;
  return Math.max(minAllowed, Math.min(maxAllowed, requestedSemitones));
}

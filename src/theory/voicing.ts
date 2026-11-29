import type {
  AccompanimentStyle,
  ChordEvent,
  ChordQuality,
  VoicingMode,
} from '../types/music';
import { PPQ } from '../types/music';
import { noteNameToPitchClass } from './scales';

export const CHORD_INTERVALS: Record<ChordQuality, number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  dim: [0, 3, 6],
  dim7: [0, 3, 6, 9],
  m7b5: [0, 3, 6, 10],
  aug: [0, 4, 8],
  sus4: [0, 5, 7],
  sus2: [0, 2, 7],
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  add9: [0, 4, 7, 14],
  madd9: [0, 3, 7, 14],
  '9': [0, 4, 7, 10, 14],
  maj9: [0, 4, 7, 11, 14],
  m9: [0, 3, 7, 10, 14],
};

const TENSION_SEMITONES: Record<string, number> = {
  '9': 14,
  b9: 13,
  '#9': 15,
  '11': 17,
  '#11': 18,
  '13': 21,
  b13: 20,
};

export interface ScheduledMidiNote {
  midi: number;
  startTick: number;
  durationTick: number;
  velocity: number;
}

export function getChordPitchClasses(chord: {
  root: string;
  quality: ChordQuality;
  tensions?: string[];
  bass?: string | null;
}): number[] {
  const rootPc = noteNameToPitchClass(chord.root);
  const intervals = CHORD_INTERVALS[chord.quality] ?? [0, 4, 7];
  const pcs = new Set<number>(intervals.map((i) => (rootPc + i) % 12));
  for (const t of chord.tensions ?? []) {
    const semi = TENSION_SEMITONES[t];
    if (typeof semi === 'number') {
      pcs.add((rootPc + semi) % 12);
    }
  }
  if (chord.bass) {
    pcs.add(noteNameToPitchClass(chord.bass));
  }
  return Array.from(pcs);
}

/**
 * Generates MIDI notes for a single chord with optional voice leading and bass note.
 */
export function buildChordVoicing(
  chord: {
    root: string;
    quality: ChordQuality;
    tensions?: string[];
    bass?: string | null;
  },
  mode: VoicingMode,
  prevCenterMidi = 64,
  addBassNote = true
): { upperNotes: number[]; bassNote: number | null; allNotes: number[]; centerMidi: number } {
  const rootPc = noteNameToPitchClass(chord.root);
  const baseIntervals = [...(CHORD_INTERVALS[chord.quality] ?? [0, 4, 7])];

  for (const t of chord.tensions ?? []) {
    const semi = TENSION_SEMITONES[t];
    if (typeof semi === 'number' && !baseIntervals.includes(semi)) {
      baseIntervals.push(semi);
    }
  }

  // Base octave around C4 (60)
  const rootMidi = 60 + rootPc;
  let upperNotes: number[] = [];

  if (mode === 'closed') {
    upperNotes = baseIntervals.map((semi) => rootMidi + semi);
    // Keep roughly inside C3..C5
    while (upperNotes[0] > 67) {
      upperNotes = upperNotes.map((n) => n - 12);
    }
  } else if (mode === 'open') {
    upperNotes = baseIntervals.map((semi, idx) => {
      const note = rootMidi + semi;
      return idx === 1 ? note + 12 : note;
    });
    upperNotes.sort((a, b) => a - b);
    while (upperNotes[0] > 64) {
      upperNotes = upperNotes.map((n) => n - 12);
    }
  } else {
    // Auto voice leading: place each pitch class closest to prevCenterMidi (within 55..76)
    const target = Math.max(58, Math.min(70, prevCenterMidi));
    const uniquePcs = Array.from(new Set(baseIntervals.map((semi) => (rootPc + semi) % 12)));
    upperNotes = uniquePcs.map((pc) => {
      let best = 60 + pc;
      let bestDist = Infinity;
      for (const oct of [48, 60, 72]) {
        const cand = oct + pc;
        if (cand < 53 || cand > 77) continue;
        const dist = Math.abs(cand - target);
        if (dist < bestDist) {
          bestDist = dist;
          best = cand;
        }
      }
      return best;
    });
    upperNotes.sort((a, b) => a - b);
  }

  let bassNote: number | null = null;
  if (addBassNote || chord.bass) {
    const bassPc = chord.bass ? noteNameToPitchClass(chord.bass) : rootPc;
    // Place bass comfortably in E2..E3 (40..52)
    bassNote = 48 + bassPc;
    if (bassNote > 53) bassNote -= 12;
    if (bassNote < 40) bassNote += 12;
  }

  const allNotes = Array.from(
    new Set(bassNote !== null ? [bassNote, ...upperNotes] : upperNotes)
  ).sort((a, b) => a - b);

  const centerMidi =
    upperNotes.length > 0
      ? upperNotes.reduce((sum, n) => sum + n, 0) / upperNotes.length
      : prevCenterMidi;

  return { upperNotes, bassNote, allNotes, centerMidi };
}

/**
 * Expands a list of ChordEvents into concrete MIDI note events according to accompaniment style.
 */
export function expandChordsToNotes(
  chords: ChordEvent[],
  style: AccompanimentStyle,
  voicingMode: VoicingMode,
  addBassNote: boolean,
  ppq = PPQ
): ScheduledMidiNote[] {
  const sorted = [...chords].sort((a, b) => a.startTick - b.startTick);
  const result: ScheduledMidiNote[] = [];
  let prevCenter = 64;

  for (const ch of sorted) {
    if (ch.durationTick <= 0) continue;
    const { upperNotes, bassNote, allNotes, centerMidi } = buildChordVoicing(
      ch,
      voicingMode,
      prevCenter,
      addBassNote
    );
    prevCenter = centerMidi;

    const endTick = ch.startTick + ch.durationTick;

    if (style === 'block') {
      const dur = Math.max(60, ch.durationTick - 20);
      for (const midi of allNotes) {
        result.push({
          midi,
          startTick: ch.startTick,
          durationTick: dur,
          velocity: midi === bassNote ? 82 : 76,
        });
      }
    } else if (style === 'four_beat') {
      for (let t = ch.startTick; t < endTick; t += ppq) {
        const stepDur = Math.min(ppq - 24, endTick - t - 16);
        if (stepDur <= 0) break;
        const isFirst = t === ch.startTick;
        for (const midi of allNotes) {
          result.push({
            midi,
            startTick: t,
            durationTick: Math.max(60, stepDur),
            velocity: isFirst ? 86 : 70,
          });
        }
      }
    } else if (style === 'arp_up' || style === 'arp_down') {
      const step = ppq / 2; // 8th notes
      const pool = upperNotes.length > 0 ? upperNotes : allNotes;
      const ordered = style === 'arp_up' ? pool : [...pool].reverse();
      if (bassNote !== null) {
        result.push({
          midi: bassNote,
          startTick: ch.startTick,
          durationTick: Math.max(60, ch.durationTick - 20),
          velocity: 82,
        });
      }
      let idx = 0;
      for (let t = ch.startTick; t < endTick; t += step) {
        const midi = ordered[idx % ordered.length];
        const dur = Math.min(step * 1.4, endTick - t - 10);
        if (dur <= 0) break;
        result.push({
          midi,
          startTick: t,
          durationTick: Math.max(60, Math.round(dur)),
          velocity: idx % 2 === 0 ? 80 : 68,
        });
        idx++;
      }
    } else {
      // pop_rhythm: beat 1 (dotted quarter), beat 2.5 (eighth), beat 3.5 (eighth) repeating per bar
      const barLen = ppq * 4;
      const pattern: [number, number, number][] = [
        [0, ppq * 1.5, 86],
        [ppq * 1.5, ppq * 0.5, 72],
        [ppq * 2, ppq * 1, 78],
        [ppq * 3, ppq * 1, 74],
      ];
      for (let base = ch.startTick; base < endTick; base += barLen) {
        for (const [offset, len, vel] of pattern) {
          const t = base + offset;
          if (t >= endTick) break;
          const dur = Math.min(len - 20, endTick - t - 16);
          if (dur <= 30) continue;
          const notes = offset === 0 ? allNotes : upperNotes;
          for (const midi of notes) {
            result.push({
              midi,
              startTick: t,
              durationTick: Math.round(dur),
              velocity: vel,
            });
          }
        }
      }
    }
  }

  return result;
}

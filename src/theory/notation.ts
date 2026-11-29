import type { ChordEvent, KeySignatureSpec, MelodyNote, TimeSignatureSpec } from '../types/music';
import { getTicksPerBar, PPQ } from '../types/music';
import { getChordPitchClasses } from './voicing';
import { FLAT_PITCH_NAMES, noteNameToPitchClass, prefersFlats, SHARP_PITCH_NAMES } from './scales';

export interface NoteSpelling {
  letter: string; // 'c'..'b'
  accidental: '' | '#' | 'b';
  octave: number;
  vexKey: string; // e.g. 'c#/4', 'ab/4'
}

export interface NotationToken {
  startTickInMeasure: number;
  durationTicks: number;
  vexDuration: string; // 'w', 'h', 'q', '8', '16' (with optional 'r' for rest)
  dots: number;
  isRest: boolean;
  midis: number[];
  spellings: NoteSpelling[];
  tieToNext?: boolean;
  tieFromPrev?: boolean;
}

export interface MeasureNotation {
  measureIndex: number;
  startTick: number;
  endTick: number;
  voices: NotationToken[][]; // 1 or 2 voices for polyphony support
  chords: { chord: ChordEvent; beatOffset: number }[];
}

const FLAT_CHORD_HINT = new Set(['m', 'm7', 'dim', 'dim7', 'm7b5']);

/**
 * Resolves a MIDI pitch into a musically sensible note spelling (sharp vs flat),
 * respecting both the active key signature and any borrowed chord sounding at that moment.
 */
export function midiToSpelling(
  midi: number,
  key: KeySignatureSpec,
  activeChord?: ChordEvent | null
): NoteSpelling {
  const pc = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  let useFlats = prefersFlats(key);

  if (activeChord) {
    const chordRootUsesFlat = activeChord.root.includes('b');
    const chordRootUsesSharp = activeChord.root.includes('#');
    const chordPcs = getChordPitchClasses(activeChord);

    if (chordPcs.includes(pc)) {
      if (chordRootUsesFlat) {
        useFlats = true;
      } else if (chordRootUsesSharp) {
        useFlats = false;
      } else if (activeChord.isBorrowed && FLAT_CHORD_HINT.has(activeChord.quality)) {
        // e.g. Fm7 in C major -> Ab (not G#), Eb (not D#)
        const rootPc = noteNameToPitchClass(activeChord.root);
        const interval = (pc - rootPc + 12) % 12;
        if (interval === 3 || interval === 6 || interval === 10) {
          useFlats = true;
        }
      }
    }
  }

  const raw = useFlats ? FLAT_PITCH_NAMES[pc] : SHARP_PITCH_NAMES[pc];
  const letter = raw[0].toLowerCase();
  const accidental = raw.length > 1 ? (raw[1] as '#' | 'b') : '';
  return {
    letter,
    accidental,
    octave,
    vexKey: `${letter}${accidental}/${octave}`,
  };
}

interface DurationUnit {
  ticks: number;
  vex: string;
  dots: number;
}

function getDurationUnits(ppq: number): DurationUnit[] {
  return [
    { ticks: ppq * 4, vex: 'w', dots: 0 },
    { ticks: ppq * 3, vex: 'h', dots: 1 },
    { ticks: ppq * 2, vex: 'h', dots: 0 },
    { ticks: Math.round(ppq * 1.5), vex: 'q', dots: 1 },
    { ticks: ppq, vex: 'q', dots: 0 },
    { ticks: Math.round(ppq * 0.75), vex: '8', dots: 1 },
    { ticks: ppq / 2, vex: '8', dots: 0 },
    { ticks: ppq / 4, vex: '16', dots: 0 },
  ];
}

/**
 * Splits any quantized tick span (multiple of 16th note) into valid VexFlow duration tokens.
 */
export function splitTicksToVexDurations(
  ticks: number,
  ppq = PPQ
): { ticks: number; vex: string; dots: number }[] {
  const minGrid = ppq / 4; // 16th note = 120 ticks
  let remaining = Math.max(minGrid, Math.round(ticks / minGrid) * minGrid);
  const units = getDurationUnits(ppq);
  const result: { ticks: number; vex: string; dots: number }[] = [];

  while (remaining >= minGrid) {
    const unit = units.find((u) => u.ticks <= remaining);
    if (!unit) break;
    result.push(unit);
    remaining -= unit.ticks;
  }

  return result;
}

interface SlicedNote {
  midi: number;
  startTick: number; // relative to measure start (quantized to 16th)
  durationTick: number; // quantized to 16th
  tieFromPrev: boolean;
  tieToNext: boolean;
}

interface ChordGroup {
  startTick: number;
  durationTick: number;
  midis: number[];
  tieFromPrev: boolean;
  tieToNext: boolean;
}

function buildSingleVoiceTokens(
  groups: ChordGroup[],
  measureTicks: number,
  measureStartAbs: number,
  key: KeySignatureSpec,
  chords: ChordEvent[],
  ppq: number
): NotationToken[] {
  const minGrid = ppq / 4;
  const sorted = [...groups].sort((a, b) => a.startTick - b.startTick);
  const tokens: NotationToken[] = [];
  let cursor = 0;

  const findChordAt = (absTick: number) =>
    chords.find((c) => absTick >= c.startTick && absTick < c.startTick + c.durationTick) ?? null;

  const pushRest = (start: number, length: number) => {
    if (length < minGrid) return;
    let cur = start;
    for (const part of splitTicksToVexDurations(length, ppq)) {
      tokens.push({
        startTickInMeasure: cur,
        durationTicks: part.ticks,
        vexDuration: `${part.vex}r`,
        dots: part.dots,
        isRest: true,
        midis: [],
        spellings: [],
      });
      cur += part.ticks;
    }
  };

  for (const g of sorted) {
    let start = g.startTick;
    let dur = g.durationTick;

    if (start < cursor) {
      // Trim overlap inside same voice
      const overlap = cursor - start;
      start = cursor;
      dur -= overlap;
    }
    if (dur < minGrid) continue;
    if (start + dur > measureTicks) {
      dur = measureTicks - start;
    }
    if (dur < minGrid) continue;

    if (start > cursor) {
      pushRest(cursor, start - cursor);
      cursor = start;
    }

    const activeChord = findChordAt(measureStartAbs + start);
    const spellings = g.midis.map((m) => midiToSpelling(m, key, activeChord));
    const parts = splitTicksToVexDurations(dur, ppq);
    let localCur = start;

    parts.forEach((part, idx) => {
      tokens.push({
        startTickInMeasure: localCur,
        durationTicks: part.ticks,
        vexDuration: part.vex,
        dots: part.dots,
        isRest: false,
        midis: g.midis,
        spellings,
        tieFromPrev: idx === 0 ? g.tieFromPrev : true,
        tieToNext: idx === parts.length - 1 ? g.tieToNext : true,
      });
      localCur += part.ticks;
    });

    cursor = localCur;
  }

  if (cursor < measureTicks) {
    pushRest(cursor, measureTicks - cursor);
  }

  return tokens;
}

/**
 * Converts a section's melody notes into measure-by-measure polyphonic VexFlow notation tokens.
 * - Simultaneous notes with identical start & duration merge into chords (shared stem).
 * - Overlapping notes with different rhythms split cleanly into up to 2 voices.
 */
export function buildMeasureNotations(
  notes: MelodyNote[],
  bars: number,
  timeSignature: TimeSignatureSpec,
  key: KeySignatureSpec,
  chords: ChordEvent[],
  ppq = PPQ
): MeasureNotation[] {
  const measureTicks = getTicksPerBar(timeSignature, ppq);
  const minGrid = ppq / 4; // 16th note quantization for clean sheet display
  const measures: MeasureNotation[] = [];

  for (let m = 0; m < bars; m++) {
    const mStart = m * measureTicks;
    const mEnd = mStart + measureTicks;

    // Slice notes overlapping this measure
    const sliced: SlicedNote[] = [];
    for (const note of notes) {
      const nStart = note.startTick;
      const nEnd = note.startTick + note.durationTick;
      if (nEnd <= mStart || nStart >= mEnd) continue;

      const clippedStart = Math.max(nStart, mStart) - mStart;
      const clippedEnd = Math.min(nEnd, mEnd) - mStart;
      const qStart = Math.min(measureTicks - minGrid, Math.round(clippedStart / minGrid) * minGrid);
      const qEnd = Math.max(qStart + minGrid, Math.min(measureTicks, Math.round(clippedEnd / minGrid) * minGrid));
      const qDur = qEnd - qStart;
      if (qDur < minGrid) continue;

      sliced.push({
        midi: note.midi,
        startTick: qStart,
        durationTick: qDur,
        tieFromPrev: nStart < mStart,
        tieToNext: nEnd > mEnd,
      });
    }

    // Group simultaneous notes with same startTick & durationTick into chords
    const groupMap = new Map<string, ChordGroup>();
    for (const s of sliced) {
      const k = `${s.startTick}:${s.durationTick}`;
      const existing = groupMap.get(k);
      if (existing) {
        if (!existing.midis.includes(s.midi)) {
          existing.midis.push(s.midi);
          existing.midis.sort((a, b) => a - b);
        }
        existing.tieFromPrev = existing.tieFromPrev || s.tieFromPrev;
        existing.tieToNext = existing.tieToNext || s.tieToNext;
      } else {
        groupMap.set(k, {
          startTick: s.startTick,
          durationTick: s.durationTick,
          midis: [s.midi],
          tieFromPrev: s.tieFromPrev,
          tieToNext: s.tieToNext,
        });
      }
    }

    // Assign groups into up to 2 non-overlapping voices (higher pitch prioritized in Voice 1)
    const allGroups = Array.from(groupMap.values()).sort((a, b) => {
      if (a.startTick !== b.startTick) return a.startTick - b.startTick;
      const aTop = a.midis[a.midis.length - 1];
      const bTop = b.midis[b.midis.length - 1];
      return bTop - aTop;
    });

    const voice1Groups: ChordGroup[] = [];
    const voice2Groups: ChordGroup[] = [];
    let v1End = 0;
    let v2End = 0;

    for (const g of allGroups) {
      if (g.startTick >= v1End) {
        voice1Groups.push(g);
        v1End = g.startTick + g.durationTick;
      } else if (g.startTick >= v2End) {
        voice2Groups.push(g);
        v2End = g.startTick + g.durationTick;
      } else {
        // 3rd simultaneous overlapping rhythm: merge into voice 2 closest slot (already trimmed safely)
        voice2Groups.push(g);
        v2End = Math.max(v2End, g.startTick + g.durationTick);
      }
    }

    const voices: NotationToken[][] = [
      buildSingleVoiceTokens(voice1Groups, measureTicks, mStart, key, chords, ppq),
    ];

    if (voice2Groups.length > 0) {
      voices.push(buildSingleVoiceTokens(voice2Groups, measureTicks, mStart, key, chords, ppq));
    }

    const measureChords = chords
      .filter((c) => c.startTick >= mStart && c.startTick < mEnd)
      .sort((a, b) => a.startTick - b.startTick)
      .map((chord) => ({
        chord,
        beatOffset: (chord.startTick - mStart) / ppq,
      }));

    measures.push({
      measureIndex: m,
      startTick: mStart,
      endTick: mEnd,
      voices,
      chords: measureChords,
    });
  }

  return measures;
}

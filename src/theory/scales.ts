import { Note } from 'tonal';
import type { ChordCandidate, ChordQuality, KeySignatureSpec, RootNote, ScaleId } from '../types/music';
import { formatChordSymbol } from '../types/music';

export interface ScaleDefinition {
  id: ScaleId;
  name: string;
  jaName: string;
  category: '基本' | 'マイナー系' | 'モード' | 'ペンタ・ブルース';
  intervals: number[]; // semitones from root
  chordSourceScale: Exclude<ScaleId, 'major_pentatonic' | 'minor_pentatonic' | 'blues'>;
  isMinorLike: boolean;
  description: string;
}

export const SCALE_DEFINITIONS: ScaleDefinition[] = [
  {
    id: 'major',
    name: 'Major (Ionian)',
    jaName: 'メジャー',
    category: '基本',
    intervals: [0, 2, 4, 5, 7, 9, 11],
    chordSourceScale: 'major',
    isMinorLike: false,
    description: '明るく王道なポップスの基本スケール',
  },
  {
    id: 'minor',
    name: 'Natural Minor (Aeolian)',
    jaName: 'ナチュラルマイナー',
    category: '基本',
    intervals: [0, 2, 3, 5, 7, 8, 10],
    chordSourceScale: 'minor',
    isMinorLike: true,
    description: '切なさ・哀愁のあるマイナー曲の基本',
  },
  {
    id: 'harmonic_minor',
    name: 'Harmonic Minor',
    jaName: 'ハーモニックマイナー',
    category: 'マイナー系',
    intervals: [0, 2, 3, 5, 7, 8, 11],
    chordSourceScale: 'harmonic_minor',
    isMinorLike: true,
    description: '導音（長7度）が強く解決する劇的なマイナー',
  },
  {
    id: 'melodic_minor',
    name: 'Melodic Minor',
    jaName: 'メロディックマイナー',
    category: 'マイナー系',
    intervals: [0, 2, 3, 5, 7, 9, 11],
    chordSourceScale: 'melodic_minor',
    isMinorLike: true,
    description: 'ジャズや都会的な響きを持つ洗練されたマイナー',
  },
  {
    id: 'dorian',
    name: 'Dorian',
    jaName: 'ドリアン',
    category: 'モード',
    intervals: [0, 2, 3, 5, 7, 9, 10],
    chordSourceScale: 'dorian',
    isMinorLike: true,
    description: 'IVメジャーが特徴のおしゃれ・シティポップ系モード',
  },
  {
    id: 'mixolydian',
    name: 'Mixolydian',
    jaName: 'ミクソリディアン',
    category: 'モード',
    intervals: [0, 2, 4, 5, 7, 9, 10],
    chordSourceScale: 'mixolydian',
    isMinorLike: false,
    description: '♭VIIが効いたロック・ブルージーな明るいモード',
  },
  {
    id: 'lydian',
    name: 'Lydian',
    jaName: 'リディアン',
    category: 'モード',
    intervals: [0, 2, 4, 6, 7, 9, 11],
    chordSourceScale: 'lydian',
    isMinorLike: false,
    description: '♯4度による浮遊感・映画音楽的な響き',
  },
  {
    id: 'phrygian',
    name: 'Phrygian',
    jaName: 'フリジアン',
    category: 'モード',
    intervals: [0, 1, 3, 5, 7, 8, 10],
    chordSourceScale: 'phrygian',
    isMinorLike: true,
    description: '♭IIが際立つダーク・エスニックなモード',
  },
  {
    id: 'major_pentatonic',
    name: 'Major Pentatonic',
    jaName: 'メジャーペンタ',
    category: 'ペンタ・ブルース',
    intervals: [0, 2, 4, 7, 9],
    chordSourceScale: 'major',
    isMinorLike: false,
    description: '4・7度を抜いた歌いやすい5音階（コードはMajor準拠）',
  },
  {
    id: 'minor_pentatonic',
    name: 'Minor Pentatonic',
    jaName: 'マイナーペンタ',
    category: 'ペンタ・ブルース',
    intervals: [0, 3, 5, 7, 10],
    chordSourceScale: 'minor',
    isMinorLike: true,
    description: 'ロック・R&B定番の5音階（コードはMinor準拠）',
  },
  {
    id: 'blues',
    name: 'Blues Scale',
    jaName: 'ブルース',
    category: 'ペンタ・ブルース',
    intervals: [0, 3, 5, 6, 7, 10],
    chordSourceScale: 'minor',
    isMinorLike: true,
    description: 'マイナーペンタ＋ブルーノート（♭5）',
  },
];

export const SCALE_MAP: Record<ScaleId, ScaleDefinition> = Object.fromEntries(
  SCALE_DEFINITIONS.map((s) => [s.id, s])
) as Record<ScaleId, ScaleDefinition>;

export const SHARP_PITCH_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
export const FLAT_PITCH_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

const FLAT_MAJOR_ROOTS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb']);
const FLAT_MINOR_ROOTS = new Set(['D', 'G', 'C', 'F', 'Bb', 'Eb', 'Ab']);

export function noteNameToPitchClass(name: string): number {
  const chroma = Note.chroma(name);
  if (typeof chroma === 'number' && !Number.isNaN(chroma)) {
    return ((chroma % 12) + 12) % 12;
  }
  return 0;
}

export function prefersFlats(key: KeySignatureSpec): boolean {
  const def = SCALE_MAP[key.scale];
  if (def.isMinorLike) {
    return FLAT_MINOR_ROOTS.has(key.root);
  }
  return FLAT_MAJOR_ROOTS.has(key.root);
}

export function pitchClassToName(pc: number, useFlats: boolean): string {
  const norm = ((pc % 12) + 12) % 12;
  return useFlats ? FLAT_PITCH_NAMES[norm] : SHARP_PITCH_NAMES[norm];
}

export function getScalePitchClasses(key: KeySignatureSpec): number[] {
  const rootPc = noteNameToPitchClass(key.root);
  const def = SCALE_MAP[key.scale];
  return def.intervals.map((semi) => (rootPc + semi) % 12);
}

export function isMidiInScale(midi: number, key: KeySignatureSpec): boolean {
  const pc = ((midi % 12) + 12) % 12;
  return getScalePitchClasses(key).includes(pc);
}

export function snapMidiToScale(
  midi: number,
  key: KeySignatureSpec,
  direction: -1 | 0 | 1 = 0
): number {
  if (isMidiInScale(midi, key)) return midi;
  for (let delta = 1; delta <= 6; delta++) {
    if (direction < 0) {
      // Moving downward: prioritize lower scale note so downward drag never snaps back up
      if (isMidiInScale(midi - delta, key)) return midi - delta;
      if (isMidiInScale(midi + delta, key)) return midi + delta;
    } else {
      if (isMidiInScale(midi + delta, key)) return midi + delta;
      if (isMidiInScale(midi - delta, key)) return midi - delta;
    }
  }
  return midi;
}

interface DiatonicDegreeSpec {
  roman: string;
  triad: ChordQuality;
  seventh: ChordQuality;
}

const DIATONIC_SPECS: Record<ScaleDefinition['chordSourceScale'], DiatonicDegreeSpec[]> = {
  major: [
    { roman: 'I', triad: '', seventh: 'maj7' },
    { roman: 'ii', triad: 'm', seventh: 'm7' },
    { roman: 'iii', triad: 'm', seventh: 'm7' },
    { roman: 'IV', triad: '', seventh: 'maj7' },
    { roman: 'V', triad: '', seventh: '7' },
    { roman: 'vi', triad: 'm', seventh: 'm7' },
    { roman: 'vii°', triad: 'dim', seventh: 'm7b5' },
  ],
  minor: [
    { roman: 'i', triad: 'm', seventh: 'm7' },
    { roman: 'ii°', triad: 'dim', seventh: 'm7b5' },
    { roman: '♭III', triad: '', seventh: 'maj7' },
    { roman: 'iv', triad: 'm', seventh: 'm7' },
    { roman: 'v', triad: 'm', seventh: 'm7' },
    { roman: '♭VI', triad: '', seventh: 'maj7' },
    { roman: '♭VII', triad: '', seventh: '7' },
  ],
  harmonic_minor: [
    { roman: 'i', triad: 'm', seventh: 'm7' },
    { roman: 'ii°', triad: 'dim', seventh: 'm7b5' },
    { roman: '♭III+', triad: 'aug', seventh: 'maj7' },
    { roman: 'iv', triad: 'm', seventh: 'm7' },
    { roman: 'V', triad: '', seventh: '7' },
    { roman: '♭VI', triad: '', seventh: 'maj7' },
    { roman: 'vii°', triad: 'dim', seventh: 'dim7' },
  ],
  melodic_minor: [
    { roman: 'i', triad: 'm', seventh: 'm6' },
    { roman: 'ii', triad: 'm', seventh: 'm7' },
    { roman: '♭III+', triad: 'aug', seventh: 'maj7' },
    { roman: 'IV', triad: '', seventh: '7' },
    { roman: 'V', triad: '', seventh: '7' },
    { roman: 'vi°', triad: 'dim', seventh: 'm7b5' },
    { roman: 'vii°', triad: 'dim', seventh: 'm7b5' },
  ],
  dorian: [
    { roman: 'i', triad: 'm', seventh: 'm7' },
    { roman: 'ii', triad: 'm', seventh: 'm7' },
    { roman: '♭III', triad: '', seventh: 'maj7' },
    { roman: 'IV', triad: '', seventh: '7' },
    { roman: 'v', triad: 'm', seventh: 'm7' },
    { roman: 'vi°', triad: 'dim', seventh: 'm7b5' },
    { roman: '♭VII', triad: '', seventh: 'maj7' },
  ],
  mixolydian: [
    { roman: 'I', triad: '', seventh: '7' },
    { roman: 'ii', triad: 'm', seventh: 'm7' },
    { roman: 'iii°', triad: 'dim', seventh: 'm7b5' },
    { roman: 'IV', triad: '', seventh: 'maj7' },
    { roman: 'v', triad: 'm', seventh: 'm7' },
    { roman: 'vi', triad: 'm', seventh: 'm7' },
    { roman: '♭VII', triad: '', seventh: 'maj7' },
  ],
  lydian: [
    { roman: 'I', triad: '', seventh: 'maj7' },
    { roman: 'II', triad: '', seventh: '7' },
    { roman: 'iii', triad: 'm', seventh: 'm7' },
    { roman: '♯iv°', triad: 'dim', seventh: 'm7b5' },
    { roman: 'V', triad: '', seventh: 'maj7' },
    { roman: 'vi', triad: 'm', seventh: 'm7' },
    { roman: 'vii', triad: 'm', seventh: 'm7' },
  ],
  phrygian: [
    { roman: 'i', triad: 'm', seventh: 'm7' },
    { roman: '♭II', triad: '', seventh: 'maj7' },
    { roman: '♭III', triad: '', seventh: '7' },
    { roman: 'iv', triad: 'm', seventh: 'm7' },
    { roman: 'v°', triad: 'dim', seventh: 'm7b5' },
    { roman: '♭VI', triad: '', seventh: 'maj7' },
    { roman: '♭vii', triad: 'm', seventh: 'm7' },
  ],
};

export function getDiatonicChords(
  key: KeySignatureSpec,
  useSevenths: boolean
): ChordCandidate[] {
  const def = SCALE_MAP[key.scale];
  const sourceScale = SCALE_MAP[def.chordSourceScale];
  const degreeSpecs = DIATONIC_SPECS[def.chordSourceScale];
  const rootPc = noteNameToPitchClass(key.root);
  const useFlats = prefersFlats(key);

  return sourceScale.intervals.map((semi, idx) => {
    const pc = (rootPc + semi) % 12;
    const spec = degreeSpecs[idx];
    const preferFlatForDegree =
      useFlats || spec.roman.includes('♭');
    const root = pitchClassToName(pc, spec.roman.includes('♯') ? false : preferFlatForDegree);
    const quality = useSevenths ? spec.seventh : spec.triad;
    return {
      root,
      quality,
      bass: null,
      tensions: [],
      symbol: formatChordSymbol({ root, quality }),
      roman: spec.roman,
      isBorrowed: false,
      borrowCategory: null,
      borrowLabel: null,
    };
  });
}

/**
 * Returns VexFlow key signature string (e.g. 'C', 'G', 'Bb', 'Am', 'F#m')
 * and MIDI Key Signature meta values (sf: -7..+7, mi: 0 major / 1 minor).
 */
export function getKeySignatureInfo(key: KeySignatureSpec): {
  vexFlowKey: string;
  midiSf: number;
  midiMi: 0 | 1;
} {
  const def = SCALE_MAP[key.scale];
  const root = key.root;

  // Map root + major/minor to standard key signature fifths
  const majorFifths: Record<RootNote, number> = {
    C: 0,
    G: 1,
    D: 2,
    A: 3,
    E: 4,
    B: 5,
    'F#': 6,
    Db: -5,
    Ab: -4,
    Eb: -3,
    Bb: -2,
    F: -1,
  };

  const minorFifths: Record<RootNote, number> = {
    A: 0,
    E: 1,
    B: 2,
    'F#': 3,
    Db: 4, // C#m
    Ab: 5, // G#m
    Eb: -6, // Ebm
    Bb: -5,
    F: -4,
    C: -3,
    G: -2,
    D: -1,
  };

  const vexMinorName: Record<RootNote, string> = {
    A: 'Am',
    E: 'Em',
    B: 'Bm',
    'F#': 'F#m',
    Db: 'C#m',
    Ab: 'G#m',
    Eb: 'Ebm',
    Bb: 'Bbm',
    F: 'Fm',
    C: 'Cm',
    G: 'Gm',
    D: 'Dm',
  };

  if (def.isMinorLike) {
    return {
      vexFlowKey: vexMinorName[root],
      midiSf: minorFifths[root],
      midiMi: 1,
    };
  }
  return {
    vexFlowKey: root,
    midiSf: majorFifths[root],
    midiMi: 0,
  };
}

export const PPQ = 480;

export type RootNote =
  | 'C'
  | 'Db'
  | 'D'
  | 'Eb'
  | 'E'
  | 'F'
  | 'F#'
  | 'G'
  | 'Ab'
  | 'A'
  | 'Bb'
  | 'B';

export const ROOT_NOTES: { value: RootNote; label: string }[] = [
  { value: 'C', label: 'C' },
  { value: 'Db', label: 'C♯ / D♭' },
  { value: 'D', label: 'D' },
  { value: 'Eb', label: 'D♯ / E♭' },
  { value: 'E', label: 'E' },
  { value: 'F', label: 'F' },
  { value: 'F#', label: 'F♯ / G♭' },
  { value: 'G', label: 'G' },
  { value: 'Ab', label: 'G♯ / A♭' },
  { value: 'A', label: 'A' },
  { value: 'Bb', label: 'A♯ / B♭' },
  { value: 'B', label: 'B' },
];

export type ScaleId =
  | 'major'
  | 'minor'
  | 'harmonic_minor'
  | 'melodic_minor'
  | 'dorian'
  | 'mixolydian'
  | 'lydian'
  | 'phrygian'
  | 'major_pentatonic'
  | 'minor_pentatonic'
  | 'blues';

export type ChordQuality =
  | ''
  | 'm'
  | '7'
  | 'maj7'
  | 'm7'
  | 'dim'
  | 'dim7'
  | 'm7b5'
  | 'aug'
  | 'sus4'
  | 'sus2'
  | '6'
  | 'm6'
  | 'add9'
  | 'madd9'
  | '9'
  | 'maj9'
  | 'm9';

export type BorrowCategory =
  | 'modal_interchange'
  | 'secondary_dominant'
  | 'tritone_sub'
  | 'passing_dim_aug'
  | 'custom';

export type AccompanimentStyle =
  | 'block'
  | 'four_beat'
  | 'arp_up'
  | 'arp_down'
  | 'pop_rhythm';

export type VoicingMode = 'auto_voice_leading' | 'closed' | 'open';

export type ChordInstrument =
  | 'piano'
  | 'electric_piano'
  | 'acoustic_guitar'
  | 'warm_pad';

export type MelodyInstrument =
  | 'piano'
  | 'electric_piano'
  | 'synth_lead'
  | 'flute'
  | 'bell';

export type SectionType =
  | 'intro'
  | 'verse'
  | 'pre_chorus'
  | 'chorus'
  | 'interlude'
  | 'bridge'
  | 'outro'
  | 'custom';

export type GridTicks = 480 | 240 | 120 | 160 | 80 | 30;

export interface KeySignatureSpec {
  root: RootNote;
  scale: ScaleId;
}

export interface TimeSignatureSpec {
  numerator: 2 | 3 | 4 | 6;
  denominator: 4 | 8;
}

export interface ChordEvent {
  id: string;
  startTick: number;
  durationTick: number;
  root: string; // e.g. 'C', 'F#', 'Ab'
  quality: ChordQuality;
  bass: string | null;
  tensions: string[];
  isBorrowed: boolean;
  borrowCategory: BorrowCategory | null;
  borrowLabel: string | null;
  degreeLabel?: string;
}

export interface MelodyNote {
  id: string;
  midi: number; // 21..108
  startTick: number;
  durationTick: number;
  velocity: number; // 1..127
}

export interface Section {
  id: string;
  name: string;
  type: SectionType;
  color: string;
  bars: number;
  keyOverride: KeySignatureSpec | null;
  chords: ChordEvent[];
  melodyNotes: MelodyNote[];
}

export interface TrackSettings {
  chord: {
    instrument: ChordInstrument;
    volume: number; // 0..1
    muted: boolean;
    solo: boolean;
    accompanimentStyle: AccompanimentStyle;
    voicingMode: VoicingMode;
  };
  melody: {
    instrument: MelodyInstrument;
    volume: number; // 0..1
    muted: boolean;
    solo: boolean;
  };
}

export interface SongProject {
  id: string;
  title: string;
  memo: string;
  createdAt: string;
  updatedAt: string;
  ppq: number;
  bpm: number;
  timeSignature: TimeSignatureSpec;
  defaultKey: KeySignatureSpec;
  tracks: TrackSettings;
  sections: Section[];
}

export interface ChordCandidate {
  root: string;
  quality: ChordQuality;
  bass: string | null;
  tensions: string[];
  symbol: string;
  roman: string;
  isBorrowed: boolean;
  borrowCategory: BorrowCategory | null;
  borrowLabel: string | null;
  hint?: string;
}

export interface MidiExportOptions {
  mode: 'format1_combined' | 'split_zip' | 'chords_only' | 'melody_only';
  scope: 'all_sections' | 'active_section';
  chordRhythm: 'follow_style' | 'block';
  useVoiceLeading: boolean;
  addBassNote: boolean;
  includeMarkers: boolean;
  includeChordText: boolean;
}

export function getTicksPerBar(ts: TimeSignatureSpec, ppq = PPQ): number {
  return Math.round(ts.numerator * (4 / ts.denominator) * ppq);
}

export function formatChordSymbol(chord: {
  root: string;
  quality: ChordQuality;
  tensions?: string[];
  bass?: string | null;
}): string {
  const rootPretty = chord.root.replace(/#/g, '♯').replace(/b/g, '♭');
  const q = chord.quality;
  const tens = chord.tensions && chord.tensions.length > 0 ? `(${chord.tensions.join(',')})` : '';
  const bass = chord.bass ? `/${chord.bass.replace(/#/g, '♯').replace(/b/g, '♭')}` : '';
  return `${rootPretty}${q}${tens}${bass}`;
}

export function formatChordAscii(chord: {
  root: string;
  quality: ChordQuality;
  tensions?: string[];
  bass?: string | null;
}): string {
  const tens = chord.tensions && chord.tensions.length > 0 ? `(${chord.tensions.join(',')})` : '';
  const bass = chord.bass ? `/${chord.bass}` : '';
  return `${chord.root}${chord.quality}${tens}${bass}`;
}

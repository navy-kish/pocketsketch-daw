import type { BorrowCategory, ChordEvent, ChordQuality, KeySignatureSpec, TimeSignatureSpec } from '../types/music';
import { getTicksPerBar, PPQ } from '../types/music';
import { noteNameToPitchClass, pitchClassToName, prefersFlats } from './scales';

interface PresetStep {
  semitoneOffset: number;
  quality: ChordQuality;
  bars: number;
  isBorrowed?: boolean;
  borrowCategory?: BorrowCategory;
  borrowLabel?: string;
  degreeLabel: string;
}

export interface ChordProgressionPreset {
  id: string;
  name: string;
  description: string;
  steps: PresetStep[];
}

export const CHORD_PRESETS: ChordProgressionPreset[] = [
  {
    id: 'oudou',
    name: '王道進行（IV - V - iii - vi）',
    description: 'J-POPで最も愛されるエモーショナルな定番4小節',
    steps: [
      { semitoneOffset: 5, quality: 'maj7', bars: 1, degreeLabel: 'IVmaj7' },
      { semitoneOffset: 7, quality: '7', bars: 1, degreeLabel: 'V7' },
      { semitoneOffset: 4, quality: 'm7', bars: 1, degreeLabel: 'iiim7' },
      { semitoneOffset: 9, quality: 'm7', bars: 1, degreeLabel: 'vim7' },
    ],
  },
  {
    id: 'marusa',
    name: '丸サ進行（借用入り）',
    description: 'セカンダリードミナントが効いた都会的・おしゃれ進行',
    steps: [
      { semitoneOffset: 5, quality: 'maj7', bars: 1, degreeLabel: 'IVmaj7' },
      {
        semitoneOffset: 4,
        quality: '7',
        bars: 1,
        isBorrowed: true,
        borrowCategory: 'secondary_dominant',
        borrowLabel: 'セカンダリー',
        degreeLabel: 'V7/vi',
      },
      { semitoneOffset: 9, quality: 'm7', bars: 1, degreeLabel: 'vim7' },
      {
        semitoneOffset: 0,
        quality: '7',
        bars: 1,
        isBorrowed: true,
        borrowCategory: 'secondary_dominant',
        borrowLabel: 'セカンダリー',
        degreeLabel: 'V7/IV',
      },
    ],
  },
  {
    id: 'komuro',
    name: '小室進行（vi - IV - V - I）',
    description: '疾走感と切なさを兼ね備えたサビ定番',
    steps: [
      { semitoneOffset: 9, quality: 'm7', bars: 1, degreeLabel: 'vim7' },
      { semitoneOffset: 5, quality: 'maj7', bars: 1, degreeLabel: 'IVmaj7' },
      { semitoneOffset: 7, quality: '7', bars: 1, degreeLabel: 'V7' },
      { semitoneOffset: 0, quality: 'maj7', bars: 1, degreeLabel: 'Imaj7' },
    ],
  },
  {
    id: 'sdm_ballad',
    name: '切ない借用進行（I - V - vi - ivm）',
    description: '同主短調の ivm7 を借用した泣けるバラード進行',
    steps: [
      { semitoneOffset: 0, quality: 'maj7', bars: 1, degreeLabel: 'Imaj7' },
      { semitoneOffset: 7, quality: '', bars: 1, degreeLabel: 'V' },
      { semitoneOffset: 9, quality: 'm7', bars: 1, degreeLabel: 'vim7' },
      {
        semitoneOffset: 5,
        quality: 'm7',
        bars: 1,
        isBorrowed: true,
        borrowCategory: 'modal_interchange',
        borrowLabel: '同主短調',
        degreeLabel: 'ivm7',
      },
    ],
  },
  {
    id: 'canon',
    name: 'カノン進行（4小節圧縮）',
    description: '2拍ごとに流れる美しい下降ベースライン進行',
    steps: [
      { semitoneOffset: 0, quality: '', bars: 0.5, degreeLabel: 'I' },
      { semitoneOffset: 7, quality: '', bars: 0.5, degreeLabel: 'V' },
      { semitoneOffset: 9, quality: 'm', bars: 0.5, degreeLabel: 'vi' },
      { semitoneOffset: 4, quality: 'm', bars: 0.5, degreeLabel: 'iii' },
      { semitoneOffset: 5, quality: '', bars: 0.5, degreeLabel: 'IV' },
      { semitoneOffset: 0, quality: '', bars: 0.5, degreeLabel: 'I' },
      { semitoneOffset: 5, quality: '', bars: 0.5, degreeLabel: 'IV' },
      { semitoneOffset: 7, quality: '7', bars: 0.5, degreeLabel: 'V7' },
    ],
  },
];

export function instantiatePresetChords(
  preset: ChordProgressionPreset,
  key: KeySignatureSpec,
  timeSignature: TimeSignatureSpec,
  totalBars: number,
  ppq = PPQ
): ChordEvent[] {
  const rootPc = noteNameToPitchClass(key.root);
  const useFlats = prefersFlats(key);
  const ticksPerBar = getTicksPerBar(timeSignature, ppq);
  const maxTick = totalBars * ticksPerBar;

  const events: ChordEvent[] = [];
  let cursor = 0;
  let seq = 0;

  while (cursor < maxTick) {
    for (const step of preset.steps) {
      if (cursor >= maxTick) break;
      const dur = Math.min(Math.round(step.bars * ticksPerBar), maxTick - cursor);
      const pc = (rootPc + step.semitoneOffset) % 12;
      const root = pitchClassToName(pc, step.isBorrowed ? true : useFlats);
      events.push({
        id: `ch_${Date.now()}_${seq++}_${Math.random().toString(36).slice(2, 6)}`,
        startTick: cursor,
        durationTick: dur,
        root,
        quality: step.quality,
        bass: null,
        tensions: [],
        isBorrowed: Boolean(step.isBorrowed),
        borrowCategory: step.borrowCategory ?? null,
        borrowLabel: step.borrowLabel ?? null,
        degreeLabel: step.degreeLabel,
      });
      cursor += dur;
    }
  }

  return events;
}

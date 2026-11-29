import Dexie, { type Table } from 'dexie';
import { PPQ, type SongProject } from '../types/music';

class PocketSketchDB extends Dexie {
  projects!: Table<SongProject, string>;

  constructor() {
    super('PocketSketchDAW_DB');
    this.version(1).stores({
      projects: 'id, updatedAt',
    });
  }
}

export const db = new PocketSketchDB();

export function createDemoProject(): SongProject {
  const now = new Date().toISOString();
  const bar = PPQ * 4;
  return {
    id: `proj_demo_${Date.now()}`,
    title: 'Twilight Commute (Demo)',
    memo: '借用和音（E7 / Fm7）とハモリ入りメロディのサンプルスケッチ',
    createdAt: now,
    updatedAt: now,
    ppq: PPQ,
    bpm: 112,
    timeSignature: { numerator: 4, denominator: 4 },
    defaultKey: { root: 'C', scale: 'major' },
    tracks: {
      chord: {
        instrument: 'electric_piano',
        volume: 0.72,
        muted: false,
        solo: false,
        accompanimentStyle: 'pop_rhythm',
        voicingMode: 'auto_voice_leading',
      },
      melody: {
        instrument: 'piano',
        volume: 0.88,
        muted: false,
        solo: false,
      },
    },
    sections: [
      {
        id: 'sec_verse_demo',
        name: 'Aメロ',
        type: 'verse',
        color: '#38bdf8',
        bars: 4,
        keyOverride: null,
        chords: [
          {
            id: 'ch_d1',
            startTick: 0,
            durationTick: bar,
            root: 'C',
            quality: 'maj7',
            bass: null,
            tensions: [],
            isBorrowed: false,
            borrowCategory: null,
            borrowLabel: null,
            degreeLabel: 'Imaj7',
          },
          {
            id: 'ch_d2',
            startTick: bar,
            durationTick: bar,
            root: 'E',
            quality: '7',
            bass: null,
            tensions: [],
            isBorrowed: true,
            borrowCategory: 'secondary_dominant',
            borrowLabel: 'セカンダリー',
            degreeLabel: 'V7/vi',
          },
          {
            id: 'ch_d3',
            startTick: bar * 2,
            durationTick: bar,
            root: 'A',
            quality: 'm7',
            bass: null,
            tensions: [],
            isBorrowed: false,
            borrowCategory: null,
            borrowLabel: null,
            degreeLabel: 'vim7',
          },
          {
            id: 'ch_d4',
            startTick: bar * 3,
            durationTick: bar,
            root: 'F',
            quality: 'm7',
            bass: null,
            tensions: [],
            isBorrowed: true,
            borrowCategory: 'modal_interchange',
            borrowLabel: '同主短調',
            degreeLabel: 'ivm7',
          },
        ],
        melodyNotes: [
          // Bar 1 (Cmaj7): E5 - G5 - B5
          { id: 'mn_1', midi: 76, startTick: 0, durationTick: 480, velocity: 96 },
          { id: 'mn_2', midi: 79, startTick: 480, durationTick: 480, velocity: 92 },
          { id: 'mn_3', midi: 83, startTick: 960, durationTick: 720, velocity: 100 },
          { id: 'mn_4', midi: 79, startTick: 1680, durationTick: 240, velocity: 84 },
          // Bar 2 (E7 borrowed): G#5 + E5 harmony
          { id: 'mn_5', midi: 80, startTick: bar, durationTick: 960, velocity: 98 },
          { id: 'mn_5h', midi: 76, startTick: bar, durationTick: 960, velocity: 78 },
          { id: 'mn_6', midi: 76, startTick: bar + 960, durationTick: 480, velocity: 88 },
          { id: 'mn_7', midi: 74, startTick: bar + 1440, durationTick: 480, velocity: 86 },
          // Bar 3 (Am7): C5 - E5 - G5
          { id: 'mn_8', midi: 72, startTick: bar * 2, durationTick: 720, velocity: 94 },
          { id: 'mn_9', midi: 76, startTick: bar * 2 + 720, durationTick: 240, velocity: 88 },
          { id: 'mn_10', midi: 79, startTick: bar * 2 + 960, durationTick: 960, velocity: 96 },
          // Bar 4 (Fm7 borrowed): Ab5 + F5 harmony -> G5
          { id: 'mn_11', midi: 80, startTick: bar * 3, durationTick: 960, velocity: 100 },
          { id: 'mn_11h', midi: 77, startTick: bar * 3, durationTick: 960, velocity: 78 },
          { id: 'mn_12', midi: 79, startTick: bar * 3 + 960, durationTick: 960, velocity: 92 },
        ],
      },
      {
        id: 'sec_chorus_demo',
        name: 'サビ',
        type: 'chorus',
        color: '#f43f5e',
        bars: 4,
        keyOverride: null,
        chords: [
          {
            id: 'ch_c1',
            startTick: 0,
            durationTick: bar,
            root: 'F',
            quality: 'maj7',
            bass: null,
            tensions: [],
            isBorrowed: false,
            borrowCategory: null,
            borrowLabel: null,
            degreeLabel: 'IVmaj7',
          },
          {
            id: 'ch_c2',
            startTick: bar,
            durationTick: bar,
            root: 'G',
            quality: '7',
            bass: null,
            tensions: [],
            isBorrowed: false,
            borrowCategory: null,
            borrowLabel: null,
            degreeLabel: 'V7',
          },
          {
            id: 'ch_c3',
            startTick: bar * 2,
            durationTick: bar,
            root: 'E',
            quality: 'm7',
            bass: null,
            tensions: [],
            isBorrowed: false,
            borrowCategory: null,
            borrowLabel: null,
            degreeLabel: 'iiim7',
          },
          {
            id: 'ch_c4',
            startTick: bar * 3,
            durationTick: bar,
            root: 'A',
            quality: 'm7',
            bass: null,
            tensions: [],
            isBorrowed: false,
            borrowCategory: null,
            borrowLabel: null,
            degreeLabel: 'vim7',
          },
        ],
        melodyNotes: [
          { id: 'cm_1', midi: 81, startTick: 0, durationTick: 480, velocity: 104 },
          { id: 'cm_1h', midi: 77, startTick: 0, durationTick: 480, velocity: 80 },
          { id: 'cm_2', midi: 83, startTick: 480, durationTick: 480, velocity: 102 },
          { id: 'cm_3', midi: 84, startTick: 960, durationTick: 960, velocity: 108 },
          { id: 'cm_4', midi: 83, startTick: bar, durationTick: 720, velocity: 98 },
          { id: 'cm_5', midi: 79, startTick: bar + 720, durationTick: 240, velocity: 90 },
          { id: 'cm_6', midi: 77, startTick: bar + 960, durationTick: 960, velocity: 94 },
          { id: 'cm_7', midi: 76, startTick: bar * 2, durationTick: 960, velocity: 98 },
          { id: 'cm_8', midi: 79, startTick: bar * 2 + 960, durationTick: 960, velocity: 100 },
          { id: 'cm_9', midi: 81, startTick: bar * 3, durationTick: 1440, velocity: 104 },
          { id: 'cm_9h', midi: 76, startTick: bar * 3, durationTick: 1440, velocity: 82 },
        ],
      },
    ],
  };
}

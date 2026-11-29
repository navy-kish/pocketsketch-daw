import { describe, expect, it } from 'vitest';
import { buildCombinedMidi, buildSplitMidi } from '../src/midi/smfWriter';
import { PPQ, type MidiExportOptions, type SongProject } from '../src/types/music';

function readUint16(buf: Uint8Array, offset: number): number {
  return (buf[offset] << 8) | buf[offset + 1];
}

function readUint32(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] << 24) |
      (buf[offset + 1] << 16) |
      (buf[offset + 2] << 8) |
      buf[offset + 3]) >>>
    0
  );
}

function readAscii(buf: Uint8Array, offset: number, len: number): string {
  return new TextDecoder().decode(buf.slice(offset, offset + len));
}

function parseTrackChunks(buf: Uint8Array): Uint8Array[] {
  const tracks: Uint8Array[] = [];
  let pos = 14; // after MThd (4 + 4 + 6)
  while (pos < buf.length) {
    const tag = readAscii(buf, pos, 4);
    expect(tag).toBe('MTrk');
    const len = readUint32(buf, pos + 4);
    tracks.push(buf.slice(pos + 8, pos + 8 + len));
    pos += 8 + len;
  }
  return tracks;
}

function containsSequence(haystack: Uint8Array, needle: number[]): boolean {
  for (let i = 0; i <= haystack.length - needle.length; i++) {
    let ok = true;
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

const sampleProject: SongProject = {
  id: 'p1',
  title: 'Test Sketch',
  memo: '',
  createdAt: '2026-11-29T00:00:00Z',
  updatedAt: '2026-11-29T00:00:00Z',
  ppq: PPQ,
  bpm: 120,
  timeSignature: { numerator: 4, denominator: 4 },
  defaultKey: { root: 'C', scale: 'major' },
  tracks: {
    chord: {
      instrument: 'electric_piano',
      volume: 0.8,
      muted: false,
      solo: false,
      accompanimentStyle: 'block',
      voicingMode: 'auto_voice_leading',
    },
    melody: {
      instrument: 'piano',
      volume: 0.9,
      muted: false,
      solo: false,
    },
  },
  sections: [
    {
      id: 'sec_a',
      name: 'Verse',
      type: 'verse',
      color: '#3B82F6',
      bars: 2,
      keyOverride: null,
      chords: [
        {
          id: 'ch1',
          startTick: 0,
          durationTick: PPQ * 4,
          root: 'C',
          quality: 'maj7',
          bass: null,
          tensions: [],
          isBorrowed: false,
          borrowCategory: null,
          borrowLabel: null,
        },
        {
          id: 'ch2',
          startTick: PPQ * 4,
          durationTick: PPQ * 4,
          root: 'F',
          quality: 'm7',
          bass: null,
          tensions: [],
          isBorrowed: true,
          borrowCategory: 'modal_interchange',
          borrowLabel: '同主短調',
        },
      ],
      melodyNotes: [
        { id: 'n1', midi: 72, startTick: 0, durationTick: PPQ, velocity: 100 },
        { id: 'n2', midi: 76, startTick: 0, durationTick: PPQ, velocity: 90 },
      ],
    },
    {
      id: 'sec_b',
      name: 'Chorus',
      type: 'chorus',
      color: '#EF4444',
      bars: 2,
      keyOverride: { root: 'G', scale: 'major' },
      chords: [
        {
          id: 'ch3',
          startTick: 0,
          durationTick: PPQ * 4,
          root: 'G',
          quality: '',
          bass: null,
          tensions: [],
          isBorrowed: false,
          borrowCategory: null,
          borrowLabel: null,
        },
      ],
      melodyNotes: [
        { id: 'n3', midi: 79, startTick: 0, durationTick: PPQ * 2, velocity: 110 },
      ],
    },
  ],
};

const defaultOptions: MidiExportOptions = {
  mode: 'format1_combined',
  scope: 'all_sections',
  chordRhythm: 'follow_style',
  useVoiceLeading: true,
  addBassNote: true,
  includeMarkers: true,
  includeChordText: true,
};

describe('SMF MIDI Exporter', () => {
  it('writes valid Format 1 combined MIDI with 3 tracks, tempo, markers, and chord text', () => {
    const midi = buildCombinedMidi(sampleProject, defaultOptions);

    expect(readAscii(midi, 0, 4)).toBe('MThd');
    expect(readUint32(midi, 4)).toBe(6);
    expect(readUint16(midi, 8)).toBe(1); // Format 1
    expect(readUint16(midi, 10)).toBe(3); // Meta + Chords + Melody
    expect(readUint16(midi, 12)).toBe(480); // PPQ

    const tracks = parseTrackChunks(midi);
    expect(tracks).toHaveLength(3);

    const metaTrack = tracks[0];
    // Tempo 120 BPM = 500,000 us = 0x07A120
    expect(containsSequence(metaTrack, [0xff, 0x51, 0x03, 0x07, 0xa1, 0x20])).toBe(true);
    // Time Signature 4/4 -> [0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08]
    expect(containsSequence(metaTrack, [0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08])).toBe(true);
    // Section Marker 'Verse' (0xff 0x06 0x05 ...)
    const verseBytes = Array.from(new TextEncoder().encode('Verse'));
    expect(containsSequence(metaTrack, [0xff, 0x06, verseBytes.length, ...verseBytes])).toBe(true);
    // Section Marker 'Chorus'
    const chorusBytes = Array.from(new TextEncoder().encode('Chorus'));
    expect(containsSequence(metaTrack, [0xff, 0x06, chorusBytes.length, ...chorusBytes])).toBe(true);
    // Chord Text 'Fm7'
    const fm7Bytes = Array.from(new TextEncoder().encode('Fm7'));
    expect(containsSequence(metaTrack, [0xff, 0x01, fm7Bytes.length, ...fm7Bytes])).toBe(true);

    // Track 1 has Chords on Channel 0 (NoteOn 0x90)
    expect(containsSequence(tracks[1], [0x90])).toBe(true);
    // Track 2 has Melody on Channel 1 (NoteOn 0x91) with MIDI 72 (C5) and 76 (E5)
    expect(containsSequence(tracks[2], [0x91, 72, 100])).toBe(true);
    expect(containsSequence(tracks[2], [0x91, 76, 90])).toBe(true);
  });

  it('writes two independent valid MIDI files for split export', () => {
    const { chordsMidi, melodyMidi } = buildSplitMidi(sampleProject, {
      ...defaultOptions,
      mode: 'split_zip',
    });

    expect(readAscii(chordsMidi, 0, 4)).toBe('MThd');
    expect(readUint16(chordsMidi, 10)).toBe(2); // Meta + Chords
    expect(readAscii(melodyMidi, 0, 4)).toBe('MThd');
    expect(readUint16(melodyMidi, 10)).toBe(2); // Meta + Melody

    const melodyTracks = parseTrackChunks(melodyMidi);
    // Active melody note C5 (72) on channel 0
    expect(containsSequence(melodyTracks[1], [0x90, 72, 100])).toBe(true);
    // End of Track marker present
    expect(containsSequence(melodyTracks[1], [0xff, 0x2f, 0x00])).toBe(true);
  });
});

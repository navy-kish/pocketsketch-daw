import type {
  ChordInstrument,
  MelodyInstrument,
  MidiExportOptions,
  Section,
  SongProject,
} from '../types/music';
import { formatChordAscii, getTicksPerBar, PPQ } from '../types/music';
import { getKeySignatureInfo } from '../theory/scales';
import { expandChordsToNotes, type ScheduledMidiNote } from '../theory/voicing';

const textEncoder = new TextEncoder();

interface RawMidiEvent {
  tick: number;
  order: number; // tie-breaker at same tick: 0=meta, 1=program, 2=noteOff, 3=noteOn
  bytes: number[];
}

function encodeVlq(value: number): number[] {
  let v = Math.max(0, Math.round(value));
  const out: number[] = [v & 0x7f];
  v >>= 7;
  while (v > 0) {
    out.unshift((v & 0x7f) | 0x80);
    v >>= 7;
  }
  return out;
}

function uint32BE(val: number): number[] {
  return [(val >>> 24) & 0xff, (val >>> 16) & 0xff, (val >>> 8) & 0xff, val & 0xff];
}

function uint16BE(val: number): number[] {
  return [(val >>> 8) & 0xff, val & 0xff];
}

function metaEvent(type: number, data: number[]): number[] {
  return [0xff, type, ...encodeVlq(data.length), ...data];
}

function metaText(type: number, text: string): number[] {
  const bytes = Array.from(textEncoder.encode(text));
  return metaEvent(type, bytes);
}

function buildTrackChunk(events: RawMidiEvent[]): number[] {
  const sorted = [...events].sort((a, b) => {
    if (a.tick !== b.tick) return a.tick - b.tick;
    return a.order - b.order;
  });

  const body: number[] = [];
  let lastTick = 0;

  for (const ev of sorted) {
    const tick = Math.max(lastTick, Math.round(ev.tick));
    const delta = tick - lastTick;
    lastTick = tick;
    body.push(...encodeVlq(delta), ...ev.bytes);
  }

  // End of Track meta event
  body.push(0x00, 0xff, 0x2f, 0x00);

  // 'MTrk'
  return [0x4d, 0x54, 0x72, 0x6b, ...uint32BE(body.length), ...body];
}

function buildSmfFile(tracks: RawMidiEvent[][], ppq = PPQ): Uint8Array {
  const format = tracks.length > 1 ? 1 : 0;
  // 'MThd', length=6, format, numTracks, division
  const header = [
    0x4d,
    0x54,
    0x68,
    0x64,
    ...uint32BE(6),
    ...uint16BE(format),
    ...uint16BE(tracks.length),
    ...uint16BE(ppq),
  ];

  const trackBytes: number[] = [];
  for (const trk of tracks) {
    trackBytes.push(...buildTrackChunk(trk));
  }

  return new Uint8Array([...header, ...trackBytes]);
}

const CHORD_PROGRAM: Record<ChordInstrument, number> = {
  piano: 0, // Acoustic Grand Piano
  electric_piano: 4, // Electric Piano 1
  acoustic_guitar: 24, // Acoustic Guitar (nylon)
  warm_pad: 89, // Pad 2 (warm)
};

const MELODY_PROGRAM: Record<MelodyInstrument, number> = {
  piano: 0,
  electric_piano: 4,
  synth_lead: 80, // Lead 1 (square)
  flute: 73, // Flute
  bell: 10, // Music Box / Bell
};

function selectTargetSections(
  project: SongProject,
  scope: MidiExportOptions['scope'],
  activeSectionId?: string
): Section[] {
  if (scope === 'active_section' && activeSectionId) {
    const found = project.sections.find((s) => s.id === activeSectionId);
    if (found) return [found];
  }
  return project.sections;
}

function buildMetaTrack(
  project: SongProject,
  sections: Section[],
  options: MidiExportOptions
): RawMidiEvent[] {
  const events: RawMidiEvent[] = [];
  const ppq = project.ppq || PPQ;
  const ticksPerBar = getTicksPerBar(project.timeSignature, ppq);

  // Track name
  events.push({ tick: 0, order: 0, bytes: metaText(0x03, `${project.title} (Meta)`) });

  // Tempo (microseconds per quarter note)
  const usPerBeat = Math.round(60_000_000 / Math.max(20, project.bpm));
  events.push({
    tick: 0,
    order: 0,
    bytes: metaEvent(0x51, [(usPerBeat >>> 16) & 0xff, (usPerBeat >>> 8) & 0xff, usPerBeat & 0xff]),
  });

  // Time signature
  const denomPow = Math.round(Math.log2(project.timeSignature.denominator));
  events.push({
    tick: 0,
    order: 0,
    bytes: metaEvent(0x58, [project.timeSignature.numerator, denomPow, 24, 8]),
  });

  let cursorTick = 0;
  let lastKeyStr = '';

  for (const sec of sections) {
    const secKey = sec.keyOverride ?? project.defaultKey;
    const keyInfo = getKeySignatureInfo(secKey);
    const keyStr = `${keyInfo.midiSf}:${keyInfo.midiMi}`;

    if (keyStr !== lastKeyStr) {
      events.push({
        tick: cursorTick,
        order: 0,
        bytes: metaEvent(0x59, [keyInfo.midiSf & 0xff, keyInfo.midiMi]),
      });
      lastKeyStr = keyStr;
    }

    if (options.includeMarkers) {
      events.push({
        tick: cursorTick,
        order: 0,
        bytes: metaText(0x06, sec.name),
      });
    }

    if (options.includeChordText) {
      const sortedChords = [...sec.chords].sort((a, b) => a.startTick - b.startTick);
      for (const ch of sortedChords) {
        events.push({
          tick: cursorTick + ch.startTick,
          order: 0,
          bytes: metaText(0x01, formatChordAscii(ch)),
        });
      }
    }

    cursorTick += sec.bars * ticksPerBar;
  }

  return events;
}

function buildNotesTrack(
  trackName: string,
  channel: number,
  program: number,
  notes: ScheduledMidiNote[]
): RawMidiEvent[] {
  const ch = channel & 0x0f;
  const events: RawMidiEvent[] = [
    { tick: 0, order: 0, bytes: metaText(0x03, trackName) },
    { tick: 0, order: 1, bytes: [0xc0 | ch, program & 0x7f] },
  ];

  for (const n of notes) {
    const pitch = Math.max(0, Math.min(127, Math.round(n.midi)));
    const vel = Math.max(1, Math.min(127, Math.round(n.velocity)));
    const start = Math.max(0, Math.round(n.startTick));
    const end = Math.max(start + 1, Math.round(n.startTick + n.durationTick));

    events.push({ tick: start, order: 3, bytes: [0x90 | ch, pitch, vel] });
    events.push({ tick: end, order: 2, bytes: [0x80 | ch, pitch, 0] });
  }

  return events;
}

function collectTimelineNotes(
  project: SongProject,
  sections: Section[],
  options: MidiExportOptions
): { chordNotes: ScheduledMidiNote[]; melodyNotes: ScheduledMidiNote[] } {
  const ppq = project.ppq || PPQ;
  const ticksPerBar = getTicksPerBar(project.timeSignature, ppq);
  const style =
    options.chordRhythm === 'block' ? 'block' : project.tracks.chord.accompanimentStyle;
  const voicingMode = options.useVoiceLeading ? project.tracks.chord.voicingMode : 'closed';

  const chordNotes: ScheduledMidiNote[] = [];
  const melodyNotes: ScheduledMidiNote[] = [];

  let cursorTick = 0;

  for (const sec of sections) {
    const expanded = expandChordsToNotes(
      sec.chords,
      style,
      voicingMode,
      options.addBassNote,
      ppq
    );
    for (const n of expanded) {
      chordNotes.push({ ...n, startTick: n.startTick + cursorTick });
    }
    for (const n of sec.melodyNotes) {
      melodyNotes.push({
        midi: n.midi,
        startTick: n.startTick + cursorTick,
        durationTick: n.durationTick,
        velocity: n.velocity,
      });
    }
    cursorTick += sec.bars * ticksPerBar;
  }

  return { chordNotes, melodyNotes };
}

/**
 * Generates a Format 1 Standard MIDI File containing:
 * - Track 0: Tempo, Time Signature, Key Signature, Section Markers, Chord Texts
 * - Track 1 (Ch 1): Chords
 * - Track 2 (Ch 2): Melody
 */
export function buildCombinedMidi(
  project: SongProject,
  options: MidiExportOptions,
  activeSectionId?: string
): Uint8Array {
  const sections = selectTargetSections(project, options.scope, activeSectionId);
  const metaTrack = buildMetaTrack(project, sections, options);
  const { chordNotes, melodyNotes } = collectTimelineNotes(project, sections, options);

  const chordsTrack = buildNotesTrack(
    'Chords',
    0,
    CHORD_PROGRAM[project.tracks.chord.instrument] ?? 0,
    chordNotes
  );
  const melodyTrack = buildNotesTrack(
    'Melody',
    1,
    MELODY_PROGRAM[project.tracks.melody.instrument] ?? 0,
    melodyNotes
  );

  return buildSmfFile([metaTrack, chordsTrack, melodyTrack], project.ppq || PPQ);
}

/**
 * Generates two independent Format 1 MIDI files (Chords and Melody),
 * each carrying full tempo, time signature, key signature, and section markers.
 */
export function buildSplitMidi(
  project: SongProject,
  options: MidiExportOptions,
  activeSectionId?: string
): { chordsMidi: Uint8Array; melodyMidi: Uint8Array } {
  const sections = selectTargetSections(project, options.scope, activeSectionId);
  const metaTrack = buildMetaTrack(project, sections, options);
  const { chordNotes, melodyNotes } = collectTimelineNotes(project, sections, options);

  const chordsTrack = buildNotesTrack(
    'Chords',
    0,
    CHORD_PROGRAM[project.tracks.chord.instrument] ?? 0,
    chordNotes
  );
  const melodyTrack = buildNotesTrack(
    'Melody',
    0,
    MELODY_PROGRAM[project.tracks.melody.instrument] ?? 0,
    melodyNotes
  );

  const ppq = project.ppq || PPQ;
  return {
    chordsMidi: buildSmfFile([metaTrack, chordsTrack], ppq),
    melodyMidi: buildSmfFile([metaTrack, melodyTrack], ppq),
  };
}

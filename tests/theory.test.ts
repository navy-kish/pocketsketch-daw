import { describe, expect, it } from 'vitest';
import { current, produce } from 'immer';
import {
  getDiatonicChords,
  getKeySignatureInfo,
  getScalePitchClasses,
  SCALE_DEFINITIONS,
  snapMidiToScale,
} from '../src/theory/scales';
import { getBorrowedChordGroups } from '../src/theory/borrowed';
import { classifyChordFunction, getNextChordSuggestions } from '../src/theory/progression';
import { applyBarsPaste, extractBarsSlice } from '../src/theory/barCopy';
import {
  clampGroupPitchDelta,
  clampGroupTickDelta,
  invertSelectedNoteIds,
  selectFollowingNoteIds,
  selectPrecedingNoteIds,
} from '../src/theory/noteSelection';
import { buildChordVoicing, expandChordsToNotes } from '../src/theory/voicing';
import { buildMeasureNotations, midiToSpelling } from '../src/theory/notation';
import { PPQ, type ChordEvent, type MelodyNote, type Section } from '../src/types/music';

describe('Music Theory Engine', () => {
  it('generates valid diatonic chords for all 11 scales', () => {
    for (const def of SCALE_DEFINITIONS) {
      const chords = getDiatonicChords({ root: 'C', scale: def.id }, true);
      expect(chords).toHaveLength(7);
      expect(chords.every((c) => !c.isBorrowed)).toBe(true);
    }
  });

  it('produces correct C major diatonic chords (triads and sevenths)', () => {
    const triads = getDiatonicChords({ root: 'C', scale: 'major' }, false);
    expect(triads.map((c) => `${c.root}${c.quality}`)).toEqual([
      'C',
      'Dm',
      'Em',
      'F',
      'G',
      'Am',
      'Bdim',
    ]);

    const sevenths = getDiatonicChords({ root: 'C', scale: 'major' }, true);
    expect(sevenths.map((c) => `${c.root}${c.quality}`)).toEqual([
      'Cmaj7',
      'Dm7',
      'Em7',
      'Fmaj7',
      'G7',
      'Am7',
      'Bm7b5',
    ]);
  });

  it('generates expected borrowed chords in C Major (Fm7, Abmaj7, Bb7, E7, Db7)', () => {
    const groups = getBorrowedChordGroups({ root: 'C', scale: 'major' }, true);
    const all = groups.flatMap((g) => g.chords);
    const names = all.map((c) => `${c.root}${c.quality}`);

    expect(names).toContain('Fm7'); // parallel minor iv7
    expect(names).toContain('Abmaj7'); // bVI
    expect(names).toContain('Bb7'); // bVII
    expect(names).toContain('E7'); // V7/vi
    expect(names).toContain('Db7'); // tritone sub
    expect(all.every((c) => c.isBorrowed)).toBe(true);
  });

  it('snaps out-of-scale notes in the requested drag direction (fixes downward drag stuck bug)', () => {
    const pcs = getScalePitchClasses({ root: 'C', scale: 'major' });
    expect(pcs).toEqual([0, 2, 4, 5, 7, 9, 11]);
    // Dragging down from E5 (76) to D#5 (75) must snap DOWN to D5 (74), not back to E5 (76)
    expect(snapMidiToScale(75, { root: 'C', scale: 'major' }, -1)).toBe(74);
    // Dragging up from D5 (74) to D#5 (75) must snap UP to E5 (76)
    expect(snapMidiToScale(75, { root: 'C', scale: 'major' }, 1)).toBe(76);
  });

  it('suggests functional next chords (including borrowed chords) from T / SD / D / V7/x', () => {
    const cMaj = { root: 'C' as const, scale: 'major' as const };
    const fMaj7: ChordEvent = {
      id: 'f1',
      startTick: 0,
      durationTick: PPQ * 4,
      root: 'F',
      quality: 'maj7',
      bass: null,
      tensions: [],
      isBorrowed: false,
      borrowCategory: null,
      borrowLabel: null,
    };
    expect(classifyChordFunction(fMaj7, cMaj)).toBe('SD');
    const afterSd = getNextChordSuggestions(fMaj7, cMaj, true);
    const sdNames = afterSd.suggestions.map((s) => `${s.candidate.root}${s.candidate.quality}`);
    expect(sdNames).toContain('G7'); // SD -> D
    expect(sdNames).toContain('Fm7'); // SD -> borrowed SDM
    expect(sdNames).toContain('E7'); // SD -> borrowed V7/vi

    const e7SecDom: ChordEvent = {
      id: 'e1',
      startTick: 0,
      durationTick: PPQ * 4,
      root: 'E',
      quality: '7',
      bass: null,
      tensions: [],
      isBorrowed: true,
      borrowCategory: 'secondary_dominant',
      borrowLabel: 'セカンダリー',
    };
    const afterSecDom = getNextChordSuggestions(e7SecDom, cMaj, true);
    expect(`${afterSecDom.suggestions[0].candidate.root}${afterSecDom.suggestions[0].candidate.quality}`).toBe('Am7');
  });

  it('computes accurate key signature info for VexFlow and MIDI', () => {
    expect(getKeySignatureInfo({ root: 'G', scale: 'major' })).toEqual({
      vexFlowKey: 'G',
      midiSf: 1,
      midiMi: 0,
    });
    expect(getKeySignatureInfo({ root: 'C', scale: 'minor' })).toEqual({
      vexFlowKey: 'Cm',
      midiSf: -3,
      midiMi: 1,
    });
  });

  it('builds voice-led chord voicings and expands accompaniment patterns', () => {
    const c1 = buildChordVoicing({ root: 'C', quality: 'maj7' }, 'auto_voice_leading', 64, true);
    const c2 = buildChordVoicing(
      { root: 'F', quality: 'm7' },
      'auto_voice_leading',
      c1.centerMidi,
      true
    );
    expect(Math.abs(c1.centerMidi - c2.centerMidi)).toBeLessThanOrEqual(6);

    const events: ChordEvent[] = [
      {
        id: '1',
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
    ];
    const arpNotes = expandChordsToNotes(events, 'arp_up', 'closed', true, PPQ);
    // 1 bass + 8 eighth notes
    expect(arpNotes.length).toBe(9);

    // 1/8-bar syncopated chord (240 ticks in 4/4) expands cleanly without zero/negative durations
    const syncopated: ChordEvent[] = [
      {
        id: 'sync1',
        startTick: PPQ * 3.5,
        durationTick: PPQ * 0.5, // 1/8 bar
        root: 'G',
        quality: '7',
        bass: null,
        tensions: [],
        isBorrowed: false,
        borrowCategory: null,
        borrowLabel: null,
      },
    ];
    const syncNotes = expandChordsToNotes(syncopated, 'block', 'auto_voice_leading', true, PPQ);
    expect(syncNotes.length).toBeGreaterThanOrEqual(4);
    expect(syncNotes.every((n) => n.durationTick >= 60 && n.startTick === PPQ * 3.5)).toBe(true);
  });

  it('resolves enharmonic spellings using borrowed chords and handles polyphony notation', () => {
    const fm7: ChordEvent = {
      id: 'ch1',
      startTick: 0,
      durationTick: PPQ * 4,
      root: 'F',
      quality: 'm7',
      bass: null,
      tensions: [],
      isBorrowed: true,
      borrowCategory: 'modal_interchange',
      borrowLabel: '同主短調',
    };

    // MIDI 68 = G#4/Ab4; over Fm7 in C major it should be spelled Ab4
    const sp = midiToSpelling(68, { root: 'C', scale: 'major' }, fm7);
    expect(sp.vexKey).toBe('ab/4');

    // Polyphonic notes: simultaneous chord + overlapping voice
    const notes: MelodyNote[] = [
      { id: 'n1', midi: 72, startTick: 0, durationTick: PPQ * 2, velocity: 100 },
      { id: 'n2', midi: 76, startTick: 0, durationTick: PPQ * 2, velocity: 90 },
      { id: 'n3', midi: 68, startTick: PPQ, durationTick: PPQ * 2, velocity: 85 },
    ];
    const measures = buildMeasureNotations(
      notes,
      1,
      { numerator: 4, denominator: 4 },
      { root: 'C', scale: 'major' },
      [fm7],
      PPQ
    );

    expect(measures).toHaveLength(1);
    expect(measures[0].voices.length).toBe(2);
    // First token in voice 1 is a 2-note chord (C5 + E5)
    expect(measures[0].voices[0][0].midis).toEqual([72, 76]);
    // Every voice fills exactly 1 full bar (4 * 480 = 1920 ticks)
    for (const voice of measures[0].voices) {
      const total = voice.reduce((s, tok) => s + tok.durationTicks, 0);
      expect(total).toBe(PPQ * 4);
    }
  });

  it('copies and pastes bar ranges independently with both / chords-only / melody-only filtering', () => {
    const bar = PPQ * 4;
    const sec: Section = {
      id: 'sec1',
      name: 'Aメロ',
      type: 'verse',
      color: '#38bdf8',
      bars: 2,
      keyOverride: null,
      chords: [
        {
          id: 'ch_orig_1',
          startTick: 0,
          durationTick: bar,
          root: 'C',
          quality: 'maj7',
          bass: null,
          tensions: [],
          isBorrowed: false,
          borrowCategory: null,
          borrowLabel: null,
        },
        {
          id: 'ch_orig_2',
          startTick: bar,
          durationTick: bar,
          root: 'G',
          quality: '7',
          bass: null,
          tensions: [],
          isBorrowed: false,
          borrowCategory: null,
          borrowLabel: null,
        },
      ],
      melodyNotes: [
        { id: 'mn_orig_1', midi: 72, startTick: 0, durationTick: PPQ, velocity: 96 },
        { id: 'mn_orig_2', midi: 74, startTick: bar, durationTick: PPQ, velocity: 96 },
      ],
    };
    const ts = { numerator: 4 as const, denominator: 4 as const };
    let seq = 0;
    const idGen = (prefix: string) => `${prefix}_new_${++seq}`;

    // 1. Copy both bars 1..2 and paste at bar 3 -> auto-expands to 4 bars with independent IDs
    const clipBoth = extractBarsSlice(sec, 1, 2, 'both', ts, PPQ);
    expect(clipBoth.barsCount).toBe(2);
    expect(clipBoth.chords).toHaveLength(2);
    expect(clipBoth.melodyNotes).toHaveLength(2);

    const repeated = applyBarsPaste(sec, clipBoth, 3, 'both', ts, idGen, PPQ);
    expect(repeated.bars).toBe(4);
    expect(repeated.chords).toHaveLength(4);
    expect(repeated.melodyNotes).toHaveLength(4);
    // Pasted IDs are independent of originals
    expect(repeated.chords[2].id).not.toBe('ch_orig_1');
    expect(repeated.melodyNotes[2].id).not.toBe('mn_orig_1');

    // 2. Paste chords-only into bar 2 -> keeps bar 2 melody intact
    const clipChordOnly = extractBarsSlice(sec, 1, 1, 'chords', ts, PPQ);
    const chordsOnlyResult = applyBarsPaste(sec, clipChordOnly, 2, 'chords', ts, idGen, PPQ);
    expect(chordsOnlyResult.chords[1].root).toBe('C');
    expect(chordsOnlyResult.melodyNotes).toHaveLength(2);
    expect(chordsOnlyResult.melodyNotes[1].midi).toBe(74); // untouched!

    // 3. Paste melody-only into bar 2 -> keeps bar 2 chord intact
    const clipMelodyOnly = extractBarsSlice(sec, 1, 1, 'melody', ts, PPQ);
    const melodyOnlyResult = applyBarsPaste(sec, clipMelodyOnly, 2, 'melody', ts, idGen, PPQ);
    expect(melodyOnlyResult.chords[1].root).toBe('G'); // untouched!
    expect(melodyOnlyResult.melodyNotes[1].midi).toBe(72); // replaced with bar 1's C5

    // 4. Regression test: works inside Immer produce() without DataCloneError on Proxy drafts
    const immerResult = produce({ sections: [sec] }, (draft) => {
      draft.sections[0] = applyBarsPaste(
        current(draft.sections[0]),
        clipBoth,
        3,
        'both',
        ts,
        idGen,
        PPQ
      );
    });
    expect(immerResult.sections[0].bars).toBe(4);
    expect(immerResult.sections[0].chords).toHaveLength(4);
    expect(immerResult.sections[0].melodyNotes).toHaveLength(4);
  });

  it('selects following/preceding/inverted notes and group-clamps batch shifts without collapsing rhythm', () => {
    const notes: MelodyNote[] = [
      { id: 'n1', midi: 60, startTick: 0, durationTick: 480, velocity: 96 },
      { id: 'n2', midi: 64, startTick: 480, durationTick: 480, velocity: 96 },
      { id: 'n3', midi: 67, startTick: 960, durationTick: 480, velocity: 96 },
      { id: 'n4', midi: 72, startTick: 1440, durationTick: 480, velocity: 96 },
    ];

    // Select following from n2 -> n2, n3, n4
    const following = selectFollowingNoteIds(notes, ['n2']);
    expect(following).toEqual(['n2', 'n3', 'n4']);

    // Select preceding from n3 -> n1, n2, n3
    const preceding = selectPrecedingNoteIds(notes, ['n3']);
    expect(preceding).toEqual(['n1', 'n2', 'n3']);

    // Invert selection of following -> n1 only
    const inverted = invertSelectedNoteIds(notes, following);
    expect(inverted).toEqual(['n1']);

    // Group-clamp time shift: n4 ends at 1920 (= maxTick 2160 - 240), so requesting +480 clamps to +240 for whole group
    expect(clampGroupTickDelta(notes, following, 480, 2160)).toBe(240);
    // Requesting -960 when earliest selected (n2) is at 480 clamps to -480 so relative spacing is preserved
    expect(clampGroupTickDelta(notes, following, -960, 2160)).toBe(-480);

    // Group-clamp pitch shift: n4 is 72, maxMidi 75 -> requesting +12 clamps to +3
    expect(clampGroupPitchDelta(notes, following, 12, 48, 75)).toBe(3);
  });
});

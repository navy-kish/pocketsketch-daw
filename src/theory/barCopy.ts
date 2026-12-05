import {
  PPQ,
  getTicksPerBar,
  type ChordEvent,
  type MelodyNote,
  type Section,
  type TimeSignatureSpec,
} from '../types/music';

export type CopyTarget = 'both' | 'chords' | 'melody';

export interface BarClipboard {
  barsCount: number;
  sourceLabel: string;
  target: CopyTarget;
  chords: Omit<ChordEvent, 'id'>[];
  melodyNotes: Omit<MelodyNote, 'id'>[];
}

function cloneChordData<T extends Omit<ChordEvent, 'id'>>(c: T): T {
  return {
    ...c,
    tensions: Array.isArray(c.tensions) ? [...c.tensions] : [],
  };
}

/**
 * Extracts chords and/or melody notes from [startBar..endBar] (1-based inclusive)
 * as relative-tick deep copies ready to be pasted anywhere independently.
 */
export function extractBarsSlice(
  section: Section,
  startBar: number,
  endBar: number,
  target: CopyTarget,
  timeSignature: TimeSignatureSpec,
  ppq = PPQ
): BarClipboard {
  const safeStart = Math.max(1, Math.min(section.bars, Math.min(startBar, endBar)));
  const safeEnd = Math.max(safeStart, Math.min(section.bars, Math.max(startBar, endBar)));
  const barsCount = safeEnd - safeStart + 1;
  const ticksPerBar = getTicksPerBar(timeSignature, ppq);
  const rangeStart = (safeStart - 1) * ticksPerBar;
  const rangeEnd = safeEnd * ticksPerBar;

  const includeChords = target === 'both' || target === 'chords';
  const includeMelody = target === 'both' || target === 'melody';

  const chords: Omit<ChordEvent, 'id'>[] = [];
  if (includeChords) {
    for (const ch of section.chords) {
      const chEnd = ch.startTick + ch.durationTick;
      if (chEnd <= rangeStart || ch.startTick >= rangeEnd) continue;
      const clippedStart = Math.max(ch.startTick, rangeStart);
      const clippedEnd = Math.min(chEnd, rangeEnd);
      const dur = clippedEnd - clippedStart;
      if (dur <= 0) continue;
      const { id: _ignore, ...rest } = ch;
      chords.push({
        ...cloneChordData(rest),
        startTick: clippedStart - rangeStart,
        durationTick: dur,
      });
    }
    chords.sort((a, b) => a.startTick - b.startTick);
  }

  const melodyNotes: Omit<MelodyNote, 'id'>[] = [];
  if (includeMelody) {
    for (const n of section.melodyNotes) {
      const nEnd = n.startTick + n.durationTick;
      if (nEnd <= rangeStart || n.startTick >= rangeEnd) continue;
      const clippedStart = Math.max(n.startTick, rangeStart);
      const clippedEnd = Math.min(nEnd, rangeEnd);
      const dur = clippedEnd - clippedStart;
      if (dur <= 0) continue;
      const { id: _ignore, ...rest } = n;
      melodyNotes.push({
        ...rest,
        startTick: clippedStart - rangeStart,
        durationTick: dur,
      });
    }
    melodyNotes.sort((a, b) => a.startTick - b.startTick);
  }

  const barRangeText = safeStart === safeEnd ? `${safeStart}小節` : `${safeStart}〜${safeEnd}小節`;
  return {
    barsCount,
    sourceLabel: `${section.name} ${barRangeText}`,
    target,
    chords,
    melodyNotes,
  };
}

/**
 * Pastes a BarClipboard into a target section starting at destStartBar (1-based).
 * Automatically expands section.bars if needed (up to 64 bars).
 * Always creates brand-new independent IDs so pasted bars can be freely edited!
 */
export function applyBarsPaste(
  section: Section,
  clipboard: BarClipboard,
  destStartBar: number,
  pasteTarget: CopyTarget,
  timeSignature: TimeSignatureSpec,
  makeId: (prefix: string) => string,
  ppq = PPQ
): Section {
  const ticksPerBar = getTicksPerBar(timeSignature, ppq);
  const safeDestBar = Math.max(1, Math.min(64, Math.floor(destStartBar)));
  const requiredBars = Math.min(64, Math.max(section.bars, safeDestBar + clipboard.barsCount - 1));
  const maxTick = requiredBars * ticksPerBar;

  const destStartTick = (safeDestBar - 1) * ticksPerBar;
  const destEndTick = Math.min(maxTick, destStartTick + clipboard.barsCount * ticksPerBar);

  const pasteChords =
    (pasteTarget === 'both' || pasteTarget === 'chords') &&
    (clipboard.target === 'both' || clipboard.target === 'chords');
  const pasteMelody =
    (pasteTarget === 'both' || pasteTarget === 'melody') &&
    (clipboard.target === 'both' || clipboard.target === 'melody');

  let nextChords = section.chords.map((c) => cloneChordData(c));
  if (pasteChords) {
    // Clear/trim existing chords inside destination range only
    const kept: ChordEvent[] = [];
    for (const ex of nextChords) {
      const exEnd = ex.startTick + ex.durationTick;
      if (exEnd <= destStartTick || ex.startTick >= destEndTick) {
        kept.push(ex);
      } else {
        if (ex.startTick < destStartTick) {
          kept.push({ ...ex, durationTick: destStartTick - ex.startTick });
        }
        if (exEnd > destEndTick) {
          kept.push({
            ...cloneChordData(ex),
            id: makeId('ch'),
            startTick: destEndTick,
            durationTick: exEnd - destEndTick,
          });
        }
      }
    }
    for (const c of clipboard.chords) {
      const st = destStartTick + c.startTick;
      if (st >= maxTick) continue;
      const dur = Math.min(c.durationTick, maxTick - st);
      if (dur <= 0) continue;
      kept.push({
        ...cloneChordData(c),
        id: makeId('ch'),
        startTick: st,
        durationTick: dur,
      });
    }
    kept.sort((a, b) => a.startTick - b.startTick);
    nextChords = kept;
  }

  let nextMelody = section.melodyNotes.map((n) => ({ ...n }));
  if (pasteMelody) {
    // Remove existing melody notes starting inside destination range (keep untouched bars intact)
    const keptNotes: MelodyNote[] = [];
    for (const n of nextMelody) {
      const nEnd = n.startTick + n.durationTick;
      if (nEnd <= destStartTick || n.startTick >= destEndTick) {
        keptNotes.push(n);
      } else if (n.startTick < destStartTick) {
        keptNotes.push({ ...n, durationTick: destStartTick - n.startTick });
      }
    }
    for (const n of clipboard.melodyNotes) {
      const st = destStartTick + n.startTick;
      if (st >= maxTick) continue;
      const dur = Math.min(n.durationTick, maxTick - st);
      if (dur <= 0) continue;
      keptNotes.push({
        ...n,
        id: makeId('mn'),
        startTick: st,
        durationTick: dur,
      });
    }
    nextMelody = keptNotes;
  }

  return {
    ...section,
    bars: requiredBars,
    chords: nextChords,
    melodyNotes: nextMelody,
  };
}

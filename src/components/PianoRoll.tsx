import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  PPQ,
  getTicksPerBar,
  type KeySignatureSpec,
  type MelodyNote,
  type Section,
  type TimeSignatureSpec,
} from '../types/music';
import { getScalePitchClasses, snapMidiToScale } from '../theory/scales';
import { getChordPitchClasses } from '../theory/voicing';
import { audioEngine } from '../audio/audioEngine';
import { useProjectStore } from '../store/useProjectStore';

const MIN_MIDI = 48; // C3
const MAX_MIDI = 91; // G6
const TOTAL_KEYS = MAX_MIDI - MIN_MIDI + 1;
const ROW_HEIGHT = 24;
const BLACK_KEY_PCS = new Set([1, 3, 6, 8, 10]);
const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

interface PianoRollProps {
  section: Section;
  timeSignature: TimeSignatureSpec;
  effectiveKey: KeySignatureSpec;
  pxPerQuarter: number;
  leftGutterWidth: number;
  scrollLeft: number;
  onScrollLeftChange: (scrollLeft: number) => void;
  playheadTick: number;
}

type DragState =
  | {
      kind: 'move';
      anchorNoteId: string;
      startX: number;
      startY: number;
      initialPositions: Map<string, { startTick: number; midi: number }>;
      lastPreviewMidi: number;
      moved: boolean;
    }
  | {
      kind: 'resize';
      noteId: string;
      startX: number;
      initialDuration: number;
    }
  | {
      kind: 'marquee';
      startX: number;
      startY: number;
      currentX: number;
      currentY: number;
    };

export const PianoRoll: React.FC<PianoRollProps> = ({
  section,
  timeSignature,
  effectiveKey,
  pxPerQuarter,
  leftGutterWidth,
  scrollLeft,
  onScrollLeftChange,
  playheadTick,
}) => {
  const {
    tool,
    gridTicks,
    scaleSnap,
    selectedNoteIds,
    lastNoteDuration,
    addNote,
    updateNotes,
    deleteNotes,
    setSelectedNoteIds,
    setLastNoteDuration,
  } = useProjectStore();

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const lastTapRef = useRef<{ noteId: string; time: number } | null>(null);
  const [marqueeRect, setMarqueeRect] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);

  const ticksPerBar = getTicksPerBar(timeSignature, PPQ);
  const totalTicks = section.bars * ticksPerBar;
  const gridWidth = Math.max(320, (totalTicks / PPQ) * pxPerQuarter);
  const gridHeight = TOTAL_KEYS * ROW_HEIGHT;

  const scalePcs = useMemo(() => new Set(getScalePitchClasses(effectiveKey)), [effectiveKey]);
  const selectedSet = useMemo(() => new Set(selectedNoteIds), [selectedNoteIds]);

  // Initial vertical scroll to C4..C6 sweet spot
  useEffect(() => {
    const sc = scrollContainerRef.current;
    if (!sc) return;
    const c5Row = MAX_MIDI - 74; // D5 near top
    sc.scrollTop = Math.max(0, c5Row * ROW_HEIGHT - 40);
  }, [section.id]);

  // Keep external scrollLeft synced if updated elsewhere
  useEffect(() => {
    const sc = scrollContainerRef.current;
    if (!sc) return;
    if (Math.abs(sc.scrollLeft - scrollLeft) > 2) {
      sc.scrollLeft = scrollLeft;
    }
  }, [scrollLeft]);

  const tickToX = (tick: number) => (tick / PPQ) * pxPerQuarter;
  const xToTick = (x: number) => (x / pxPerQuarter) * PPQ;
  const midiToY = (midi: number) => (MAX_MIDI - midi) * ROW_HEIGHT;
  const yToMidi = (y: number) => {
    const raw = MAX_MIDI - Math.floor(y / ROW_HEIGHT);
    return Math.max(MIN_MIDI, Math.min(MAX_MIDI, raw));
  };

  const snapTick = (t: number) => {
    const step = gridTicks <= 30 ? 30 : gridTicks;
    return Math.max(0, Math.round(t / step) * step);
  };

  const snapFloorTick = (t: number) => {
    const step = gridTicks <= 30 ? 30 : gridTicks;
    return Math.max(0, Math.floor(t / step) * step);
  };

  // Draw Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.ceil(gridWidth * dpr);
    canvas.height = Math.ceil(gridHeight * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, gridWidth, gridHeight);

    // 1. Pitch rows background (scale highlighting)
    for (let midi = MIN_MIDI; midi <= MAX_MIDI; midi++) {
      const y = midiToY(midi);
      const pc = midi % 12;
      const inScale = scalePcs.has(pc);
      const isBlack = BLACK_KEY_PCS.has(pc);
      const isC = pc === 0;

      if (inScale) {
        ctx.fillStyle = isBlack ? '#152036' : '#19263d';
      } else {
        ctx.fillStyle = isBlack ? '#0b101d' : '#0e1525';
      }
      ctx.fillRect(0, y, gridWidth, ROW_HEIGHT);

      // Horizontal row divider
      ctx.strokeStyle = isC ? '#334155' : '#1e293b';
      ctx.lineWidth = isC ? 1.2 : 0.6;
      ctx.beginPath();
      ctx.moveTo(0, y + ROW_HEIGHT);
      ctx.lineTo(gridWidth, y + ROW_HEIGHT);
      ctx.stroke();
    }

    // 2. Active Chord Tone Highlights (adapts automatically to borrowed chords!)
    for (const ch of section.chords) {
      const chordPcs = new Set(getChordPitchClasses(ch));
      const x = tickToX(ch.startTick);
      const w = tickToX(ch.durationTick);
      ctx.fillStyle = ch.isBorrowed
        ? 'rgba(217, 70, 239, 0.14)' // borrowed chord tone tint
        : 'rgba(56, 189, 248, 0.12)'; // diatonic chord tone tint

      for (let midi = MIN_MIDI; midi <= MAX_MIDI; midi++) {
        if (chordPcs.has(midi % 12)) {
          ctx.fillRect(x, midiToY(midi) + 1, w, ROW_HEIGHT - 2);
        }
      }
    }

    // 3. Vertical grid lines (sub-grid, beats, bars)
    const subStep = gridTicks >= 80 ? gridTicks : 120;
    for (let t = 0; t <= totalTicks; t += subStep) {
      const x = Math.round(tickToX(t)) + 0.5;
      const isBar = t % ticksPerBar === 0;
      const isBeat = t % PPQ === 0;
      ctx.strokeStyle = isBar
        ? '#475569'
        : isBeat
          ? '#283548'
          : 'rgba(51, 65, 85, 0.35)';
      ctx.lineWidth = isBar ? 1.5 : isBeat ? 1 : 0.6;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, gridHeight);
      ctx.stroke();
    }

    // 4. Melody notes (polyphony supported)
    for (const note of section.melodyNotes) {
      if (note.midi < MIN_MIDI || note.midi > MAX_MIDI) continue;
      const x = tickToX(note.startTick) + 1;
      const y = midiToY(note.midi) + 2;
      const w = Math.max(10, tickToX(note.durationTick) - 2);
      const h = ROW_HEIGHT - 4;
      const isSelected = selectedSet.has(note.id);
      const inScale = scalePcs.has(note.midi % 12);

      // Velocity-mapped color
      const velRatio = Math.max(0.35, Math.min(1, note.velocity / 127));
      if (isSelected) {
        ctx.fillStyle = '#34d399';
      } else if (!inScale) {
        ctx.fillStyle = `rgba(217, 70, 239, ${0.55 + velRatio * 0.4})`; // non-scale note (borrowed / passing)
      } else {
        ctx.fillStyle = `rgba(56, 189, 248, ${0.55 + velRatio * 0.42})`;
      }

      // Rounded rect
      const r = 4;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.fill();

      // Border
      ctx.strokeStyle = isSelected ? '#ecfdf5' : 'rgba(255,255,255,0.35)';
      ctx.lineWidth = isSelected ? 1.8 : 1;
      ctx.stroke();

      // Right resize grip indicator
      if (w >= 18) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
        ctx.fillRect(x + w - 5, y + 3, 3, h - 6);
      }

      // Note pitch label inside wide notes
      if (w >= 30) {
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 10px -apple-system, sans-serif';
        const label = `${NOTE_NAMES[note.midi % 12]}${Math.floor(note.midi / 12) - 1}`;
        ctx.fillText(label, x + 4, y + h - 5);
      }
    }

    // 5. Playhead
    const px = tickToX(playheadTick);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, gridHeight);
    ctx.stroke();
  }, [
    gridWidth,
    gridHeight,
    scalePcs,
    section.chords,
    section.melodyNotes,
    selectedSet,
    gridTicks,
    totalTicks,
    ticksPerBar,
    pxPerQuarter,
    playheadTick,
  ]);

  const hitTestNote = (
    x: number,
    y: number
  ): { note: MelodyNote; isResizeHandle: boolean } | null => {
    // Search reverse so top-most drawn note wins
    for (let i = section.melodyNotes.length - 1; i >= 0; i--) {
      const n = section.melodyNotes[i];
      const nx = tickToX(n.startTick);
      const ny = midiToY(n.midi);
      const nw = Math.max(14, tickToX(n.durationTick));
      // Generous touch hit-box (+/- 3px vertically)
      if (x >= nx - 2 && x <= nx + nw + 4 && y >= ny - 3 && y <= ny + ROW_HEIGHT + 3) {
        const handleZone = Math.min(18, Math.max(10, nw * 0.35));
        const isResizeHandle = x >= nx + nw - handleZone;
        return { note: n, isResizeHandle };
      }
    }
    return null;
  };

  const getLocalCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, y } = getLocalCoords(e);
    const hit = hitTestNote(x, y);

    if (tool === 'eraser') {
      if (hit) deleteNotes([hit.note.id]);
      return;
    }

    if (tool === 'select') {
      if (hit) {
        const idsToMove = selectedSet.has(hit.note.id) ? selectedNoteIds : [hit.note.id];
        setSelectedNoteIds(idsToMove);
        if (hit.isResizeHandle && idsToMove.length === 1) {
          dragRef.current = {
            kind: 'resize',
            noteId: hit.note.id,
            startX: x,
            initialDuration: hit.note.durationTick,
          };
        } else {
          const initialPositions = new Map<string, { startTick: number; midi: number }>();
          section.melodyNotes.forEach((n) => {
            if (idsToMove.includes(n.id)) {
              initialPositions.set(n.id, { startTick: n.startTick, midi: n.midi });
            }
          });
          dragRef.current = {
            kind: 'move',
            anchorNoteId: hit.note.id,
            startX: x,
            startY: y,
            initialPositions,
            lastPreviewMidi: hit.note.midi,
            moved: false,
          };
          audioEngine.previewNote(hit.note.midi, hit.note.velocity, 0.22);
        }
      } else {
        setSelectedNoteIds([]);
        dragRef.current = {
          kind: 'marquee',
          startX: x,
          startY: y,
          currentX: x,
          currentY: y,
        };
        setMarqueeRect({ x, y, w: 0, h: 0 });
      }
      return;
    }

    // Pencil mode (Logic-like: tap empty = create, drag note = move, drag right edge = resize, double-tap = delete)
    if (hit) {
      const now = performance.now();
      if (
        lastTapRef.current &&
        lastTapRef.current.noteId === hit.note.id &&
        now - lastTapRef.current.time < 320
      ) {
        lastTapRef.current = null;
        deleteNotes([hit.note.id]);
        return;
      }
      lastTapRef.current = { noteId: hit.note.id, time: now };

      const idsToUse = selectedSet.has(hit.note.id) ? selectedNoteIds : [hit.note.id];
      setSelectedNoteIds(idsToUse);

      if (hit.isResizeHandle) {
        dragRef.current = {
          kind: 'resize',
          noteId: hit.note.id,
          startX: x,
          initialDuration: hit.note.durationTick,
        };
      } else {
        const initialPositions = new Map<string, { startTick: number; midi: number }>();
        section.melodyNotes.forEach((n) => {
          if (idsToUse.includes(n.id)) {
            initialPositions.set(n.id, { startTick: n.startTick, midi: n.midi });
          }
        });
        dragRef.current = {
          kind: 'move',
          anchorNoteId: hit.note.id,
          startX: x,
          startY: y,
          initialPositions,
          lastPreviewMidi: hit.note.midi,
          moved: false,
        };
        audioEngine.previewNote(hit.note.midi, hit.note.velocity, 0.22);
      }
      return;
    }

    // Empty grid tap -> create new note immediately (polyphony allowed!)
    let midi = yToMidi(y);
    if (scaleSnap) {
      midi = snapMidiToScale(midi, effectiveKey);
    }
    const startTick = Math.min(totalTicks - Math.max(120, gridTicks), snapFloorTick(xToTick(x)));
    const dur = Math.min(totalTicks - startTick, Math.max(gridTicks, lastNoteDuration));
    const created = addNote({
      midi,
      startTick,
      durationTick: dur,
      velocity: 96,
    });
    if (created) {
      audioEngine.previewNote(midi, 96, 0.28);
      const initialPositions = new Map([[created.id, { startTick: created.startTick, midi: created.midi }]]);
      dragRef.current = {
        kind: 'move',
        anchorNoteId: created.id,
        startX: x,
        startY: y,
        initialPositions,
        lastPreviewMidi: midi,
        moved: false,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const { x, y } = getLocalCoords(e);

    if (drag.kind === 'marquee') {
      drag.currentX = x;
      drag.currentY = y;
      const rx = Math.min(drag.startX, x);
      const ry = Math.min(drag.startY, y);
      const rw = Math.abs(x - drag.startX);
      const rh = Math.abs(y - drag.startY);
      setMarqueeRect({ x: rx, y: ry, w: rw, h: rh });

      const hits = section.melodyNotes
        .filter((n) => {
          const nx = tickToX(n.startTick);
          const ny = midiToY(n.midi);
          const nw = tickToX(n.durationTick);
          return nx < rx + rw && nx + nw > rx && ny < ry + rh && ny + ROW_HEIGHT > ry;
        })
        .map((n) => n.id);
      setSelectedNoteIds(hits);
      return;
    }

    if (drag.kind === 'resize') {
      const dx = x - drag.startX;
      const deltaTicks = xToTick(dx);
      const minDur = gridTicks <= 30 ? 60 : gridTicks;
      const snappedDur = Math.max(minDur, snapTick(drag.initialDuration + deltaTicks));
      setLastNoteDuration(snappedDur);
      updateNotes((notes) => {
        const target = notes.find((n) => n.id === drag.noteId);
        if (!target) return;
        target.durationTick = Math.min(totalTicks - target.startTick, snappedDur);
      }, false);
      return;
    }

    if (drag.kind === 'move') {
      const dx = x - drag.startX;
      const dy = y - drag.startY;
      if (!drag.moved && Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
      drag.moved = true;

      const deltaTicks = snapTick(xToTick(dx) + 100000) - snapTick(100000);
      const deltaSemis = -Math.round(dy / ROW_HEIGHT);

      const anchorInit = drag.initialPositions.get(drag.anchorNoteId);
      if (anchorInit) {
        let previewMidi = Math.max(MIN_MIDI, Math.min(MAX_MIDI, anchorInit.midi + deltaSemis));
        if (scaleSnap) previewMidi = snapMidiToScale(previewMidi, effectiveKey);
        if (previewMidi !== drag.lastPreviewMidi) {
          drag.lastPreviewMidi = previewMidi;
          audioEngine.previewNote(previewMidi, 92, 0.16);
        }
      }

      updateNotes((notes) => {
        for (const n of notes) {
          const init = drag.initialPositions.get(n.id);
          if (!init) continue;
          const nextStart = Math.max(0, Math.min(totalTicks - n.durationTick, init.startTick + deltaTicks));
          let nextMidi = Math.max(MIN_MIDI, Math.min(MAX_MIDI, init.midi + deltaSemis));
          if (scaleSnap) nextMidi = snapMidiToScale(nextMidi, effectiveKey);
          n.startTick = nextStart;
          n.midi = nextMidi;
        }
      }, false);
    }
  };

  const handlePointerUp = () => {
    if (dragRef.current?.kind === 'marquee') {
      setMarqueeRect(null);
    }
    dragRef.current = null;
  };

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    onScrollLeftChange(e.currentTarget.scrollLeft);
  };

  return (
    <div
      ref={scrollContainerRef}
      onScroll={handleScroll}
      className="relative flex-1 overflow-auto bg-slate-950"
    >
      <div className="relative flex" style={{ width: leftGutterWidth + gridWidth, height: gridHeight }}>
        {/* Sticky Left Piano Keys Column */}
        <div
          style={{ width: leftGutterWidth, height: gridHeight }}
          className="sticky left-0 z-20 shrink-0 border-r border-slate-700 bg-slate-900"
        >
          {Array.from({ length: TOTAL_KEYS }).map((_, idx) => {
            const midi = MAX_MIDI - idx;
            const pc = midi % 12;
            const isBlack = BLACK_KEY_PCS.has(pc);
            const inScale = scalePcs.has(pc);
            const isC = pc === 0;
            const octave = Math.floor(midi / 12) - 1;

            return (
              <button
                key={midi}
                type="button"
                onClick={() => audioEngine.previewNote(midi, 96, 0.3)}
                style={{ height: ROW_HEIGHT }}
                className={`flex w-full items-center justify-between border-b px-1.5 text-[10px] font-medium transition active:bg-sky-500 active:text-slate-950 ${
                  isC ? 'border-slate-600' : 'border-slate-800/80'
                } ${
                  isBlack
                    ? 'bg-slate-950 text-slate-400'
                    : 'bg-slate-200/95 text-slate-800'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    inScale ? 'bg-sky-500' : 'bg-transparent'
                  }`}
                />
                <span className={isC ? 'font-bold text-sky-700' : ''}>
                  {isC ? `C${octave}` : NOTE_NAMES[pc]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Interactive Canvas Grid */}
        <div className="relative" style={{ width: gridWidth, height: gridHeight }}>
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{ width: gridWidth, height: gridHeight, touchAction: tool === 'select' ? 'none' : 'pan-x pan-y' }}
            className="block cursor-crosshair"
          />

          {/* Marquee Selection Box */}
          {marqueeRect && (
            <div
              style={{
                left: marqueeRect.x,
                top: marqueeRect.y,
                width: marqueeRect.w,
                height: marqueeRect.h,
              }}
              className="pointer-events-none absolute border border-emerald-400 bg-emerald-400/15"
            />
          )}
        </div>
      </div>
    </div>
  );
};

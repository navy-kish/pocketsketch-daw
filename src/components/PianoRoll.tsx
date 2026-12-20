import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PPQ,
  getTicksPerBar,
  type KeySignatureSpec,
  type MelodyNote,
  type Section,
  type TimeSignatureSpec,
} from '../types/music';
import { getScalePitchClasses, noteNameToPitchClass, snapMidiToScale } from '../theory/scales';
import { getChordPitchClasses } from '../theory/voicing';
import { audioEngine } from '../audio/audioEngine';
import { useProjectStore } from '../store/useProjectStore';

const MIN_MIDI = 48; // C3
const MAX_MIDI = 91; // G6
const ROW_HEIGHT = 28;
const BLACK_KEY_PCS = new Set([1, 3, 6, 8, 10]);
const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const TAP_MOVE_THRESHOLD_PX = 10;
const TAP_MAX_DURATION_MS = 420;

interface PianoRollProps {
  section: Section;
  timeSignature: TimeSignatureSpec;
  effectiveKey: KeySignatureSpec;
  pxPerQuarter: number;
  onZoomChange: (nextPxPerQuarter: number) => void;
  leftGutterWidth: number;
  scrollLeft: number;
  onScrollLeftChange: (scrollLeft: number, isUserScroll?: boolean) => void;
  playheadTick: number;
  isPlaying: boolean;
  isMuted?: boolean;
}

type DragState =
  | {
      kind: 'move';
      pointerId: number;
      anchorNoteId: string;
      startX: number;
      startY: number;
      initialPositions: Map<string, { startTick: number; midi: number; rowIdx: number }>;
      lastPreviewMidi: number;
      moved: boolean;
      historyRecorded: boolean;
    }
  | {
      kind: 'resize';
      pointerId: number;
      noteId: string;
      startX: number;
      initialDuration: number;
      historyRecorded: boolean;
    }
  | {
      kind: 'marquee';
      pointerId: number;
      startX: number;
      startY: number;
      currentX: number;
      currentY: number;
    };

interface PendingTap {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  localX: number;
  localY: number;
  time: number;
}

interface FloatingBadge {
  x: number;
  y: number;
  label: string;
  subLabel: string;
  accent: 'chord' | 'scale' | 'borrowed';
}

function formatDurationLabel(ticks: number): string {
  if (ticks >= PPQ * 4) return '全音符';
  if (ticks >= PPQ * 3) return '付点2分';
  if (ticks >= PPQ * 2) return '2分音符';
  if (ticks >= PPQ * 1.5) return '付点4分';
  if (ticks >= PPQ) return '4分音符';
  if (ticks >= PPQ * 0.75) return '付点8分';
  if (ticks >= PPQ * 0.5) return '8分音符';
  if (ticks >= PPQ / 3) return '8分3連';
  return '16分音符';
}

export const PianoRoll: React.FC<PianoRollProps> = ({
  section,
  timeSignature,
  effectiveKey,
  pxPerQuarter,
  onZoomChange,
  leftGutterWidth,
  scrollLeft,
  onScrollLeftChange,
  playheadTick,
  isPlaying,
  isMuted = false,
}) => {
  const {
    tool,
    gridTicks,
    scaleSnap,
    scaleFold,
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
  const touchingNoteRef = useRef<boolean>(false);
  const pendingTapRef = useRef<PendingTap | null>(null);
  const lastTapRef = useRef<{ noteId: string; time: number } | null>(null);
  const manualScrollUntilRef = useRef<number>(0);
  const programmaticScrollRef = useRef<boolean>(false);
  const badgeTimerRef = useRef<number | null>(null);

  const pinchRef = useRef<{
    active: boolean;
    startDistX: number;
    startPxPerQuarter: number;
  }>({ active: false, startDistX: 0, startPxPerQuarter: pxPerQuarter });

  const [marqueeRect, setMarqueeRect] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const [floatingBadge, setFloatingBadge] = useState<FloatingBadge | null>(null);

  const ticksPerBar = getTicksPerBar(timeSignature, PPQ);
  const totalTicks = section.bars * ticksPerBar;
  const gridWidth = Math.max(320, (totalTicks / PPQ) * pxPerQuarter);

  const rootPc = useMemo(() => noteNameToPitchClass(effectiveKey.root), [effectiveKey.root]);
  const scalePcs = useMemo(() => new Set(getScalePitchClasses(effectiveKey)), [effectiveKey]);
  const selectedSet = useMemo(() => new Set(selectedNoteIds), [selectedNoteIds]);

  // Visible pitch rows (top-to-bottom descending).
  // In scaleFold mode: show scale notes + any existing melody note pitches so nothing ever disappears!
  const visibleMidis = useMemo(() => {
    const existingNoteMidis = new Set(section.melodyNotes.map((n) => n.midi));
    const list: number[] = [];
    for (let m = MAX_MIDI; m >= MIN_MIDI; m--) {
      if (!scaleFold || scalePcs.has(m % 12) || existingNoteMidis.has(m)) {
        list.push(m);
      }
    }
    return list;
  }, [scaleFold, scalePcs, section.melodyNotes]);

  const midiToRowIndex = useMemo(() => {
    const map = new Map<number, number>();
    visibleMidis.forEach((m, idx) => map.set(m, idx));
    return map;
  }, [visibleMidis]);

  const gridHeight = visibleMidis.length * ROW_HEIGHT;

  const tickToX = useCallback((tick: number) => (tick / PPQ) * pxPerQuarter, [pxPerQuarter]);
  const xToTick = useCallback((x: number) => (x / pxPerQuarter) * PPQ, [pxPerQuarter]);

  const midiToY = useCallback(
    (midi: number) => {
      const idx = midiToRowIndex.get(midi);
      return idx !== undefined ? idx * ROW_HEIGHT : -ROW_HEIGHT;
    },
    [midiToRowIndex]
  );

  const yToRowIndex = useCallback(
    (y: number) => Math.max(0, Math.min(visibleMidis.length - 1, Math.floor(y / ROW_HEIGHT))),
    [visibleMidis.length]
  );

  const yToMidi = useCallback(
    (y: number) => visibleMidis[yToRowIndex(y)] ?? 60,
    [visibleMidis, yToRowIndex]
  );

  // Smart scale constraint: snaps to scale in the drag direction, while still allowing active borrowed chord tones!
  const constrainPitch = useCallback(
    (midi: number, tick: number, direction: -1 | 0 | 1 = 0) => {
      if (!scaleSnap) return midi;
      const pc = ((midi % 12) + 12) % 12;
      if (scalePcs.has(pc)) return midi;
      const activeChord = section.chords.find(
        (c) => tick >= c.startTick && tick < c.startTick + c.durationTick
      );
      if (activeChord && activeChord.isBorrowed && getChordPitchClasses(activeChord).includes(pc)) {
        return midi;
      }
      return snapMidiToScale(midi, effectiveKey, direction);
    },
    [scaleSnap, scalePcs, section.chords, effectiveKey]
  );

  const snapTick = useCallback(
    (t: number) => {
      const step = gridTicks <= 30 ? 30 : gridTicks;
      return Math.max(0, Math.round(t / step) * step);
    },
    [gridTicks]
  );

  const snapFloorTick = useCallback(
    (t: number) => {
      const step = gridTicks <= 30 ? 30 : gridTicks;
      return Math.max(0, Math.floor(t / step) * step);
    },
    [gridTicks]
  );

  const showPitchBadge = useCallback(
    (midi: number, startTick: number, durationTick: number, autoHideMs?: number) => {
      if (badgeTimerRef.current !== null) {
        window.clearTimeout(badgeTimerRef.current);
        badgeTimerRef.current = null;
      }
      const pc = ((midi % 12) + 12) % 12;
      const octave = Math.floor(midi / 12) - 1;
      const pitchName = `${NOTE_NAMES[pc]}${octave}`;
      const activeChord = section.chords.find(
        (c) => startTick >= c.startTick && startTick < c.startTick + c.durationTick
      );
      const isChordTone = activeChord ? getChordPitchClasses(activeChord).includes(pc) : false;
      const inScale = scalePcs.has(pc);

      let sub = formatDurationLabel(durationTick);
      let accent: FloatingBadge['accent'] = 'scale';
      if (isChordTone) {
        sub += activeChord?.isBorrowed ? ' • 借用コード音' : ' • コード音';
        accent = activeChord?.isBorrowed ? 'borrowed' : 'chord';
      } else if (!inScale) {
        sub += ' • スケール外';
        accent = 'borrowed';
      } else if (pc === rootPc) {
        sub += ' • ルート音';
      }

      setFloatingBadge({
        x: tickToX(startTick),
        y: midiToY(midi),
        label: pitchName,
        subLabel: sub,
        accent,
      });

      if (autoHideMs) {
        badgeTimerRef.current = window.setTimeout(() => {
          setFloatingBadge(null);
          badgeTimerRef.current = null;
        }, autoHideMs);
      }
    },
    [scalePcs, rootPc, section.chords, tickToX, midiToY]
  );

  // Initial vertical scroll to around C5
  useEffect(() => {
    const sc = scrollContainerRef.current;
    if (!sc) return;
    let targetRow = visibleMidis.findIndex((m) => m <= 76);
    if (targetRow < 0) targetRow = 0;
    sc.scrollTop = Math.max(0, targetRow * ROW_HEIGHT - 24);
  }, [section.id, scaleFold]);

  // Keep external scrollLeft synced
  useEffect(() => {
    const sc = scrollContainerRef.current;
    if (!sc) return;
    const clamped = Math.max(0, Math.min(Math.max(0, sc.scrollWidth - sc.clientWidth), scrollLeft));
    if (Math.abs(sc.scrollLeft - clamped) > 1.5) {
      programmaticScrollRef.current = true;
      sc.scrollLeft = clamped;
      window.requestAnimationFrame(() => {
        programmaticScrollRef.current = false;
      });
    }
  }, [scrollLeft]);

  // Playback auto-follow scroll
  useEffect(() => {
    if (!isPlaying) return;
    if (performance.now() < manualScrollUntilRef.current) return;
    const sc = scrollContainerRef.current;
    if (!sc) return;
    const viewW = Math.max(100, sc.clientWidth - leftGutterWidth);
    const px = tickToX(playheadTick);
    if (px < sc.scrollLeft || px > sc.scrollLeft + viewW * 0.85) {
      const target = Math.max(0, px - viewW * 0.18);
      programmaticScrollRef.current = true;
      sc.scrollLeft = target;
      onScrollLeftChange(target, false);
      window.requestAnimationFrame(() => {
        programmaticScrollRef.current = false;
      });
    }
  }, [isPlaying, playheadTick, leftGutterWidth, tickToX, onScrollLeftChange]);

  // Non-passive touch listeners for selective preventDefault
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length >= 2) {
        dragRef.current = null;
        touchingNoteRef.current = false;
        pendingTapRef.current = null;
        setMarqueeRect(null);
        setFloatingBadge(null);

        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
        pinchRef.current = {
          active: true,
          startDistX: Math.max(20, dist),
          startPxPerQuarter: pxPerQuarter,
        };
        manualScrollUntilRef.current = performance.now() + 2500;
        return;
      }

      if (e.touches.length === 1 && (tool === 'pencil' || tool === 'select')) {
        const rect = canvas.getBoundingClientRect();
        const lx = e.touches[0].clientX - rect.left;
        const ly = e.touches[0].clientY - rect.top;
        // Detect note hit immediately on touchstart so downward drag is never hijacked by iOS scroll
        const hitNote = section.melodyNotes.some((n) => {
          const rowIdx = midiToRowIndex.get(n.midi);
          if (rowIdx === undefined) return false;
          const nx = tickToX(n.startTick);
          const ny = rowIdx * ROW_HEIGHT;
          const nw = Math.max(16, tickToX(n.durationTick));
          return lx >= nx - 4 && lx <= nx + nw + 6 && ly >= ny - 4 && ly <= ny + ROW_HEIGHT + 4;
        });
        touchingNoteRef.current = hitNote;
      } else {
        touchingNoteRef.current = false;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length >= 2 && pinchRef.current.active) {
        e.preventDefault();
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
        const ratio = dist / pinchRef.current.startDistX;
        const nextPx = Math.max(
          36,
          Math.min(120, Math.round(pinchRef.current.startPxPerQuarter * ratio))
        );
        onZoomChange(nextPx);
        return;
      }

      if (dragRef.current !== null || touchingNoteRef.current) {
        e.preventDefault();
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchRef.current.active = false;
      }
      if (e.touches.length === 0) {
        touchingNoteRef.current = false;
      }
    };

    canvas.addEventListener('touchstart', onTouchStart, { passive: true });
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    canvas.addEventListener('touchend', onTouchEnd, { passive: true });
    canvas.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      canvas.removeEventListener('touchend', onTouchEnd);
      canvas.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [pxPerQuarter, onZoomChange, tool, section.melodyNotes, midiToRowIndex, tickToX]);

  // Draw Canvas with strong scale emphasis & tonic guide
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

    // 1. Pitch rows background (strong contrast between root / scale / out-of-scale)
    visibleMidis.forEach((midi, rowIdx) => {
      const y = rowIdx * ROW_HEIGHT;
      const pc = midi % 12;
      const inScale = scalePcs.has(pc);
      const isRoot = pc === rootPc;
      const isC = pc === 0;

      if (isRoot) {
        ctx.fillStyle = '#213659'; // Tonic row clearly highlighted
      } else if (inScale) {
        ctx.fillStyle = rowIdx % 2 === 0 ? '#182640' : '#152239';
      } else {
        ctx.fillStyle = '#070b14'; // Out-of-scale strongly dimmed
      }
      ctx.fillRect(0, y, gridWidth, ROW_HEIGHT);

      // Subtle diagonal stripe on out-of-scale rows when input constraint is ON
      if (!inScale && scaleSnap) {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let sx = -ROW_HEIGHT; sx < gridWidth + ROW_HEIGHT; sx += 16) {
          ctx.moveTo(sx, y + ROW_HEIGHT);
          ctx.lineTo(sx + ROW_HEIGHT, y);
        }
        ctx.stroke();
      }

      // Tonic left accent stripe
      if (isRoot) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
        ctx.fillRect(0, y, 4, ROW_HEIGHT);
      }

      // Horizontal row divider
      ctx.strokeStyle = isRoot
        ? 'rgba(56, 189, 248, 0.45)'
        : isC
          ? '#3b4c66'
          : inScale
            ? '#24344e'
            : '#111827';
      ctx.lineWidth = isRoot || isC ? 1.2 : 0.6;
      ctx.beginPath();
      ctx.moveTo(0, y + ROW_HEIGHT);
      ctx.lineTo(gridWidth, y + ROW_HEIGHT);
      ctx.stroke();
    });

    // 2. Active Chord Tone Highlights (adapts automatically to borrowed chords!)
    for (const ch of section.chords) {
      const chordPcs = new Set(getChordPitchClasses(ch));
      const x = tickToX(ch.startTick);
      const w = tickToX(ch.durationTick);
      ctx.fillStyle = ch.isBorrowed
        ? 'rgba(217, 70, 239, 0.20)'
        : 'rgba(56, 189, 248, 0.16)';

      visibleMidis.forEach((midi, rowIdx) => {
        if (chordPcs.has(midi % 12)) {
          ctx.fillRect(x, rowIdx * ROW_HEIGHT + 1, w, ROW_HEIGHT - 2);
        }
      });
    }

    // 3. Vertical grid lines
    const subStep = gridTicks >= 80 ? gridTicks : 120;
    for (let t = 0; t <= totalTicks; t += subStep) {
      const x = Math.round(tickToX(t)) + 0.5;
      const isBar = t % ticksPerBar === 0;
      const isBeat = t % PPQ === 0;
      ctx.strokeStyle = isBar
        ? '#475569'
        : isBeat
          ? '#2a3950'
          : 'rgba(51, 65, 85, 0.35)';
      ctx.lineWidth = isBar ? 1.5 : isBeat ? 1 : 0.6;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, gridHeight);
      ctx.stroke();
    }

    // 4. Melody notes
    for (const note of section.melodyNotes) {
      const rowIdx = midiToRowIndex.get(note.midi);
      if (rowIdx === undefined) continue;
      const x = tickToX(note.startTick) + 1;
      const y = rowIdx * ROW_HEIGHT + 2;
      const w = Math.max(12, tickToX(note.durationTick) - 2);
      const h = ROW_HEIGHT - 4;
      const isSelected = selectedSet.has(note.id);
      const inScale = scalePcs.has(note.midi % 12);

      const velRatio = Math.max(0.35, Math.min(1, note.velocity / 127));
      const muteAlpha = isMuted ? 0.42 : 1;
      if (isSelected) {
        ctx.fillStyle = isMuted ? 'rgba(52, 211, 153, 0.55)' : '#34d399';
      } else if (!inScale) {
        ctx.fillStyle = `rgba(217, 70, 239, ${(0.6 + velRatio * 0.38) * muteAlpha})`;
      } else {
        ctx.fillStyle = `rgba(56, 189, 248, ${(0.6 + velRatio * 0.38) * muteAlpha})`;
      }

      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 5);
      ctx.fill();

      ctx.strokeStyle = isSelected ? '#ecfdf5' : 'rgba(255,255,255,0.4)';
      ctx.lineWidth = isSelected ? 2 : 1;
      ctx.stroke();

      if (w >= 20) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
        ctx.fillRect(x + w - 6, y + 4, 3, h - 8);
      }

      if (w >= 28) {
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 11px -apple-system, sans-serif';
        const label = `${NOTE_NAMES[note.midi % 12]}${Math.floor(note.midi / 12) - 1}`;
        ctx.fillText(label, x + 5, y + h - 6);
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
    visibleMidis,
    midiToRowIndex,
    scalePcs,
    rootPc,
    scaleSnap,
    section.chords,
    section.melodyNotes,
    selectedSet,
    gridTicks,
    totalTicks,
    ticksPerBar,
    tickToX,
    playheadTick,
    isMuted,
  ]);

  const hitTestNote = (
    x: number,
    y: number
  ): { note: MelodyNote; isResizeHandle: boolean } | null => {
    for (let i = section.melodyNotes.length - 1; i >= 0; i--) {
      const n = section.melodyNotes[i];
      const rowIdx = midiToRowIndex.get(n.midi);
      if (rowIdx === undefined) continue;
      const nx = tickToX(n.startTick);
      const ny = rowIdx * ROW_HEIGHT;
      const nw = Math.max(16, tickToX(n.durationTick));
      if (x >= nx - 3 && x <= nx + nw + 5 && y >= ny - 3 && y <= ny + ROW_HEIGHT + 3) {
        const handleZone = Math.min(20, Math.max(11, nw * 0.35));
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
    if (pinchRef.current.active) return;

    if (tool === 'pan') {
      manualScrollUntilRef.current = performance.now() + 2500;
      return;
    }

    const { x, y } = getLocalCoords(e);
    const hit = hitTestNote(x, y);

    if (tool === 'eraser') {
      if (hit) deleteNotes([hit.note.id]);
      return;
    }

    if (tool === 'select') {
      e.currentTarget.setPointerCapture(e.pointerId);
      if (hit) {
        const idsToMove = selectedSet.has(hit.note.id) ? selectedNoteIds : [hit.note.id];
        setSelectedNoteIds(idsToMove);
        if (hit.isResizeHandle && idsToMove.length === 1) {
          dragRef.current = {
            kind: 'resize',
            pointerId: e.pointerId,
            noteId: hit.note.id,
            startX: x,
            initialDuration: hit.note.durationTick,
            historyRecorded: false,
          };
        } else {
          const initialPositions = new Map<
            string,
            { startTick: number; midi: number; rowIdx: number }
          >();
          section.melodyNotes.forEach((n) => {
            if (idsToMove.includes(n.id)) {
              initialPositions.set(n.id, {
                startTick: n.startTick,
                midi: n.midi,
                rowIdx: midiToRowIndex.get(n.midi) ?? 0,
              });
            }
          });
          dragRef.current = {
            kind: 'move',
            pointerId: e.pointerId,
            anchorNoteId: hit.note.id,
            startX: x,
            startY: y,
            initialPositions,
            lastPreviewMidi: hit.note.midi,
            moved: false,
            historyRecorded: false,
          };
          audioEngine.previewNote(hit.note.midi, hit.note.velocity, 0.22);
          showPitchBadge(hit.note.midi, hit.note.startTick, hit.note.durationTick);
        }
      } else {
        setSelectedNoteIds([]);
        dragRef.current = {
          kind: 'marquee',
          pointerId: e.pointerId,
          startX: x,
          startY: y,
          currentX: x,
          currentY: y,
        };
        setMarqueeRect({ x, y, w: 0, h: 0 });
      }
      return;
    }

    // Pencil mode
    if (hit) {
      const now = performance.now();
      if (
        lastTapRef.current &&
        lastTapRef.current.noteId === hit.note.id &&
        now - lastTapRef.current.time < 320
      ) {
        lastTapRef.current = null;
        deleteNotes([hit.note.id]);
        setFloatingBadge(null);
        return;
      }
      lastTapRef.current = { noteId: hit.note.id, time: now };

      e.currentTarget.setPointerCapture(e.pointerId);
      const idsToUse = selectedSet.has(hit.note.id) ? selectedNoteIds : [hit.note.id];
      setSelectedNoteIds(idsToUse);

      if (hit.isResizeHandle) {
        dragRef.current = {
          kind: 'resize',
          pointerId: e.pointerId,
          noteId: hit.note.id,
          startX: x,
          initialDuration: hit.note.durationTick,
          historyRecorded: false,
        };
        showPitchBadge(hit.note.midi, hit.note.startTick, hit.note.durationTick);
      } else {
        const initialPositions = new Map<
          string,
          { startTick: number; midi: number; rowIdx: number }
        >();
        section.melodyNotes.forEach((n) => {
          if (idsToUse.includes(n.id)) {
            initialPositions.set(n.id, {
              startTick: n.startTick,
              midi: n.midi,
              rowIdx: midiToRowIndex.get(n.midi) ?? 0,
            });
          }
        });
        dragRef.current = {
          kind: 'move',
          pointerId: e.pointerId,
          anchorNoteId: hit.note.id,
          startX: x,
          startY: y,
          initialPositions,
          lastPreviewMidi: hit.note.midi,
          moved: false,
          historyRecorded: false,
        };
        audioEngine.previewNote(hit.note.midi, hit.note.velocity, 0.22);
        showPitchBadge(hit.note.midi, hit.note.startTick, hit.note.durationTick);
      }
      return;
    }

    // Empty grid: allow native scroll, place note on stationary tap
    pendingTapRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      localX: x,
      localY: y,
      time: performance.now(),
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pinchRef.current.active) return;

    if (pendingTapRef.current && pendingTapRef.current.pointerId === e.pointerId) {
      const dist = Math.hypot(
        e.clientX - pendingTapRef.current.startClientX,
        e.clientY - pendingTapRef.current.startClientY
      );
      if (dist >= TAP_MOVE_THRESHOLD_PX) {
        pendingTapRef.current = null;
        manualScrollUntilRef.current = performance.now() + 2500;
      }
      return;
    }

    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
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
          const rowIdx = midiToRowIndex.get(n.midi);
          if (rowIdx === undefined) return false;
          const nx = tickToX(n.startTick);
          const ny = rowIdx * ROW_HEIGHT;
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

      const record = !drag.historyRecorded;
      drag.historyRecorded = true;
      let targetMidi = 60;
      let targetStart = 0;
      updateNotes((notes) => {
        const target = notes.find((n) => n.id === drag.noteId);
        if (!target) return;
        target.durationTick = Math.min(totalTicks - target.startTick, snappedDur);
        targetMidi = target.midi;
        targetStart = target.startTick;
      }, record);
      showPitchBadge(targetMidi, targetStart, snappedDur);
      return;
    }

    if (drag.kind === 'move') {
      const dx = x - drag.startX;
      const dy = y - drag.startY;
      if (!drag.moved && Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
      drag.moved = true;

      const rawDeltaTicks = snapTick(xToTick(dx) + 100000) - snapTick(100000);
      // Group-clamp deltaTicks across all dragged notes so their relative rhythm never collapses at boundaries
      let minTickDelta = -Infinity;
      let maxTickDelta = Infinity;
      for (const n of section.melodyNotes) {
        const init = drag.initialPositions.get(n.id);
        if (!init) continue;
        minTickDelta = Math.max(minTickDelta, -init.startTick);
        maxTickDelta = Math.min(maxTickDelta, totalTicks - (init.startTick + n.durationTick));
      }
      const deltaTicks =
        minTickDelta <= maxTickDelta
          ? Math.max(minTickDelta, Math.min(maxTickDelta, rawDeltaTicks))
          : 0;
      const deltaRows = Math.round(dy / ROW_HEIGHT);
      const dragDir: -1 | 0 | 1 = deltaRows > 0 ? -1 : deltaRows < 0 ? 1 : 0;

      const resolveMovedMidi = (
        init: { startTick: number; midi: number; rowIdx: number },
        nextStart: number
      ) => {
        if (scaleFold) {
          const nextRow = Math.max(0, Math.min(visibleMidis.length - 1, init.rowIdx + deltaRows));
          return visibleMidis[nextRow] ?? init.midi;
        }
        const rawMidi = Math.max(MIN_MIDI, Math.min(MAX_MIDI, init.midi - deltaRows));
        return constrainPitch(rawMidi, nextStart, dragDir);
      };

      const anchorInit = drag.initialPositions.get(drag.anchorNoteId);
      let badgeMidi = drag.lastPreviewMidi;
      let badgeStart = anchorInit?.startTick ?? 0;
      let badgeDur = lastNoteDuration;

      if (anchorInit) {
        const anchorStart = Math.max(0, Math.min(totalTicks - 120, anchorInit.startTick + deltaTicks));
        const previewMidi = resolveMovedMidi(anchorInit, anchorStart);
        badgeMidi = previewMidi;
        if (previewMidi !== drag.lastPreviewMidi) {
          drag.lastPreviewMidi = previewMidi;
          audioEngine.previewNote(previewMidi, 92, 0.16);
        }
      }

      const record = !drag.historyRecorded;
      drag.historyRecorded = true;
      updateNotes((notes) => {
        for (const n of notes) {
          const init = drag.initialPositions.get(n.id);
          if (!init) continue;
          const nextStart = Math.max(
            0,
            Math.min(totalTicks - n.durationTick, init.startTick + deltaTicks)
          );
          const nextMidi = resolveMovedMidi(init, nextStart);
          n.startTick = nextStart;
          n.midi = nextMidi;
          if (n.id === drag.anchorNoteId) {
            badgeStart = nextStart;
            badgeMidi = nextMidi;
            badgeDur = n.durationTick;
          }
        }
      }, record);
      showPitchBadge(badgeMidi, badgeStart, badgeDur);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pendingTapRef.current && pendingTapRef.current.pointerId === e.pointerId) {
      const tap = pendingTapRef.current;
      pendingTapRef.current = null;
      const dist = Math.hypot(e.clientX - tap.startClientX, e.clientY - tap.startClientY);
      const elapsed = performance.now() - tap.time;
      if (dist < TAP_MOVE_THRESHOLD_PX && elapsed < TAP_MAX_DURATION_MS && tool === 'pencil') {
        const startTick = Math.min(
          totalTicks - Math.max(120, gridTicks),
          snapFloorTick(xToTick(tap.localX))
        );
        const rawMidi = yToMidi(tap.localY);
        const midi = scaleFold ? rawMidi : constrainPitch(rawMidi, startTick);
        const dur = Math.min(totalTicks - startTick, Math.max(gridTicks, lastNoteDuration));
        const created = addNote({
          midi,
          startTick,
          durationTick: dur,
          velocity: 96,
        });
        if (created) {
          audioEngine.previewNote(midi, 96, 0.28);
          showPitchBadge(midi, created.startTick, created.durationTick, 900);
        }
      }
    }

    if (dragRef.current?.kind === 'marquee') {
      setMarqueeRect(null);
    }
    if (dragRef.current) {
      dragRef.current = null;
      setFloatingBadge(null);
    }
  };

  const handlePointerCancel = () => {
    pendingTapRef.current = null;
    manualScrollUntilRef.current = performance.now() + 2500;
    if (dragRef.current?.kind === 'marquee') {
      setMarqueeRect(null);
    }
    dragRef.current = null;
    setFloatingBadge(null);
  };

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    onScrollLeftChange(e.currentTarget.scrollLeft, !programmaticScrollRef.current);
  };

  return (
    <div
      ref={scrollContainerRef}
      onScroll={handleScroll}
      onTouchStart={() => {
        manualScrollUntilRef.current = performance.now() + 2500;
      }}
      style={{ WebkitOverflowScrolling: 'touch' }}
      className="relative flex-1 overflow-auto bg-slate-950"
    >
      <div
        className="relative flex"
        style={{ width: leftGutterWidth + gridWidth, height: gridHeight }}
      >
        {/* Sticky Left Piano Keys Column */}
        <div
          style={{ width: leftGutterWidth, height: gridHeight }}
          className="sticky left-0 z-20 shrink-0 border-r border-slate-700 bg-slate-900"
        >
          {visibleMidis.map((midi) => {
            const pc = midi % 12;
            const isBlack = BLACK_KEY_PCS.has(pc);
            const inScale = scalePcs.has(pc);
            const isRoot = pc === rootPc;
            const isC = pc === 0;
            const octave = Math.floor(midi / 12) - 1;

            return (
              <button
                key={midi}
                type="button"
                onClick={() => audioEngine.previewNote(midi, 96, 0.3)}
                style={{ height: ROW_HEIGHT }}
                className={`flex w-full items-center justify-between border-b px-1 text-[10px] font-medium transition active:bg-sky-500 active:text-slate-950 ${
                  isRoot
                    ? 'border-sky-400/60 bg-sky-200 text-slate-950'
                    : !inScale && scaleSnap
                      ? 'border-slate-900 bg-slate-950/90 text-slate-600'
                      : isBlack
                        ? 'border-slate-800/80 bg-slate-900 text-slate-200'
                        : isC
                          ? 'border-slate-500 bg-slate-100 text-slate-900'
                          : 'border-slate-800/60 bg-slate-200 text-slate-800'
                }`}
              >
                <span
                  className={`flex h-2 w-2 items-center justify-center rounded-full text-[7px] font-black ${
                    isRoot
                      ? 'bg-sky-600 text-white'
                      : inScale
                        ? 'bg-sky-500'
                        : 'bg-transparent'
                  }`}
                />
                <span
                  className={`whitespace-nowrap leading-none tracking-tight ${
                    isRoot
                      ? 'font-black text-sky-900'
                      : isC
                        ? 'font-extrabold text-sky-700'
                        : !inScale && scaleSnap
                          ? 'font-normal text-slate-600'
                          : isBlack
                            ? 'font-semibold text-slate-200'
                            : 'font-semibold text-slate-800'
                  }`}
                >
                  {NOTE_NAMES[pc]}
                  {octave}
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
            onPointerCancel={handlePointerCancel}
            style={{
              width: gridWidth,
              height: gridHeight,
              touchAction: tool === 'select' ? 'none' : 'pan-x pan-y',
            }}
            className={`block ${tool === 'pan' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'}`}
          />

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

          {floatingBadge && (
            <div
              style={{
                left: Math.max(8, Math.min(gridWidth - 150, floatingBadge.x)),
                top: Math.max(8, floatingBadge.y - 46),
              }}
              className={`pointer-events-none absolute z-30 flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-bold shadow-xl backdrop-blur ${
                floatingBadge.accent === 'borrowed'
                  ? 'border-fuchsia-400/70 bg-fuchsia-950/90 text-fuchsia-100'
                  : floatingBadge.accent === 'chord'
                    ? 'border-sky-400/70 bg-sky-950/90 text-sky-100'
                    : 'border-slate-500/70 bg-slate-900/90 text-slate-100'
              }`}
            >
              <span className="text-sm">{floatingBadge.label}</span>
              <span className="text-[10px] font-medium opacity-85">{floatingBadge.subLabel}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

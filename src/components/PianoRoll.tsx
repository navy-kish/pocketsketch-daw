import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
const ROW_HEIGHT = 28; // Comfortable mobile touch target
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
  onScrollLeftChange: (scrollLeft: number) => void;
  playheadTick: number;
  isPlaying: boolean;
}

type DragState =
  | {
      kind: 'move';
      pointerId: number;
      anchorNoteId: string;
      startX: number;
      startY: number;
      initialPositions: Map<string, { startTick: number; midi: number }>;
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
  x: number; // canvas local x
  y: number; // canvas local y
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
  const pendingTapRef = useRef<PendingTap | null>(null);
  const lastTapRef = useRef<{ noteId: string; time: number } | null>(null);
  const manualScrollUntilRef = useRef<number>(0);
  const badgeTimerRef = useRef<number | null>(null);

  // Two-finger pinch zoom state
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
  const gridHeight = TOTAL_KEYS * ROW_HEIGHT;

  const scalePcs = useMemo(() => new Set(getScalePitchClasses(effectiveKey)), [effectiveKey]);
  const selectedSet = useMemo(() => new Set(selectedNoteIds), [selectedNoteIds]);

  const tickToX = useCallback((tick: number) => (tick / PPQ) * pxPerQuarter, [pxPerQuarter]);
  const xToTick = useCallback((x: number) => (x / pxPerQuarter) * PPQ, [pxPerQuarter]);
  const midiToY = (midi: number) => (MAX_MIDI - midi) * ROW_HEIGHT;
  const yToMidi = (y: number) => {
    const raw = MAX_MIDI - Math.floor(y / ROW_HEIGHT);
    return Math.max(MIN_MIDI, Math.min(MAX_MIDI, raw));
  };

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
    [scalePcs, section.chords, tickToX]
  );

  // Initial vertical scroll to C4..C6 sweet spot
  useEffect(() => {
    const sc = scrollContainerRef.current;
    if (!sc) return;
    const d5Row = MAX_MIDI - 76;
    sc.scrollTop = Math.max(0, d5Row * ROW_HEIGHT - 24);
  }, [section.id]);

  // Keep external scrollLeft synced (e.g., from ChordTrack / ScoreView swipe)
  useEffect(() => {
    const sc = scrollContainerRef.current;
    if (!sc) return;
    const clamped = Math.max(0, Math.min(Math.max(0, sc.scrollWidth - sc.clientWidth), scrollLeft));
    if (Math.abs(sc.scrollLeft - clamped) > 1.5) {
      sc.scrollLeft = clamped;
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
      sc.scrollLeft = target;
      onScrollLeftChange(target);
    }
  }, [isPlaying, playheadTick, leftGutterWidth, tickToX, onScrollLeftChange]);

  // Non-passive touch listeners for selective preventDefault (ONLY during active note drag, marquee, or 2-finger pinch)
  // Empty grid swipes & Pan mode NEVER call preventDefault -> silky smooth native iOS inertia scrolling!
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length >= 2) {
        // Cancel any single-finger edit/tap and enter 2-finger pinch zoom
        dragRef.current = null;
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

      // Block native scroll ONLY when actively dragging an existing note or marquee selection
      if (dragRef.current !== null) {
        e.preventDefault();
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchRef.current.active = false;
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
  }, [pxPerQuarter, onZoomChange]);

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
        ctx.fillStyle = isBlack ? '#152036' : '#1a2842';
      } else {
        ctx.fillStyle = isBlack ? '#0b101d' : '#0f172a';
      }
      ctx.fillRect(0, y, gridWidth, ROW_HEIGHT);

      ctx.strokeStyle = isC ? '#3b4c66' : '#1e293b';
      ctx.lineWidth = isC ? 1.3 : 0.6;
      ctx.beginPath();
      ctx.moveTo(0, y + ROW_HEIGHT);
      ctx.lineTo(gridWidth, y + ROW_HEIGHT);
      ctx.stroke();
    }

    // 2. Active Chord Tone Highlights (adapts automatically to borrowed chords)
    for (const ch of section.chords) {
      const chordPcs = new Set(getChordPitchClasses(ch));
      const x = tickToX(ch.startTick);
      const w = tickToX(ch.durationTick);
      ctx.fillStyle = ch.isBorrowed
        ? 'rgba(217, 70, 239, 0.16)'
        : 'rgba(56, 189, 248, 0.13)';

      for (let midi = MIN_MIDI; midi <= MAX_MIDI; midi++) {
        if (chordPcs.has(midi % 12)) {
          ctx.fillRect(x, midiToY(midi) + 1, w, ROW_HEIGHT - 2);
        }
      }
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
          ? '#283548'
          : 'rgba(51, 65, 85, 0.35)';
      ctx.lineWidth = isBar ? 1.5 : isBeat ? 1 : 0.6;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, gridHeight);
      ctx.stroke();
    }

    // 4. Melody notes
    for (const note of section.melodyNotes) {
      if (note.midi < MIN_MIDI || note.midi > MAX_MIDI) continue;
      const x = tickToX(note.startTick) + 1;
      const y = midiToY(note.midi) + 2;
      const w = Math.max(12, tickToX(note.durationTick) - 2);
      const h = ROW_HEIGHT - 4;
      const isSelected = selectedSet.has(note.id);
      const inScale = scalePcs.has(note.midi % 12);

      const velRatio = Math.max(0.35, Math.min(1, note.velocity / 127));
      if (isSelected) {
        ctx.fillStyle = '#34d399';
      } else if (!inScale) {
        ctx.fillStyle = `rgba(217, 70, 239, ${0.55 + velRatio * 0.42})`;
      } else {
        ctx.fillStyle = `rgba(56, 189, 248, ${0.55 + velRatio * 0.42})`;
      }

      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 5);
      ctx.fill();

      ctx.strokeStyle = isSelected ? '#ecfdf5' : 'rgba(255,255,255,0.38)';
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
    scalePcs,
    section.chords,
    section.melodyNotes,
    selectedSet,
    gridTicks,
    totalTicks,
    ticksPerBar,
    tickToX,
    playheadTick,
  ]);

  const hitTestNote = (
    x: number,
    y: number
  ): { note: MelodyNote; isResizeHandle: boolean } | null => {
    for (let i = section.melodyNotes.length - 1; i >= 0; i--) {
      const n = section.melodyNotes[i];
      const nx = tickToX(n.startTick);
      const ny = midiToY(n.midi);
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

    // Pan mode: 100% pure scrolling, zero accidental edits
    if (tool === 'pan') {
      manualScrollUntilRef.current = performance.now() + 2500;
      return;
    }

    const { x, y } = getLocalCoords(e);
    const hit = hitTestNote(x, y);

    if (tool === 'eraser') {
      if (hit) {
        deleteNotes([hit.note.id]);
      }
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
          const initialPositions = new Map<string, { startTick: number; midi: number }>();
          section.melodyNotes.forEach((n) => {
            if (idsToMove.includes(n.id)) {
              initialPositions.set(n.id, { startTick: n.startTick, midi: n.midi });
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

    // Pencil mode:
    // - Hit existing note => capture & edit (move / resize / double-tap delete)
    // - Hit empty grid => DO NOT capture! Record pendingTap so swiping scrolls natively,
    //   and a short stationary tap places a note on pointerUp.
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
        const initialPositions = new Map<string, { startTick: number; midi: number }>();
        section.melodyNotes.forEach((n) => {
          if (idsToUse.includes(n.id)) {
            initialPositions.set(n.id, { startTick: n.startTick, midi: n.midi });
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

    // Empty grid: allow native scroll, prepare tap-to-create on pointerUp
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

    // Check pending tap cancellation if finger moved (user is scrolling!)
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

      const deltaTicks = snapTick(xToTick(dx) + 100000) - snapTick(100000);
      const deltaSemis = -Math.round(dy / ROW_HEIGHT);

      const anchorInit = drag.initialPositions.get(drag.anchorNoteId);
      let badgeMidi = drag.lastPreviewMidi;
      let badgeStart = anchorInit?.startTick ?? 0;
      let badgeDur = lastNoteDuration;

      if (anchorInit) {
        let previewMidi = Math.max(MIN_MIDI, Math.min(MAX_MIDI, anchorInit.midi + deltaSemis));
        if (scaleSnap) previewMidi = snapMidiToScale(previewMidi, effectiveKey);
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
          const nextStart = Math.max(0, Math.min(totalTicks - n.durationTick, init.startTick + deltaTicks));
          let nextMidi = Math.max(MIN_MIDI, Math.min(MAX_MIDI, init.midi + deltaSemis));
          if (scaleSnap) nextMidi = snapMidiToScale(nextMidi, effectiveKey);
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
    // Finalize tap-to-place on empty grid if user did not scroll
    if (pendingTapRef.current && pendingTapRef.current.pointerId === e.pointerId) {
      const tap = pendingTapRef.current;
      pendingTapRef.current = null;
      const dist = Math.hypot(e.clientX - tap.startClientX, e.clientY - tap.startClientY);
      const elapsed = performance.now() - tap.time;
      if (dist < TAP_MOVE_THRESHOLD_PX && elapsed < TAP_MAX_DURATION_MS && tool === 'pencil') {
        let midi = yToMidi(tap.localY);
        if (scaleSnap) {
          midi = snapMidiToScale(midi, effectiveKey);
        }
        const startTick = Math.min(
          totalTicks - Math.max(120, gridTicks),
          snapFloorTick(xToTick(tap.localX))
        );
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
    // Native browser scroll took over -> cancel pending tap cleanly!
    pendingTapRef.current = null;
    manualScrollUntilRef.current = performance.now() + 2500;
    if (dragRef.current?.kind === 'marquee') {
      setMarqueeRect(null);
    }
    dragRef.current = null;
    setFloatingBadge(null);
  };

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    onScrollLeftChange(e.currentTarget.scrollLeft);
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
                className={`flex w-full items-center justify-between border-b px-1 text-[10px] font-medium transition active:bg-sky-500 active:text-slate-950 ${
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
                <span
                  className={`whitespace-nowrap leading-none tracking-tight ${
                    isC
                      ? 'font-extrabold text-sky-700'
                      : isBlack
                        ? 'font-semibold text-slate-300'
                        : 'font-semibold text-slate-700'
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

          {/* Finger-Clearing Floating Pitch Badge */}
          {floatingBadge && (
            <div
              style={{
                left: Math.max(8, Math.min(gridWidth - 140, floatingBadge.x)),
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

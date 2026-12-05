import React, { useEffect, useRef, useState } from 'react';
import { GripVertical, Plus, Sparkles } from 'lucide-react';
import {
  PPQ,
  formatChordSymbol,
  getTicksPerBar,
  type ChordEvent,
  type Section,
  type TimeSignatureSpec,
} from '../types/music';
import { audioEngine } from '../audio/audioEngine';
import { useProjectStore } from '../store/useProjectStore';

interface ChordTrackProps {
  section: Section;
  timeSignature: TimeSignatureSpec;
  pxPerQuarter: number;
  leftGutterWidth: number;
  scrollLeft: number;
  onScrollLeftChange: (nextScrollLeft: number, isUserScroll?: boolean) => void;
  playheadTick: number;
  onSelectSlot: (startTick: number, existingChord?: ChordEvent) => void;
  onSeekPlayhead: (tick: number, commit?: boolean) => void;
  onOpenBarCopy?: () => void;
}

type ActiveChordEdit = {
  kind: 'move' | 'resize';
  pointerId: number;
  chordId: string;
  startClientX: number;
  initialStartTick: number;
  initialDurationTick: number;
  currentStartTick: number;
  currentDurationTick: number;
};

type PendingMoveHold = {
  pointerId: number;
  pointerType: string;
  chord: ChordEvent;
  startClientX: number;
  startClientY: number;
  timerId: number | null;
};

interface ChordPreviewState {
  chordId: string;
  startTick: number;
  durationTick: number;
  mode: 'move' | 'resize';
}

function formatEighthBarFraction(eighths: number): string {
  const whole = Math.floor(eighths / 8);
  const rem = eighths % 8;
  const fracMap: Record<number, string> = {
    1: '1/8',
    2: '1/4',
    3: '3/8',
    4: '1/2',
    5: '5/8',
    6: '3/4',
    7: '7/8',
  };
  if (rem === 0) return `${whole}小節`;
  if (whole === 0) return `${fracMap[rem]}小節`;
  return `${whole}+${fracMap[rem]}`;
}

function formatChordLenBadge(durationTick: number, ticksPerBar: number): string {
  const eighthTicks = Math.max(60, Math.round(ticksPerBar / 8));
  const eighths = Math.max(1, Math.round(durationTick / eighthTicks));
  return formatEighthBarFraction(eighths);
}

export const ChordTrack: React.FC<ChordTrackProps> = ({
  section,
  timeSignature,
  pxPerQuarter,
  leftGutterWidth,
  scrollLeft,
  onScrollLeftChange,
  playheadTick,
  onSelectSlot,
  onSeekPlayhead,
  onOpenBarCopy,
}) => {
  const voicingMode = useProjectStore(
    (s) => s.getCurrentProject()?.tracks.chord.voicingMode ?? 'auto_voice_leading'
  );
  const updateChordTiming = useProjectStore((s) => s.updateChordTiming);

  // Ruler playhead scrub state
  const rulerViewportRef = useRef<HTMLDivElement>(null);
  const chordViewportRef = useRef<HTMLDivElement>(null);
  const scrubbingPointerIdRef = useRef<number | null>(null);
  const lastScrubTickRef = useRef<number>(playheadTick);
  const [isScrubbing, setIsScrubbing] = useState(false);

  // Direct chord move / resize refs & preview state
  const chordEditRef = useRef<ActiveChordEdit | null>(null);
  const pendingMoveRef = useRef<PendingMoveHold | null>(null);
  const [previewEdit, setPreviewEdit] = useState<ChordPreviewState | null>(null);

  // Chord lane horizontal swipe state
  const swipeRef = useRef<{
    startX: number;
    startScrollLeft: number;
    swiped: boolean;
  } | null>(null);
  const suppressClickUntilRef = useRef<number>(0);

  const ticksPerBar = getTicksPerBar(timeSignature, PPQ);
  const eighthBarTicks = Math.max(60, Math.round(ticksPerBar / 8));
  const totalTicks = section.bars * ticksPerBar;
  const totalWidth = (totalTicks / PPQ) * pxPerQuarter;
  const beatsPerBar = ticksPerBar / PPQ;

  // Non-passive touchmove guard ONLY while actively resizing or hold-moving a chord
  useEffect(() => {
    const el = chordViewportRef.current;
    if (!el) return;
    const onTouchMove = (e: TouchEvent) => {
      if (chordEditRef.current !== null) {
        e.preventDefault();
      }
    };
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => el.removeEventListener('touchmove', onTouchMove);
  }, []);

  // Global window pointermove/up while actively editing a chord (smooth even outside lane)
  useEffect(() => {
    const onWindowPointerMove = (e: PointerEvent) => {
      // Check pending move cancellation or mouse immediate drag start
      const pending = pendingMoveRef.current;
      if (pending && pending.pointerId === e.pointerId) {
        const dx = e.clientX - pending.startClientX;
        const dy = e.clientY - pending.startClientY;
        const dist = Math.hypot(dx, dy);
        if (pending.pointerType === 'mouse' && Math.abs(dx) >= 6) {
          if (pending.timerId !== null) window.clearTimeout(pending.timerId);
          pendingMoveRef.current = null;
          const ch = pending.chord;
          chordEditRef.current = {
            kind: 'move',
            pointerId: e.pointerId,
            chordId: ch.id,
            startClientX: pending.startClientX,
            initialStartTick: ch.startTick,
            initialDurationTick: ch.durationTick,
            currentStartTick: ch.startTick,
            currentDurationTick: ch.durationTick,
          };
          setPreviewEdit({
            chordId: ch.id,
            startTick: ch.startTick,
            durationTick: ch.durationTick,
            mode: 'move',
          });
        } else if (pending.pointerType !== 'mouse' && dist >= 8) {
          // User swiped quickly before hold timer -> cancel move so timeline scrolls smoothly!
          if (pending.timerId !== null) window.clearTimeout(pending.timerId);
          pendingMoveRef.current = null;
        }
      }

      const edit = chordEditRef.current;
      if (!edit || edit.pointerId !== e.pointerId) return;

      const dx = e.clientX - edit.startClientX;
      const eighthBarPx = (eighthBarTicks / PPQ) * pxPerQuarter;
      const deltaEighths = Math.round(dx / eighthBarPx);

      if (edit.kind === 'resize') {
        const nextDur = Math.max(
          eighthBarTicks,
          Math.min(
            totalTicks - edit.initialStartTick,
            edit.initialDurationTick + deltaEighths * eighthBarTicks
          )
        );
        if (nextDur !== edit.currentDurationTick) {
          edit.currentDurationTick = nextDur;
          setPreviewEdit({
            chordId: edit.chordId,
            startTick: edit.initialStartTick,
            durationTick: nextDur,
            mode: 'resize',
          });
        }
      } else {
        const maxStart = Math.max(0, totalTicks - edit.initialDurationTick);
        const nextStart = Math.max(
          0,
          Math.min(maxStart, edit.initialStartTick + deltaEighths * eighthBarTicks)
        );
        if (nextStart !== edit.currentStartTick) {
          edit.currentStartTick = nextStart;
          setPreviewEdit({
            chordId: edit.chordId,
            startTick: nextStart,
            durationTick: edit.initialDurationTick,
            mode: 'move',
          });
        }
      }

      // Gentle edge auto-pan while dragging chord near viewport edge
      const viewport = chordViewportRef.current;
      if (viewport) {
        const rect = viewport.getBoundingClientRect();
        const relX = e.clientX - rect.left;
        if (relX > rect.width - 24) {
          onScrollLeftChange(Math.min(Math.max(0, totalWidth - rect.width), scrollLeft + 12), false);
        } else if (relX < 24) {
          onScrollLeftChange(Math.max(0, scrollLeft - 12), false);
        }
      }
    };

    const finishChordEdit = (e: PointerEvent) => {
      const pending = pendingMoveRef.current;
      if (pending && pending.pointerId === e.pointerId) {
        if (pending.timerId !== null) window.clearTimeout(pending.timerId);
        pendingMoveRef.current = null;
      }

      const edit = chordEditRef.current;
      if (!edit || edit.pointerId !== e.pointerId) return;
      chordEditRef.current = null;
      setPreviewEdit(null);
      suppressClickUntilRef.current = performance.now() + 300;

      if (edit.kind === 'resize' && edit.currentDurationTick !== edit.initialDurationTick) {
        updateChordTiming(edit.chordId, { durationTick: edit.currentDurationTick });
      } else if (edit.kind === 'move' && edit.currentStartTick !== edit.initialStartTick) {
        updateChordTiming(edit.chordId, { startTick: edit.currentStartTick });
      }
    };

    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', finishChordEdit);
    window.addEventListener('pointercancel', finishChordEdit);
    return () => {
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', finishChordEdit);
      window.removeEventListener('pointercancel', finishChordEdit);
    };
  }, [pxPerQuarter, eighthBarTicks, totalTicks, totalWidth, scrollLeft, onScrollLeftChange, updateChordTiming]);

  const clientXToSnappedTick = (clientX: number): number => {
    const viewport = rulerViewportRef.current;
    if (!viewport) return 0;
    const rect = viewport.getBoundingClientRect();
    const x = clientX - rect.left + scrollLeft;
    const rawTick = Math.max(0, Math.min(totalTicks - PPQ, (x / pxPerQuarter) * PPQ));
    return Math.max(0, Math.min(totalTicks - PPQ, Math.round(rawTick / PPQ) * PPQ));
  };

  // --- Playhead Ruler Pointer Handlers (Drag to Scrub) ---
  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubbingPointerIdRef.current = e.pointerId;
    setIsScrubbing(true);

    const snapped = clientXToSnappedTick(e.clientX);
    lastScrubTickRef.current = snapped;
    onSeekPlayhead(snapped, false);
  };

  const handleRulerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scrubbingPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    const snapped = clientXToSnappedTick(e.clientX);
    if (snapped !== lastScrubTickRef.current) {
      lastScrubTickRef.current = snapped;
      onSeekPlayhead(snapped, false);
    }

    const viewport = rulerViewportRef.current;
    if (viewport) {
      const rect = viewport.getBoundingClientRect();
      const relX = e.clientX - rect.left;
      if (relX > rect.width - 28) {
        onScrollLeftChange(Math.min(Math.max(0, totalWidth - rect.width), scrollLeft + 14));
      } else if (relX < 28) {
        onScrollLeftChange(Math.max(0, scrollLeft - 14));
      }
    }
  };

  const finishScrub = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scrubbingPointerIdRef.current !== e.pointerId) return;
    scrubbingPointerIdRef.current = null;
    setIsScrubbing(false);
    const snapped = clientXToSnappedTick(e.clientX);
    lastScrubTickRef.current = snapped;
    onSeekPlayhead(snapped, true);
  };

  // --- Chord Block Direct Edit Handlers ---
  const handleChordBodyPointerDown = (e: React.PointerEvent<HTMLDivElement>, ch: ChordEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const pointerId = e.pointerId;
    const pointerType = e.pointerType;
    const startClientX = e.clientX;
    const startClientY = e.clientY;

    if (pendingMoveRef.current?.timerId) {
      window.clearTimeout(pendingMoveRef.current.timerId);
    }

    const timerId =
      pointerType === 'mouse'
        ? null
        : window.setTimeout(() => {
            const p = pendingMoveRef.current;
            if (!p || p.pointerId !== pointerId) return;
            pendingMoveRef.current = null;
            swipeRef.current = null; // stop timeline swipe once move starts
            chordEditRef.current = {
              kind: 'move',
              pointerId,
              chordId: ch.id,
              startClientX,
              initialStartTick: ch.startTick,
              initialDurationTick: ch.durationTick,
              currentStartTick: ch.startTick,
              currentDurationTick: ch.durationTick,
            };
            setPreviewEdit({
              chordId: ch.id,
              startTick: ch.startTick,
              durationTick: ch.durationTick,
              mode: 'move',
            });
          }, 210);

    pendingMoveRef.current = {
      pointerId,
      pointerType,
      chord: ch,
      startClientX,
      startClientY,
      timerId,
    };
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>, ch: ChordEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    swipeRef.current = null;
    if (pendingMoveRef.current?.timerId) {
      window.clearTimeout(pendingMoveRef.current.timerId);
      pendingMoveRef.current = null;
    }
    chordEditRef.current = {
      kind: 'resize',
      pointerId: e.pointerId,
      chordId: ch.id,
      startClientX: e.clientX,
      initialStartTick: ch.startTick,
      initialDurationTick: ch.durationTick,
      currentStartTick: ch.startTick,
      currentDurationTick: ch.durationTick,
    };
    setPreviewEdit({
      chordId: ch.id,
      startTick: ch.startTick,
      durationTick: ch.durationTick,
      mode: 'resize',
    });
  };

  // --- Chord Lane Touch Swipe & Tap Handlers ---
  const handleChordTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    if (chordEditRef.current !== null) return;
    swipeRef.current = {
      startX: e.touches[0].clientX,
      startScrollLeft: scrollLeft,
      swiped: false,
    };
  };

  const handleChordTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (chordEditRef.current !== null) return;
    const sw = swipeRef.current;
    if (!sw || e.touches.length !== 1) return;
    const dx = sw.startX - e.touches[0].clientX;
    if (Math.abs(dx) > 8) {
      sw.swiped = true;
    }
    if (sw.swiped) {
      onScrollLeftChange(Math.max(0, sw.startScrollLeft + dx), true);
    }
  };

  const handleChordTouchEnd = () => {
    if (swipeRef.current?.swiped) {
      suppressClickUntilRef.current = performance.now() + 260;
    }
    swipeRef.current = null;
  };

  const handleLaneClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (performance.now() < suppressClickUntilRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const rawTick = Math.max(0, Math.min(totalTicks - eighthBarTicks, (x / pxPerQuarter) * PPQ));
    // Snap empty-lane taps to 1/8-bar grid (supports syncopated chords)
    const snappedEighth = Math.floor(rawTick / eighthBarTicks) * eighthBarTicks;
    onSelectSlot(snappedEighth, undefined);
  };

  const playheadX = (playheadTick / PPQ) * pxPerQuarter;
  const playheadBar = Math.floor(playheadTick / ticksPerBar) + 1;
  const playheadBeat = Math.floor((playheadTick % ticksPerBar) / PPQ) + 1;

  return (
    <div className="flex border-b border-slate-800 bg-slate-900/95">
      {/* Left Label Column */}
      <div
        style={{ width: leftGutterWidth }}
        className="flex shrink-0 flex-col border-r border-slate-800 bg-slate-900"
      >
        <div className="flex h-8 items-center justify-center border-b border-slate-700/80 text-[10px] font-semibold text-amber-300/90">
          {playheadBar}.{playheadBeat}
        </div>
        <button
          type="button"
          onClick={() => onOpenBarCopy?.()}
          className="flex h-12 flex-col items-center justify-center px-1 text-[10px] font-semibold text-sky-300 active:bg-slate-800"
          title="タップして小節コピー・貼り付けを開く"
        >
          <span>コード</span>
          <span className="text-[8px] font-normal text-slate-400">コピー</span>
        </button>
      </div>

      {/* Right Timeline Stack */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Row A: Draggable Playhead Ruler */}
        <div
          ref={rulerViewportRef}
          onPointerDown={handleRulerPointerDown}
          onPointerMove={handleRulerPointerMove}
          onPointerUp={finishScrub}
          onPointerCancel={finishScrub}
          style={{ touchAction: 'none' }}
          className="relative h-8 cursor-ew-resize overflow-hidden border-b border-slate-700/80 bg-slate-950/90 select-none"
          title="左右にドラッグして再生位置を移動"
        >
          <div
            style={{
              width: totalWidth,
              transform: `translateX(${-scrollLeft}px)`,
            }}
            className="relative h-full"
          >
            {Array.from({ length: section.bars }).map((_, barIdx) => {
              const left = ((barIdx * ticksPerBar) / PPQ) * pxPerQuarter;
              const width = (ticksPerBar / PPQ) * pxPerQuarter;
              return (
                <div
                  key={barIdx}
                  style={{ left, width }}
                  className="pointer-events-none absolute top-0 flex h-full items-start border-l border-slate-700 pl-1.5 pt-1 text-[11px] font-bold text-slate-400"
                >
                  <span>{barIdx + 1}</span>
                  {Array.from({ length: Math.max(0, Math.floor(beatsPerBar) - 1) }).map((__, b) => (
                    <span
                      key={b}
                      style={{ left: (b + 1) * pxPerQuarter }}
                      className="absolute bottom-0 h-2 w-px bg-slate-700/70"
                    />
                  ))}
                </div>
              );
            })}

            {/* Playhead Handle */}
            <div
              style={{ transform: `translateX(${playheadX}px)` }}
              className="pointer-events-none absolute inset-y-0 left-0 z-20"
            >
              <div
                className={`relative -ml-3 flex flex-col items-center transition-transform ${
                  isScrubbing ? 'scale-110' : ''
                }`}
              >
                <svg
                  width="24"
                  height="22"
                  viewBox="0 0 24 22"
                  className="drop-shadow-[0_2px_6px_rgba(251,191,36,0.65)]"
                >
                  <path
                    d="M3 2 H21 Q22 2 22 4 V12 L12 21 L2 12 V4 Q2 2 3 2 Z"
                    fill={isScrubbing ? '#fde047' : '#fbbf24'}
                    stroke="#0f172a"
                    strokeWidth="1.5"
                  />
                  <line x1="9" y1="6" x2="9" y2="11" stroke="#0f172a" strokeWidth="1.4" strokeLinecap="round" />
                  <line x1="12" y1="6" x2="12" y2="11" stroke="#0f172a" strokeWidth="1.4" strokeLinecap="round" />
                  <line x1="15" y1="6" x2="15" y2="11" stroke="#0f172a" strokeWidth="1.4" strokeLinecap="round" />
                </svg>
                <div className="h-3 w-0.5 bg-amber-400" />
              </div>

              {isScrubbing && (
                <div className="absolute top-1 left-4 whitespace-nowrap rounded-md bg-amber-400 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-950 shadow">
                  {playheadBar}小節 {playheadBeat}拍
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Row B: Chord Placement, Hold-to-Move & Drag-to-Resize Lane */}
        <div
          ref={chordViewportRef}
          onTouchStart={handleChordTouchStart}
          onTouchMove={handleChordTouchMove}
          onTouchEnd={handleChordTouchEnd}
          className="relative h-12 overflow-hidden bg-slate-900/75 touch-pan-y"
        >
          <div
            onClick={handleLaneClick}
            style={{
              width: totalWidth,
              transform: `translateX(${-scrollLeft}px)`,
            }}
            className="relative h-full cursor-pointer"
          >
            {Array.from({ length: section.bars }).map((_, barIdx) => {
              const left = ((barIdx * ticksPerBar) / PPQ) * pxPerQuarter;
              const width = (ticksPerBar / PPQ) * pxPerQuarter;
              return (
                <div
                  key={barIdx}
                  style={{ left, width }}
                  className="pointer-events-none absolute inset-y-0 border-l border-slate-700/80"
                >
                  {/* 1/8-bar subdivisions */}
                  {[1, 2, 3, 4, 5, 6, 7].map((sub) => (
                    <span
                      key={sub}
                      style={{ left: (width * sub) / 8 }}
                      className={
                        sub === 4
                          ? 'absolute inset-y-0 border-l border-dashed border-sky-500/35'
                          : sub % 2 === 0
                            ? 'absolute inset-y-0 w-px bg-slate-800/70'
                            : 'absolute bottom-0 h-2.5 w-px bg-slate-700/60'
                      }
                    />
                  ))}
                </div>
              );
            })}

            {section.chords.length === 0 && (
              <div className="pointer-events-none absolute inset-0 flex items-center pl-3 text-xs text-slate-400">
                <Plus className="mr-1 h-3.5 w-3.5 text-sky-400" />
                タップしてコードを配置（横スワイプで移動）
              </div>
            )}

            {section.chords.map((ch) => {
              const isEditing = previewEdit?.chordId === ch.id;
              const displayStart = isEditing ? previewEdit.startTick : ch.startTick;
              const displayDuration = isEditing ? previewEdit.durationTick : ch.durationTick;

              const left = (displayStart / PPQ) * pxPerQuarter;
              const width = Math.max(24, (displayDuration / PPQ) * pxPerQuarter - 2);
              const symbol = formatChordSymbol(ch);
              const barNum = Math.floor(displayStart / ticksPerBar) + 1;
              const subEighth = Math.round((displayStart % ticksPerBar) / eighthBarTicks);

              return (
                <div
                  key={ch.id}
                  onPointerDown={(e) => handleChordBodyPointerDown(e, ch)}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (performance.now() < suppressClickUntilRef.current) return;
                    audioEngine.previewChord(ch, voicingMode, 0.55);
                    onSelectSlot(ch.startTick, ch);
                  }}
                  style={{ left: left + 1.5, width }}
                  className={`absolute top-1 bottom-1 flex items-center justify-between overflow-hidden rounded-lg border pl-2 pr-0 text-left transition-shadow select-none ${
                    isEditing
                      ? 'z-30 scale-[1.02] border-amber-300 bg-sky-500/35 ring-2 ring-amber-300/80 shadow-lg shadow-black/50'
                      : ch.isBorrowed
                        ? 'z-10 border-fuchsia-400/65 bg-gradient-to-r from-fuchsia-600/35 to-amber-500/25 text-fuchsia-100'
                        : 'z-10 border-sky-400/55 bg-sky-500/20 text-sky-100'
                  }`}
                >
                  <div className="min-w-0 flex-1 truncate pr-1">
                    <div className="flex items-center gap-1">
                      <span className="truncate text-xs font-bold leading-tight text-white">
                        {symbol}
                      </span>
                      {ch.isBorrowed && !isEditing && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-fuchsia-500/40 px-1 py-0.5 text-[9px] font-semibold text-fuchsia-100">
                          <Sparkles className="h-2.5 w-2.5" />借
                        </span>
                      )}
                      {isEditing && (
                        <span className="shrink-0 rounded bg-amber-400 px-1 py-0.5 text-[9px] font-extrabold text-slate-950">
                          {previewEdit.mode === 'resize'
                            ? formatChordLenBadge(displayDuration, ticksPerBar)
                            : `${barNum}.${subEighth}/8`}
                        </span>
                      )}
                    </div>
                    {ch.degreeLabel && (
                      <div className="truncate text-[9px] text-slate-300/80">{ch.degreeLabel}</div>
                    )}
                  </div>

                  {/* Dedicated Right-Edge Resize Handle */}
                  <div
                    onPointerDown={(e) => handleResizePointerDown(e, ch)}
                    onClick={(e) => e.stopPropagation()}
                    style={{ touchAction: 'none' }}
                    title="左右にドラッグしてコードの長さを変更"
                    className={`flex h-full w-5 shrink-0 cursor-ew-resize items-center justify-center border-l transition ${
                      isEditing && previewEdit.mode === 'resize'
                        ? 'border-amber-300 bg-amber-400/40 text-amber-100'
                        : 'border-white/15 bg-black/20 text-white/60 hover:bg-white/15 hover:text-white'
                    }`}
                  >
                    <GripVertical className="h-3.5 w-3.5" />
                  </div>
                </div>
              );
            })}

            {/* Subtle vertical playhead line */}
            <div
              style={{ transform: `translateX(${playheadX}px)` }}
              className="pointer-events-none absolute inset-y-0 left-0 z-20 w-0.5 bg-amber-400/70"
            />
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useRef, useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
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
  onScrollLeftChange: (nextScrollLeft: number) => void;
  playheadTick: number;
  onSelectSlot: (startTick: number, existingChord?: ChordEvent) => void;
  onSeekPlayhead: (tick: number, commit?: boolean) => void;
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
}) => {
  const voicingMode = useProjectStore(
    (s) => s.getCurrentProject()?.tracks.chord.voicingMode ?? 'auto_voice_leading'
  );

  // Ruler playhead scrub state (completely separate from chord lane!)
  const rulerViewportRef = useRef<HTMLDivElement>(null);
  const scrubbingPointerIdRef = useRef<number | null>(null);
  const lastScrubTickRef = useRef<number>(playheadTick);
  const [isScrubbing, setIsScrubbing] = useState(false);

  // Chord lane horizontal swipe state
  const swipeRef = useRef<{
    startX: number;
    startScrollLeft: number;
    swiped: boolean;
  } | null>(null);
  const suppressClickUntilRef = useRef<number>(0);

  const ticksPerBar = getTicksPerBar(timeSignature, PPQ);
  const totalTicks = section.bars * ticksPerBar;
  const totalWidth = (totalTicks / PPQ) * pxPerQuarter;
  const beatsPerBar = ticksPerBar / PPQ;

  const clientXToSnappedTick = (clientX: number): number => {
    const viewport = rulerViewportRef.current;
    if (!viewport) return 0;
    const rect = viewport.getBoundingClientRect();
    const x = clientX - rect.left + scrollLeft;
    const rawTick = Math.max(0, Math.min(totalTicks - PPQ, (x / pxPerQuarter) * PPQ));
    // Snap to nearest quarter note (beat) for crisp, reliable positioning
    return Math.max(0, Math.min(totalTicks - PPQ, Math.round(rawTick / PPQ) * PPQ));
  };

  // --- Playhead Ruler Pointer Handlers (Drag to Scrub!) ---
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

    // Gentle auto-pan when scrubbing near viewport edges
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

  // --- Chord Lane Touch Swipe & Tap Handlers ---
  const handleChordTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    swipeRef.current = {
      startX: e.touches[0].clientX,
      startScrollLeft: scrollLeft,
      swiped: false,
    };
  };

  const handleChordTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const sw = swipeRef.current;
    if (!sw || e.touches.length !== 1) return;
    const dx = sw.startX - e.touches[0].clientX;
    if (Math.abs(dx) > 8) {
      sw.swiped = true;
    }
    if (sw.swiped) {
      onScrollLeftChange(Math.max(0, sw.startScrollLeft + dx));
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
    const rawTick = Math.max(0, Math.min(totalTicks - PPQ, (x / pxPerQuarter) * PPQ));
    const snappedBeat = Math.floor(rawTick / PPQ) * PPQ;
    onSelectSlot(snappedBeat, undefined);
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
        <div className="flex h-12 items-center justify-center px-1 text-[10px] font-semibold text-sky-300">
          <span>コード</span>
        </div>
      </div>

      {/* Right Timeline Stack (Ruler & Chord Lane clearly separated) */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Row A: Draggable Playhead Ruler (touch-none dedicated to playhead scrubbing) */}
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

            {/* Logic-style Playhead Handle (draggable thumb) */}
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

        {/* Row B: Spacious Chord Placement Lane (dedicated to chord editing & horizontal scroll) */}
        <div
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
            {/* Bar & subtle beat grid dividers */}
            {Array.from({ length: section.bars }).map((_, barIdx) => {
              const left = ((barIdx * ticksPerBar) / PPQ) * pxPerQuarter;
              const width = (ticksPerBar / PPQ) * pxPerQuarter;
              return (
                <div
                  key={barIdx}
                  style={{ left, width }}
                  className="pointer-events-none absolute inset-y-0 border-l border-slate-700/80"
                >
                  {Array.from({ length: Math.max(0, Math.floor(beatsPerBar) - 1) }).map((__, b) => (
                    <span
                      key={b}
                      style={{ left: (b + 1) * pxPerQuarter }}
                      className="absolute inset-y-0 w-px bg-slate-800/60"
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
              const left = (ch.startTick / PPQ) * pxPerQuarter;
              const width = Math.max(30, (ch.durationTick / PPQ) * pxPerQuarter - 3);
              const symbol = formatChordSymbol(ch);
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (performance.now() < suppressClickUntilRef.current) return;
                    audioEngine.previewChord(ch, voicingMode, 0.55);
                    onSelectSlot(ch.startTick, ch);
                  }}
                  style={{ left: left + 1.5, width }}
                  className={`absolute top-1.5 bottom-1.5 flex items-center justify-between overflow-hidden rounded-lg border px-2 text-left transition active:scale-[0.98] ${
                    ch.isBorrowed
                      ? 'border-fuchsia-400/65 bg-gradient-to-r from-fuchsia-600/35 to-amber-500/25 text-fuchsia-100'
                      : 'border-sky-400/55 bg-sky-500/20 text-sky-100'
                  }`}
                >
                  <div className="min-w-0 truncate">
                    <div className="flex items-center gap-1">
                      <span className="truncate text-xs font-bold leading-tight">{symbol}</span>
                      {ch.isBorrowed && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-fuchsia-500/40 px-1 py-0.5 text-[9px] font-semibold text-fuchsia-100">
                          <Sparkles className="h-2.5 w-2.5" />借
                        </span>
                      )}
                    </div>
                    {ch.degreeLabel && (
                      <div className="truncate text-[9px] text-slate-300/80">{ch.degreeLabel}</div>
                    )}
                  </div>
                </button>
              );
            })}

            {/* Subtle vertical playhead line across chord lane (non-blocking) */}
            <div
              style={{ transform: `translateX(${playheadX}px)` }}
              className="pointer-events-none absolute inset-y-0 left-0 z-10 w-0.5 bg-amber-400/70"
            />
          </div>
        </div>
      </div>
    </div>
  );
};

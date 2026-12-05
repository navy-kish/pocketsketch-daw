import React, { useRef, useState } from 'react';
import {
  PPQ,
  getTicksPerBar,
  type Section,
  type TimeSignatureSpec,
} from '../types/music';

interface BottomPlayheadBarProps {
  section: Section;
  timeSignature: TimeSignatureSpec;
  pxPerQuarter: number;
  leftGutterWidth: number;
  scrollLeft: number;
  onScrollLeftChange: (nextScrollLeft: number, isUserScroll?: boolean) => void;
  playheadTick: number;
  onSeekPlayhead: (tick: number, commit?: boolean) => void;
  onJumpScrollToPlayhead: () => void;
}

export const BottomPlayheadBar: React.FC<BottomPlayheadBarProps> = ({
  section,
  timeSignature,
  pxPerQuarter,
  leftGutterWidth,
  scrollLeft,
  onScrollLeftChange,
  playheadTick,
  onSeekPlayhead,
  onJumpScrollToPlayhead,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const scrubbingPointerIdRef = useRef<number | null>(null);
  const lastScrubTickRef = useRef<number>(playheadTick);
  const [isScrubbing, setIsScrubbing] = useState(false);

  const ticksPerBar = getTicksPerBar(timeSignature, PPQ);
  const totalTicks = section.bars * ticksPerBar;
  const totalWidth = (totalTicks / PPQ) * pxPerQuarter;
  const beatsPerBar = ticksPerBar / PPQ;

  const clientXToSnappedTick = (clientX: number): number => {
    const viewport = viewportRef.current;
    if (!viewport) return 0;
    const rect = viewport.getBoundingClientRect();
    const x = clientX - rect.left + scrollLeft;
    const rawTick = Math.max(0, Math.min(totalTicks - PPQ, (x / pxPerQuarter) * PPQ));
    return Math.max(0, Math.min(totalTicks - PPQ, Math.round(rawTick / PPQ) * PPQ));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubbingPointerIdRef.current = e.pointerId;
    setIsScrubbing(true);

    const snapped = clientXToSnappedTick(e.clientX);
    lastScrubTickRef.current = snapped;
    onSeekPlayhead(snapped, false);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scrubbingPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    const snapped = clientXToSnappedTick(e.clientX);
    if (snapped !== lastScrubTickRef.current) {
      lastScrubTickRef.current = snapped;
      onSeekPlayhead(snapped, false);
    }

    const viewport = viewportRef.current;
    if (viewport) {
      const rect = viewport.getBoundingClientRect();
      const relX = e.clientX - rect.left;
      if (relX > rect.width - 28) {
        onScrollLeftChange(Math.min(Math.max(0, totalWidth - rect.width), scrollLeft + 14), false);
      } else if (relX < 28) {
        onScrollLeftChange(Math.max(0, scrollLeft - 14), false);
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

  const playheadX = (playheadTick / PPQ) * pxPerQuarter;
  const playheadBar = Math.floor(playheadTick / ticksPerBar) + 1;
  const playheadBeat = Math.floor((playheadTick % ticksPerBar) / PPQ) + 1;

  return (
    <div className="flex border-t border-slate-700/90 bg-slate-900/95">
      {/* Left Gutter: Tap to center scroll on playhead */}
      <button
        type="button"
        onClick={onJumpScrollToPlayhead}
        style={{ width: leftGutterWidth }}
        className="flex h-9 shrink-0 flex-col items-center justify-center border-r border-slate-700 bg-slate-900 text-[11px] font-bold text-amber-300 active:bg-slate-800"
        title="タップで再生位置へスクロール移動"
      >
        <span>{playheadBar}.{playheadBeat}</span>
      </button>

      {/* Bottom Draggable Playhead Track (Right in Thumb Reach!) */}
      <div
        ref={viewportRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishScrub}
        onPointerCancel={finishScrub}
        style={{ touchAction: 'none' }}
        className="relative h-9 flex-1 cursor-ew-resize overflow-hidden bg-slate-950/95 select-none"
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
                className="pointer-events-none absolute top-0 flex h-full items-end border-l border-slate-700 pl-1.5 pb-1 text-[10px] font-bold text-slate-400"
              >
                <span>{barIdx + 1}</span>
                {Array.from({ length: Math.max(0, Math.floor(beatsPerBar) - 1) }).map((__, b) => (
                  <span
                    key={b}
                    style={{ left: (b + 1) * pxPerQuarter }}
                    className="absolute top-0 h-2 w-px bg-slate-700/70"
                  />
                ))}
              </div>
            );
          })}

          {/* Upward-pointing Thumb Handle */}
          <div
            style={{ transform: `translateX(${playheadX}px)` }}
            className="pointer-events-none absolute inset-y-0 left-0 z-20"
          >
            <div
              className={`relative -ml-3.5 flex h-full flex-col items-center justify-end transition-transform ${
                isScrubbing ? 'scale-110' : ''
              }`}
            >
              <div className="h-2.5 w-0.5 bg-amber-400" />
              <svg
                width="28"
                height="22"
                viewBox="0 0 28 22"
                className="drop-shadow-[0_-2px_6px_rgba(251,191,36,0.65)]"
              >
                <path
                  d="M14 1 L26 10 V19 Q26 21 24 21 H4 Q2 21 2 19 V10 Z"
                  fill={isScrubbing ? '#fde047' : '#fbbf24'}
                  stroke="#0f172a"
                  strokeWidth="1.5"
                />
                <line x1="10" y1="11" x2="10" y2="17" stroke="#0f172a" strokeWidth="1.5" strokeLinecap="round" />
                <line x1="14" y1="11" x2="14" y2="17" stroke="#0f172a" strokeWidth="1.5" strokeLinecap="round" />
                <line x1="18" y1="11" x2="18" y2="17" stroke="#0f172a" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </div>

            {isScrubbing && (
              <div className="absolute bottom-1 left-5 whitespace-nowrap rounded-md bg-amber-400 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-950 shadow">
                {playheadBar}小節 {playheadBeat}拍
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

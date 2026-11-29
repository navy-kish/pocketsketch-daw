import React, { useRef } from 'react';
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
  onSeekPlayhead: (tick: number) => void;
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

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    swipeRef.current = {
      startX: e.touches[0].clientX,
      startScrollLeft: scrollLeft,
      swiped: false,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const sw = swipeRef.current;
    if (!sw || e.touches.length !== 1) return;
    const dx = sw.startX - e.touches[0].clientX;
    if (Math.abs(dx) > 8) {
      sw.swiped = true;
    }
    if (sw.swiped) {
      const next = Math.max(0, sw.startScrollLeft + dx);
      onScrollLeftChange(next);
    }
  };

  const handleTouchEnd = () => {
    if (swipeRef.current?.swiped) {
      suppressClickUntilRef.current = performance.now() + 260;
    }
    swipeRef.current = null;
  };

  const handleRulerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (performance.now() < suppressClickUntilRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left + scrollLeft;
    const rawTick = Math.max(0, Math.min(totalTicks - 1, (x / pxPerQuarter) * PPQ));
    const snapped = Math.floor(rawTick / PPQ) * PPQ;
    onSeekPlayhead(snapped);
  };

  const handleLaneClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (performance.now() < suppressClickUntilRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left + scrollLeft;
    const rawTick = Math.max(0, Math.min(totalTicks - PPQ, (x / pxPerQuarter) * PPQ));
    const snappedBeat = Math.floor(rawTick / PPQ) * PPQ;
    onSelectSlot(snappedBeat, undefined);
  };

  const playheadX = (playheadTick / PPQ) * pxPerQuarter;

  return (
    <div className="flex border-b border-slate-800 bg-slate-900/95">
      {/* Left Label Column */}
      <div
        style={{ width: leftGutterWidth }}
        className="flex shrink-0 flex-col border-r border-slate-800 bg-slate-900"
      >
        <div className="flex h-5 items-center justify-center border-b border-slate-800/80 text-[10px] font-medium text-slate-500">
          小節
        </div>
        <div className="flex h-10 items-center justify-center px-1 text-[10px] font-semibold text-sky-300">
          <span>コード</span>
        </div>
      </div>

      {/* Synchronized Timeline Area (horizontal touch swipe supported) */}
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className="relative flex-1 overflow-hidden touch-pan-y"
      >
        <div
          style={{
            width: totalWidth,
            transform: `translateX(${-scrollLeft}px)`,
          }}
          className="relative"
        >
          {/* Bar Ruler */}
          <div
            onClick={handleRulerClick}
            className="relative h-5 cursor-pointer border-b border-slate-800/80 bg-slate-950/70"
          >
            {Array.from({ length: section.bars }).map((_, barIdx) => {
              const left = ((barIdx * ticksPerBar) / PPQ) * pxPerQuarter;
              const width = (ticksPerBar / PPQ) * pxPerQuarter;
              return (
                <div
                  key={barIdx}
                  style={{ left, width }}
                  className="absolute top-0 flex h-full items-center border-l border-slate-700/80 pl-1.5 text-[10px] font-semibold text-slate-400"
                >
                  <span>{barIdx + 1}</span>
                  {Array.from({ length: Math.max(0, Math.floor(beatsPerBar) - 1) }).map((__, b) => (
                    <span
                      key={b}
                      style={{ left: (b + 1) * pxPerQuarter }}
                      className="absolute bottom-0 h-1.5 w-px bg-slate-800"
                    />
                  ))}
                </div>
              );
            })}
          </div>

          {/* Chord Blocks Lane */}
          <div
            onClick={handleLaneClick}
            className="relative h-10 cursor-pointer bg-slate-900/60"
          >
            {Array.from({ length: section.bars }).map((_, barIdx) => {
              const left = ((barIdx * ticksPerBar) / PPQ) * pxPerQuarter;
              const width = (ticksPerBar / PPQ) * pxPerQuarter;
              return (
                <div
                  key={barIdx}
                  style={{ left, width }}
                  className="pointer-events-none absolute inset-y-0 border-l border-slate-800"
                />
              );
            })}

            {section.chords.length === 0 && (
              <div className="pointer-events-none absolute inset-0 flex items-center pl-3 text-xs text-slate-500">
                <Plus className="mr-1 h-3.5 w-3.5" />
                ここをタップしてコードを追加
              </div>
            )}

            {section.chords.map((ch) => {
              const left = (ch.startTick / PPQ) * pxPerQuarter;
              const width = Math.max(28, (ch.durationTick / PPQ) * pxPerQuarter - 2);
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
                  style={{ left: left + 1, width }}
                  className={`absolute top-1 bottom-1 flex items-center justify-between overflow-hidden rounded-lg border px-2 text-left transition active:scale-[0.98] ${
                    ch.isBorrowed
                      ? 'border-fuchsia-400/60 bg-gradient-to-r from-fuchsia-600/35 to-amber-500/25 text-fuchsia-100'
                      : 'border-sky-400/50 bg-sky-500/20 text-sky-100'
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
          </div>

          {/* Playhead */}
          <div
            style={{ transform: `translateX(${playheadX}px)` }}
            className="pointer-events-none absolute inset-y-0 left-0 z-10 w-0.5 bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)]"
          />
        </div>
      </div>
    </div>
  );
};

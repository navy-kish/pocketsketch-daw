import React, { useEffect, useMemo, useRef } from 'react';
import {
  Accidental,
  Beam,
  Dot,
  Formatter,
  Renderer,
  Stave,
  StaveNote,
  StaveTie,
  Voice,
} from 'vexflow';
import { ChevronDown, ChevronUp, Music, Volume2, VolumeX } from 'lucide-react';
import {
  PPQ,
  formatChordSymbol,
  getTicksPerBar,
  type KeySignatureSpec,
  type Section,
  type TimeSignatureSpec,
} from '../types/music';
import { buildMeasureNotations } from '../theory/notation';
import { getKeySignatureInfo } from '../theory/scales';

export type ScoreSizeMode = 'collapsed' | 'standard' | 'expanded';

interface ScoreViewProps {
  section: Section;
  timeSignature: TimeSignatureSpec;
  effectiveKey: KeySignatureSpec;
  pxPerQuarter: number;
  leftGutterWidth: number;
  scrollLeft: number;
  onScrollLeftChange: (nextScrollLeft: number, isUserScroll?: boolean) => void;
  playheadTick: number;
  sizeMode: ScoreSizeMode;
  onChangeSizeMode: (mode: ScoreSizeMode) => void;
  isMelodyMuted: boolean;
  onToggleMelodyMute: () => void;
}

export const ScoreView: React.FC<ScoreViewProps> = ({
  section,
  timeSignature,
  effectiveKey,
  pxPerQuarter,
  leftGutterWidth,
  scrollLeft,
  onScrollLeftChange,
  playheadTick,
  sizeMode,
  onChangeSizeMode,
  isMelodyMuted,
  onToggleMelodyMute,
}) => {
  const svgContainerRef = useRef<HTMLDivElement>(null);
  const swipeRef = useRef<{ startX: number; startScrollLeft: number } | null>(null);

  const ticksPerBar = getTicksPerBar(timeSignature, PPQ);
  const measureWidth = Math.max(148, (ticksPerBar / PPQ) * pxPerQuarter);
  const totalWidth = measureWidth * section.bars + 24;

  const height = sizeMode === 'expanded' ? 164 : 112;

  const measures = useMemo(
    () =>
      buildMeasureNotations(
        section.melodyNotes,
        section.bars,
        timeSignature,
        effectiveKey,
        section.chords,
        PPQ
      ),
    [section.melodyNotes, section.bars, timeSignature, effectiveKey, section.chords]
  );

  const clef = useMemo(() => {
    if (section.melodyNotes.length === 0) return 'treble';
    const avg =
      section.melodyNotes.reduce((sum, n) => sum + n.midi, 0) / section.melodyNotes.length;
    return avg < 55 ? 'bass' : 'treble';
  }, [section.melodyNotes]);

  const keyInfo = useMemo(() => getKeySignatureInfo(effectiveKey), [effectiveKey]);

  useEffect(() => {
    if (sizeMode === 'collapsed') return;
    const el = svgContainerRef.current;
    if (!el) return;
    el.innerHTML = '';

    try {
      const renderer = new Renderer(el, Renderer.Backends.SVG);
      renderer.resize(totalWidth, height);
      const context = renderer.getContext();
      context.setFillStyle('#e2e8f0');
      context.setStrokeStyle('#94a3b8');

      const staveY = sizeMode === 'expanded' ? 36 : 16;

      measures.forEach((m, idx) => {
        const x = 6 + idx * measureWidth;
        const stave = new Stave(x, staveY, measureWidth);
        stave.setStyle({ strokeStyle: '#475569', fillStyle: '#e2e8f0' });

        if (idx === 0) {
          stave.addClef(clef);
          try {
            stave.addKeySignature(keyInfo.vexFlowKey);
          } catch {
            // fallback
          }
          stave.addTimeSignature(`${timeSignature.numerator}/${timeSignature.denominator}`);
        }
        stave.setContext(context).draw();

        for (const chItem of m.chords) {
          const chX =
            stave.getNoteStartX() +
            (chItem.beatOffset / (ticksPerBar / PPQ)) *
              Math.max(40, stave.getNoteEndX() - stave.getNoteStartX());
          context.save();
          context.setFont('sans-serif', 11, 'bold');
          context.setFillStyle(chItem.chord.isBorrowed ? '#e879f9' : '#38bdf8');
          context.fillText(formatChordSymbol(chItem.chord), chX, staveY + 6);
          context.restore();
        }

        const vfVoices: Voice[] = [];
        const allBeams: Beam[] = [];
        const allTies: StaveTie[] = [];

        m.voices.forEach((tokens, vIdx) => {
          const stemDir = m.voices.length > 1 ? (vIdx === 0 ? 1 : -1) : undefined;
          const staveNotes: StaveNote[] = [];

          tokens.forEach((tok) => {
            const keys = tok.isRest
              ? [clef === 'bass' ? 'd/3' : 'b/4']
              : tok.spellings.map((sp) => sp.vexKey);
            const note = new StaveNote({
              keys,
              duration: tok.vexDuration,
              clef,
              auto_stem: stemDir === undefined,
              stem_direction: stemDir,
            });

            if (tok.dots > 0) {
              for (let d = 0; d < tok.dots; d++) {
                Dot.buildAndAttach([note], { all: true });
              }
            }

            const noteColor = tok.isRest
              ? '#64748b'
              : vIdx === 0
                ? '#f8fafc'
                : '#7dd3fc';
            note.setStyle({ fillStyle: noteColor, strokeStyle: noteColor });
            staveNotes.push(note);
          });

          for (let i = 0; i < tokens.length - 1; i++) {
            if (
              !tokens[i].isRest &&
              !tokens[i + 1].isRest &&
              tokens[i].tieToNext &&
              tokens[i + 1].tieFromPrev
            ) {
              const minCount = Math.min(tokens[i].midis.length, tokens[i + 1].midis.length);
              const indices = Array.from({ length: minCount }, (_, k) => k);
              allTies.push(
                new StaveTie({
                  first_note: staveNotes[i],
                  last_note: staveNotes[i + 1],
                  first_indices: indices,
                  last_indices: indices,
                })
              );
            }
          }

          const voice = new Voice({
            num_beats: timeSignature.numerator,
            beat_value: timeSignature.denominator,
          }).setStrict(false);
          voice.addTickables(staveNotes);
          vfVoices.push(voice);

          try {
            const beams = Beam.generateBeams(staveNotes, {
              stem_direction: stemDir,
              beam_rests: false,
            });
            beams.forEach((b) =>
              b.setStyle({
                fillStyle: vIdx === 0 ? '#e2e8f0' : '#7dd3fc',
                strokeStyle: vIdx === 0 ? '#e2e8f0' : '#7dd3fc',
              })
            );
            allBeams.push(...beams);
          } catch {
            // fallback
          }
        });

        try {
          Accidental.applyAccidentals(vfVoices, keyInfo.vexFlowKey);
        } catch {
          // fallback
        }

        const availWidth = Math.max(40, stave.getNoteEndX() - stave.getNoteStartX() - 10);
        new Formatter().joinVoices(vfVoices).format(vfVoices, availWidth);

        vfVoices.forEach((v) => v.draw(context, stave));
        allBeams.forEach((b) => b.setContext(context).draw());
        allTies.forEach((t) => {
          t.setStyle({ strokeStyle: '#38bdf8', fillStyle: '#38bdf8' });
          t.setContext(context).draw();
        });
      });
    } catch (err) {
      console.error('VexFlow render error:', err);
    }
  }, [measures, clef, keyInfo, timeSignature, measureWidth, totalWidth, height, sizeMode, ticksPerBar]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    swipeRef.current = {
      startX: e.touches[0].clientX,
      startScrollLeft: scrollLeft,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const sw = swipeRef.current;
    if (!sw || e.touches.length !== 1) return;
    const dx = sw.startX - e.touches[0].clientX;
    onScrollLeftChange(Math.max(0, sw.startScrollLeft + dx), true);
  };

  const handleTouchEnd = () => {
    swipeRef.current = null;
  };

  const playheadX = 6 + (playheadTick / PPQ) * (measureWidth / (ticksPerBar / PPQ));

  const cycleMode = () => {
    if (sizeMode === 'collapsed') onChangeSizeMode('standard');
    else if (sizeMode === 'standard') onChangeSizeMode('expanded');
    else onChangeSizeMode('collapsed');
  };

  if (sizeMode === 'collapsed') {
    return (
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/95 px-2.5 py-1.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleMelodyMute}
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition active:scale-95 ${
              isMelodyMuted
                ? 'bg-rose-500/25 text-rose-300 ring-1 ring-rose-400/50'
                : 'bg-slate-800 text-emerald-300'
            }`}
          >
            {isMelodyMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            <span>{isMelodyMuted ? 'メロ消音' : 'メロディ'}</span>
          </button>
          <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400">
            <Music className="h-3.5 w-3.5 text-sky-400" />
            楽譜オフ
          </span>
        </div>
        <button
          type="button"
          onClick={() => onChangeSizeMode('standard')}
          className="flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-semibold text-sky-300 active:scale-95"
        >
          楽譜表示 <ChevronDown className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="relative flex border-b border-slate-800 bg-[#0d1526]">
      {/* Left Gutter: 1-tap Melody Mute + Score Height Toggle */}
      <div
        style={{ width: leftGutterWidth }}
        className="flex shrink-0 flex-col items-stretch justify-between border-r border-slate-800 bg-slate-900/95 p-1"
      >
        <button
          type="button"
          onClick={onToggleMelodyMute}
          className={`flex flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-[10px] font-bold transition active:scale-95 ${
            isMelodyMuted
              ? 'bg-rose-500/25 text-rose-300 ring-1 ring-rose-400/50'
              : 'bg-slate-800/80 text-emerald-300 hover:bg-slate-800'
          }`}
          title={isMelodyMuted ? 'メロディミュート解除' : 'メロディをミュート'}
        >
          {isMelodyMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          <span className="leading-none">{isMelodyMuted ? '消音' : 'メロ'}</span>
        </button>

        <button
          type="button"
          onClick={cycleMode}
          className="flex flex-col items-center rounded-lg bg-slate-800/90 py-1 text-[9px] font-semibold text-slate-300 active:scale-95"
          title="楽譜サイズ切替"
        >
          {sizeMode === 'expanded' ? (
            <>
              <ChevronUp className="h-3 w-3" />
              <span>隠す</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3 w-3" />
              <span>拡大</span>
            </>
          )}
        </button>
      </div>

      {/* Synchronized SVG Staff Viewport (horizontal touch swipe supported) */}
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className="relative flex-1 overflow-hidden touch-pan-y"
        style={{ height }}
      >
        <div
          style={{
            width: totalWidth,
            transform: `translateX(${-scrollLeft}px)`,
          }}
          className="relative h-full"
        >
          <div ref={svgContainerRef} className="h-full" />
          <div
            style={{ transform: `translateX(${playheadX}px)` }}
            className="pointer-events-none absolute inset-y-0 left-0 z-10 w-0.5 bg-amber-400/90 shadow-[0_0_8px_rgba(251,191,36,0.8)]"
          />
        </div>
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { KeySignatureSpec } from '../types/music';
import { getScalePitchClasses } from '../theory/scales';
import { audioEngine } from '../audio/audioEngine';

interface VirtualKeyboardProps {
  effectiveKey: KeySignatureSpec;
}

const WHITE_OFFSETS = [0, 2, 4, 5, 7, 9, 11];
const WHITE_LABELS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const BLACK_KEYS = [
  { offset: 1, posIndex: 0 }, // C#
  { offset: 3, posIndex: 1 }, // D#
  { offset: 6, posIndex: 3 }, // F#
  { offset: 8, posIndex: 4 }, // G#
  { offset: 10, posIndex: 5 }, // A#
];

export const VirtualKeyboard: React.FC<VirtualKeyboardProps> = ({ effectiveKey }) => {
  const [baseOctave, setBaseOctave] = useState(4); // C4..B5
  const scalePcs = useMemo(() => new Set(getScalePitchClasses(effectiveKey)), [effectiveKey]);

  const octaves = [baseOctave, baseOctave + 1];
  const totalWhiteKeys = octaves.length * 7;

  return (
    <div className="border-t border-slate-800 bg-slate-900 px-2 py-2">
      <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] text-slate-400">
        <span>試聴キーボード（青点＝スケール音）</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setBaseOctave((o) => Math.max(2, o - 1))}
            className="rounded bg-slate-800 p-1 text-slate-300 active:scale-95"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="font-mono text-xs text-slate-200">
            C{baseOctave} - B{baseOctave + 1}
          </span>
          <button
            type="button"
            onClick={() => setBaseOctave((o) => Math.min(6, o + 1))}
            className="rounded bg-slate-800 p-1 text-slate-300 active:scale-95"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="relative h-24 select-none overflow-hidden rounded-xl border border-slate-700 bg-slate-950">
        {/* White Keys */}
        <div className="flex h-full">
          {octaves.map((oct) =>
            WHITE_OFFSETS.map((semi, i) => {
              const midi = (oct + 1) * 12 + semi;
              const inScale = scalePcs.has(semi);
              return (
                <button
                  key={midi}
                  type="button"
                  onPointerDown={() => audioEngine.previewNote(midi, 100, 0.35)}
                  className="relative flex flex-1 flex-col items-center justify-end border-r border-slate-300 bg-slate-100 pb-1.5 text-[10px] font-semibold text-slate-600 last:border-r-0 active:bg-sky-300"
                >
                  {inScale && <span className="mb-1 h-1.5 w-1.5 rounded-full bg-sky-500" />}
                  <span className="text-[9px] tracking-tighter">
                    {WHITE_LABELS[i]}
                    {oct}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Black Keys */}
        {octaves.map((oct, octIdx) =>
          BLACK_KEYS.map((bk) => {
            const midi = (oct + 1) * 12 + bk.offset;
            const inScale = scalePcs.has(bk.offset);
            const leftPct = ((octIdx * 7 + bk.posIndex + 0.68) / totalWhiteKeys) * 100;
            const widthPct = (0.64 / totalWhiteKeys) * 100;
            return (
              <button
                key={midi}
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  audioEngine.previewNote(midi, 100, 0.35);
                }}
                style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                className="absolute top-0 z-10 flex h-[58%] flex-col items-center justify-end rounded-b-md border border-slate-700 bg-slate-900 pb-1.5 shadow-md active:bg-sky-500"
              >
                {inScale && <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};

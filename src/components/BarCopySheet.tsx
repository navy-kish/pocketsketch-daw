import React, { useMemo, useState } from 'react';
import {
  ClipboardPaste,
  Copy,
  Layers,
  Minus,
  Music,
  Plus,
  Repeat2,
  X,
} from 'lucide-react';
import { useProjectStore } from '../store/useProjectStore';
import { extractBarsSlice, type CopyTarget } from '../theory/barCopy';
import { PPQ, type Section, type TimeSignatureSpec } from '../types/music';

interface BarCopySheetProps {
  section: Section;
  timeSignature: TimeSignatureSpec;
  onClose: () => void;
  onApplied?: (destStartBar: number) => void;
}

const TARGET_OPTIONS: { id: CopyTarget; label: string; desc: string }[] = [
  { id: 'both', label: 'コード + メロディ', desc: '両方まとめてコピー' },
  { id: 'chords', label: 'コードのみ', desc: 'コード進行だけコピー' },
  { id: 'melody', label: 'メロディのみ', desc: 'メロディだけコピー' },
];

export const BarCopySheet: React.FC<BarCopySheetProps> = ({
  section,
  timeSignature,
  onClose,
  onApplied,
}) => {
  const {
    barClipboard,
    copyBarRange,
    pasteBarClipboard,
    repeatBarRangeImmediately,
  } = useProjectStore();

  const [target, setTarget] = useState<CopyTarget>('both');
  const [startBar, setStartBar] = useState<number>(1);
  const [endBar, setEndBar] = useState<number>(section.bars);
  const [rangePickStep, setRangePickStep] = useState<'start' | 'end'>('start');

  const [destBar, setDestBar] = useState<number>(Math.min(64, section.bars + 1));
  const [pasteTarget, setPasteTarget] = useState<CopyTarget>(barClipboard?.target ?? 'both');
  const [toast, setToast] = useState<string | null>(null);

  const previewSlice = useMemo(
    () => extractBarsSlice(section, startBar, endBar, target, timeSignature, PPQ),
    [section, startBar, endBar, target, timeSignature]
  );

  const safeStart = Math.min(startBar, endBar);
  const safeEnd = Math.max(startBar, endBar);

  const handleBarChipTap = (barNum: number) => {
    if (rangePickStep === 'start') {
      setStartBar(barNum);
      setEndBar(barNum);
      setRangePickStep('end');
    } else {
      if (barNum < startBar) {
        setEndBar(startBar);
        setStartBar(barNum);
      } else {
        setEndBar(barNum);
      }
      setRangePickStep('start');
    }
  };

  const handleCopyToClipboard = () => {
    const clip = copyBarRange(safeStart, safeEnd, target);
    if (clip) {
      setPasteTarget(clip.target);
      setDestBar(Math.min(64, safeEnd + 1));
      setToast(`${clip.sourceLabel} をコピーしました（別セクションにも貼れます）`);
    }
  };

  const handleRepeatAfter = () => {
    repeatBarRangeImmediately(safeStart, safeEnd, target);
    onApplied?.(safeEnd + 1);
    onClose();
  };

  const handlePaste = () => {
    if (!barClipboard) return;
    pasteBarClipboard(destBar, pasteTarget);
    onApplied?.(destBar);
    onClose();
  };

  const effectivePasteTargetOptions = useMemo(() => {
    if (!barClipboard) return [];
    if (barClipboard.target === 'both') return TARGET_OPTIONS;
    return TARGET_OPTIONS.filter((o) => o.id === barClipboard.target);
  }, [barClipboard]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-lg flex-col rounded-t-3xl border border-slate-700 bg-slate-900 shadow-2xl sm:rounded-3xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Copy className="h-5 w-5 text-sky-400" />
            <div>
              <h3 className="text-base font-bold text-white">小節コピー・貼り付け</h3>
              <p className="text-[11px] text-slate-400">
                コピー後は独立データになるため2回目も自由に編集できます
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* Step 1: Copy Target */}
          <div>
            <div className="mb-1.5 text-xs font-semibold text-slate-300">
              1. コピーする対象を選択
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {TARGET_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTarget(opt.id)}
                  className={`flex flex-col items-center rounded-xl border px-2 py-2.5 text-center transition active:scale-95 ${
                    target === opt.id
                      ? 'border-sky-400 bg-sky-500/20 text-white ring-1 ring-sky-400/60'
                      : 'border-slate-800 bg-slate-950/70 text-slate-400'
                  }`}
                >
                  {opt.id === 'both' ? (
                    <Layers className="mb-1 h-4 w-4 text-sky-300" />
                  ) : opt.id === 'chords' ? (
                    <span className="mb-1 text-xs font-black text-amber-300">Cmaj7</span>
                  ) : (
                    <Music className="mb-1 h-4 w-4 text-emerald-300" />
                  )}
                  <span className="text-[11px] font-bold leading-tight">{opt.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Step 2: Select Bar Range */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-300">
                2. コピーする小節を選択（{section.name}）
              </span>
              <button
                type="button"
                onClick={() => {
                  setStartBar(1);
                  setEndBar(section.bars);
                  setRangePickStep('start');
                }}
                className="rounded-md bg-slate-800 px-2 py-1 text-[10px] font-semibold text-sky-300 active:scale-95"
              >
                全{section.bars}小節を選択
              </button>
            </div>

            <p className="mt-1 text-[10px] text-slate-400">
              {rangePickStep === 'start'
                ? '開始小節をタップしてください'
                : `開始: ${startBar}小節目 → 終了小節をタップしてください`}
            </p>

            {/* Tap-to-select bar chips */}
            <div className="mt-2 grid grid-cols-4 gap-1.5 sm:grid-cols-8">
              {Array.from({ length: section.bars }).map((_, idx) => {
                const barNum = idx + 1;
                const inRange = barNum >= safeStart && barNum <= safeEnd;
                const isEdge = barNum === safeStart || barNum === safeEnd;
                return (
                  <button
                    key={barNum}
                    type="button"
                    onClick={() => handleBarChipTap(barNum)}
                    className={`h-9 rounded-lg text-xs font-bold transition active:scale-95 ${
                      isEdge
                        ? 'bg-sky-500 text-slate-950 shadow'
                        : inRange
                          ? 'bg-sky-500/30 text-sky-100 ring-1 ring-sky-400/50'
                          : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {barNum}
                  </button>
                );
              })}
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900/90 px-3 py-2 text-[11px]">
              <span className="font-bold text-white">
                選択: {safeStart === safeEnd ? `${safeStart}小節目` : `${safeStart}〜${safeEnd}小節`}
                （{previewSlice.barsCount}小節分）
              </span>
              <span className="text-slate-300">
                コード {previewSlice.chords.length}個 / メロディ {previewSlice.melodyNotes.length}音
              </span>
            </div>

            {/* Action buttons for selected range */}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleRepeatAfter}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-400 py-2.5 text-xs font-bold text-slate-950 shadow shadow-emerald-500/20 active:scale-95"
              >
                <Repeat2 className="h-4 w-4" />
                直後({safeEnd + 1}小節〜)へ複製
              </button>
              <button
                type="button"
                onClick={handleCopyToClipboard}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-sky-400/60 bg-sky-500/20 py-2.5 text-xs font-bold text-sky-100 active:scale-95"
              >
                <Copy className="h-3.5 w-3.5" />
                クリップボードにコピー
              </button>
            </div>
          </div>

          {toast && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/50 px-3 py-2 text-xs text-emerald-200">
              {toast}
            </div>
          )}

          {/* Step 3: Paste from Clipboard (supports cross-section paste!) */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                <ClipboardPaste className="h-4 w-4 text-amber-300" />
                クリップボードから貼り付け
              </span>
              {barClipboard && (
                <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-amber-300">
                  保持中: {barClipboard.sourceLabel}
                </span>
              )}
            </div>

            {!barClipboard ? (
              <p className="mt-2 text-xs text-slate-500">
                まだコピーされていません。上で小節を選んで「クリップボードにコピー」を押すと、別の小節や別セクションへ貼り付けられます。
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-400">貼り付け先（{section.name}）</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={destBar <= 1}
                      onClick={() => setDestBar((b) => Math.max(1, b - 1))}
                      className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-slate-200 disabled:opacity-30"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="min-w-[82px] text-center font-bold text-white">
                      {destBar}小節目〜
                    </span>
                    <button
                      type="button"
                      disabled={destBar >= 64}
                      onClick={() => setDestBar((b) => Math.min(64, b + 1))}
                      className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-slate-200 disabled:opacity-30"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {effectivePasteTargetOptions.length > 1 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">貼り付け対象:</span>
                    <div className="flex gap-1">
                      {effectivePasteTargetOptions.map((o) => (
                        <button
                          key={o.id}
                          type="button"
                          onClick={() => setPasteTarget(o.id)}
                          className={`rounded-lg px-2 py-1 text-[11px] font-semibold ${
                            pasteTarget === o.id
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          {o.id === 'both' ? '両方' : o.id === 'chords' ? 'コードのみ' : 'メロディのみ'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <p className="text-[10px] text-slate-400">
                  ※ 小節数が足りない場合は自動で拡張されます。選択しなかったパート（例：コードのみ貼り付け時のメロディ）は消えません。
                </p>

                <button
                  type="button"
                  onClick={handlePaste}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-slate-950 shadow active:scale-95"
                >
                  <ClipboardPaste className="h-4 w-4" />
                  {destBar}小節目〜に貼り付ける（{barClipboard.barsCount}小節分）
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

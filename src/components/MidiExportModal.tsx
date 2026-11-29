import React, { useState } from 'react';
import { CheckCircle2, Download, FileAudio, Share2, X } from 'lucide-react';
import type { MidiExportOptions } from '../types/music';
import { useProjectStore } from '../store/useProjectStore';
import { exportProjectMidi } from '../midi/exportService';

interface MidiExportModalProps {
  onClose: () => void;
}

export const MidiExportModal: React.FC<MidiExportModalProps> = ({ onClose }) => {
  const project = useProjectStore((s) => s.getCurrentProject());
  const activeSection = useProjectStore((s) => s.getActiveSection());

  const [options, setOptions] = useState<MidiExportOptions>({
    mode: 'format1_combined',
    scope: 'all_sections',
    chordRhythm: 'follow_style',
    useVoiceLeading: true,
    addBassNote: true,
    includeMarkers: true,
    includeChordText: true,
  });

  const [busy, setBusy] = useState(false);
  const [resultMsg, setResultMsg] = useState<string | null>(null);

  if (!project) return null;

  const canShareFiles =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleExport = async (preferShare: boolean) => {
    setBusy(true);
    setResultMsg(null);
    try {
      const res = await exportProjectMidi(project, options, activeSection?.id, preferShare);
      setResultMsg(
        `${res.status === 'shared' ? '共有シートを開きました' : 'ダウンロードしました'}: ${res.filenames.join(', ')}`
      );
    } catch (err) {
      setResultMsg(`出力エラー: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-lg flex-col rounded-t-3xl border border-slate-700 bg-slate-900 shadow-2xl sm:rounded-3xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <FileAudio className="h-5 w-5 text-sky-400" />
            <h3 className="text-base font-bold text-white">MIDI エクスポート（Logic 連携）</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Output Mode */}
          <div>
            <div className="mb-2 text-xs font-semibold text-slate-300">出力形式（パート分離）</div>
            <div className="space-y-2">
              {[
                {
                  id: 'format1_combined',
                  title: '2トラック結合 1ファイル（SMF Format 1）',
                  badge: 'Logic Pro 推奨',
                  desc: 'Logic へドロップ一発で Chords / Melody の2トラック＋セクションマーカーへ自動展開',
                },
                {
                  id: 'split_zip',
                  title: 'コード＆メロディ 個別ファイル分割出力',
                  badge: '2ファイル',
                  desc: '_chords.mid と _melody.mid を完全に別ファイルとして書き出し（PCはZIP、iOSは2ファイル共有）',
                },
                {
                  id: 'chords_only',
                  title: 'コード進行のみ (.mid)',
                  badge: null,
                  desc: 'コードトラック単体をエクスポート',
                },
                {
                  id: 'melody_only',
                  title: 'メロディのみ (.mid)',
                  badge: null,
                  desc: 'メロディトラック単体をエクスポート',
                },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() =>
                    setOptions((o) => ({ ...o, mode: m.id as MidiExportOptions['mode'] }))
                  }
                  className={`flex w-full flex-col rounded-xl border p-3 text-left transition ${
                    options.mode === m.id
                      ? 'border-sky-400 bg-sky-500/15'
                      : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-white">{m.title}</span>
                    {m.badge && (
                      <span className="rounded bg-sky-500/25 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                        {m.badge}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-400">{m.desc}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Scope */}
          <div>
            <div className="mb-1.5 text-xs font-semibold text-slate-300">書き出し範囲</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setOptions((o) => ({ ...o, scope: 'all_sections' }))}
                className={`rounded-xl border py-2 text-xs font-semibold ${
                  options.scope === 'all_sections'
                    ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                    : 'border-slate-800 bg-slate-950 text-slate-400'
                }`}
              >
                曲全体（全{project.sections.length}セクション）
              </button>
              <button
                type="button"
                onClick={() => setOptions((o) => ({ ...o, scope: 'active_section' }))}
                className={`rounded-xl border py-2 text-xs font-semibold ${
                  options.scope === 'active_section'
                    ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                    : 'border-slate-800 bg-slate-950 text-slate-400'
                }`}
              >
                選択セクションのみ（{activeSection?.name}）
              </button>
            </div>
          </div>

          {/* Options */}
          <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-300">コードMIDIの刻み方</span>
              <select
                value={options.chordRhythm}
                onChange={(e) =>
                  setOptions((o) => ({
                    ...o,
                    chordRhythm: e.target.value as MidiExportOptions['chordRhythm'],
                  }))
                }
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-white"
              >
                <option value="follow_style">伴奏パターンを反映</option>
                <option value="block">白玉（全音符ロングトーン）</option>
              </select>
            </div>

            <label className="flex items-center justify-between text-slate-300">
              <span>自動ボイスリーディングを反映</span>
              <input
                type="checkbox"
                checked={options.useVoiceLeading}
                onChange={(e) =>
                  setOptions((o) => ({ ...o, useVoiceLeading: e.target.checked }))
                }
                className="h-4 w-4 accent-sky-500"
              />
            </label>

            <label className="flex items-center justify-between text-slate-300">
              <span>コードに低音ベース（ルート/オンコード）を付加</span>
              <input
                type="checkbox"
                checked={options.addBassNote}
                onChange={(e) => setOptions((o) => ({ ...o, addBassNote: e.target.checked }))}
                className="h-4 w-4 accent-sky-500"
              />
            </label>

            <label className="flex items-center justify-between text-slate-300">
              <span>セクション名を Logic マーカーとして埋め込む</span>
              <input
                type="checkbox"
                checked={options.includeMarkers}
                onChange={(e) =>
                  setOptions((o) => ({ ...o, includeMarkers: e.target.checked }))
                }
                className="h-4 w-4 accent-sky-500"
              />
            </label>

            <label className="flex items-center justify-between text-slate-300">
              <span>コードネームをテキストイベントとして埋め込む</span>
              <input
                type="checkbox"
                checked={options.includeChordText}
                onChange={(e) =>
                  setOptions((o) => ({ ...o, includeChordText: e.target.checked }))
                }
                className="h-4 w-4 accent-sky-500"
              />
            </label>
          </div>

          {resultMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/50 px-3 py-2 text-xs text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>{resultMsg}</span>
            </div>
          )}
        </div>

        {/* Footer Buttons */}
        <div className="flex gap-2 border-t border-slate-800 p-4">
          {canShareFiles && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handleExport(true)}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-500 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-sky-500/20 active:scale-95 disabled:opacity-50"
            >
              <Share2 className="h-4 w-4" />
              AirDrop / 共有
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => handleExport(false)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-3 text-sm font-bold active:scale-95 disabled:opacity-50 ${
              canShareFiles
                ? 'border border-slate-700 bg-slate-800 text-white'
                : 'bg-sky-500 text-slate-950 shadow-lg shadow-sky-500/20'
            }`}
          >
            <Download className="h-4 w-4" />
            MIDI 保存
          </button>
        </div>
      </div>
    </div>
  );
};

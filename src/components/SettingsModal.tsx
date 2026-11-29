import React, { useRef } from 'react';
import { Sliders, Volume2, VolumeX, X } from 'lucide-react';
import { useProjectStore } from '../store/useProjectStore';
import {
  ROOT_NOTES,
  type AccompanimentStyle,
  type ChordInstrument,
  type MelodyInstrument,
  type RootNote,
  type ScaleId,
  type TimeSignatureSpec,
  type VoicingMode,
} from '../types/music';
import { SCALE_DEFINITIONS } from '../theory/scales';

interface SettingsModalProps {
  onClose: () => void;
}

const TIME_SIGS: { label: string; value: TimeSignatureSpec }[] = [
  { label: '4/4', value: { numerator: 4, denominator: 4 } },
  { label: '3/4', value: { numerator: 3, denominator: 4 } },
  { label: '6/8', value: { numerator: 6, denominator: 8 } },
  { label: '2/4', value: { numerator: 2, denominator: 4 } },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({ onClose }) => {
  const project = useProjectStore((s) => s.getCurrentProject());
  const { updateProjectMeta, updateTrackSettings } = useProjectStore();
  const tapTimesRef = useRef<number[]>([]);

  if (!project) return null;

  const handleTapTempo = () => {
    const now = performance.now();
    const list = tapTimesRef.current.filter((t) => now - t < 2500);
    list.push(now);
    tapTimesRef.current = list.slice(-5);
    if (list.length >= 2) {
      let sum = 0;
      for (let i = 1; i < list.length; i++) sum += list[i] - list[i - 1];
      const avgMs = sum / (list.length - 1);
      const nextBpm = Math.max(40, Math.min(240, Math.round(60000 / avgMs)));
      updateProjectMeta({ bpm: nextBpm });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-3xl border border-slate-700 bg-slate-900 shadow-2xl sm:rounded-3xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Sliders className="h-5 w-5 text-sky-400" />
            <h3 className="text-base font-bold text-white">曲設定・音源ミキサー</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Song Metadata */}
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs text-slate-400">曲タイトル</label>
              <input
                type="text"
                value={project.title}
                onChange={(e) => updateProjectMeta({ title: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-slate-400">デフォルトキー</label>
                <select
                  value={project.defaultKey.root}
                  onChange={(e) =>
                    updateProjectMeta({
                      defaultKey: { ...project.defaultKey, root: e.target.value as RootNote },
                    })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                >
                  {ROOT_NOTES.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">スケール</label>
                <select
                  value={project.defaultKey.scale}
                  onChange={(e) =>
                    updateProjectMeta({
                      defaultKey: { ...project.defaultKey, scale: e.target.value as ScaleId },
                    })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                >
                  {SCALE_DEFINITIONS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.jaName} ({s.name})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="mb-1 flex items-center justify-between text-xs text-slate-400">
                  <span>BPM: {project.bpm}</span>
                  <button
                    type="button"
                    onClick={handleTapTempo}
                    className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-sky-300 active:scale-95"
                  >
                    タップテンポ
                  </button>
                </div>
                <input
                  type="range"
                  min={50}
                  max={210}
                  value={project.bpm}
                  onChange={(e) => updateProjectMeta({ bpm: Number(e.target.value) })}
                  className="w-full accent-sky-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-slate-400">拍子</label>
                <select
                  value={`${project.timeSignature.numerator}/${project.timeSignature.denominator}`}
                  onChange={(e) => {
                    const found = TIME_SIGS.find((t) => t.label === e.target.value);
                    if (found) updateProjectMeta({ timeSignature: found.value });
                  }}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                >
                  {TIME_SIGS.map((t) => (
                    <option key={t.label} value={t.label}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Chord Track Settings */}
          <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950/60 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-sky-300">コードトラック</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    updateTrackSettings((t) => {
                      t.chord.muted = !t.chord.muted;
                    })
                  }
                  className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                    project.tracks.chord.muted
                      ? 'bg-rose-500 text-white'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  M
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateTrackSettings((t) => {
                      t.chord.solo = !t.chord.solo;
                    })
                  }
                  className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                    project.tracks.chord.solo
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  S
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">音色</label>
                <select
                  value={project.tracks.chord.instrument}
                  onChange={(e) =>
                    updateTrackSettings((t) => {
                      t.chord.instrument = e.target.value as ChordInstrument;
                    })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white"
                >
                  <option value="electric_piano">Electric Piano</option>
                  <option value="piano">Grand Piano</option>
                  <option value="acoustic_guitar">Acoustic Guitar</option>
                  <option value="warm_pad">Warm Pad</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">伴奏スタイル</label>
                <select
                  value={project.tracks.chord.accompanimentStyle}
                  onChange={(e) =>
                    updateTrackSettings((t) => {
                      t.chord.accompanimentStyle = e.target.value as AccompanimentStyle;
                    })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white"
                >
                  <option value="block">白玉（Block）</option>
                  <option value="pop_rhythm">ポップス伴奏</option>
                  <option value="four_beat">4つ打ち（4-Beat）</option>
                  <option value="arp_up">アルペジオ（上昇）</option>
                  <option value="arp_down">アルペジオ（下降）</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] text-slate-400">ボイシング</span>
              <select
                value={project.tracks.chord.voicingMode}
                onChange={(e) =>
                  updateTrackSettings((t) => {
                    t.chord.voicingMode = e.target.value as VoicingMode;
                  })
                }
                className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-white"
              >
                <option value="auto_voice_leading">自動ボイスリーディング</option>
                <option value="closed">クローズド</option>
                <option value="open">オープン</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              {project.tracks.chord.muted ? (
                <VolumeX className="h-4 w-4 text-slate-500" />
              ) : (
                <Volume2 className="h-4 w-4 text-sky-400" />
              )}
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={project.tracks.chord.volume}
                onChange={(e) =>
                  updateTrackSettings((t) => {
                    t.chord.volume = Number(e.target.value);
                  })
                }
                className="flex-1 accent-sky-500"
              />
            </div>
          </div>

          {/* Melody Track Settings */}
          <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950/60 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-emerald-300">メロディトラック</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    updateTrackSettings((t) => {
                      t.melody.muted = !t.melody.muted;
                    })
                  }
                  className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                    project.tracks.melody.muted
                      ? 'bg-rose-500 text-white'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  M
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateTrackSettings((t) => {
                      t.melody.solo = !t.melody.solo;
                    })
                  }
                  className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                    project.tracks.melody.solo
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  S
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-slate-400">音色</label>
              <select
                value={project.tracks.melody.instrument}
                onChange={(e) =>
                  updateTrackSettings((t) => {
                    t.melody.instrument = e.target.value as MelodyInstrument;
                  })
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white"
              >
                <option value="piano">Grand Piano</option>
                <option value="electric_piano">Electric Piano</option>
                <option value="synth_lead">Synth Lead</option>
                <option value="flute">Flute</option>
                <option value="bell">Bell / Music Box</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              {project.tracks.melody.muted ? (
                <VolumeX className="h-4 w-4 text-slate-500" />
              ) : (
                <Volume2 className="h-4 w-4 text-emerald-400" />
              )}
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={project.tracks.melody.volume}
                onChange={(e) =>
                  updateTrackSettings((t) => {
                    t.melody.volume = Number(e.target.value);
                  })
                }
                className="flex-1 accent-emerald-500"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

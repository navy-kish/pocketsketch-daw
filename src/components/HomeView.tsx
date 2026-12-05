import React, { useRef, useState } from 'react';
import {
  Cloud,
  CloudOff,
  Copy,
  Download,
  Music2,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  ChevronRight,
  Clock,
} from 'lucide-react';
import { useProjectStore } from '../store/useProjectStore';
import {
  ROOT_NOTES,
  type RootNote,
  type ScaleId,
  type SongProject,
  type TimeSignatureSpec,
} from '../types/music';
import { SCALE_DEFINITIONS, SCALE_MAP } from '../theory/scales';

const TIME_SIGS: { label: string; value: TimeSignatureSpec }[] = [
  { label: '4/4', value: { numerator: 4, denominator: 4 } },
  { label: '3/4', value: { numerator: 3, denominator: 4 } },
  { label: '6/8', value: { numerator: 6, denominator: 8 } },
  { label: '2/4', value: { numerator: 2, denominator: 4 } },
];

export const HomeView: React.FC = () => {
  const {
    projects,
    driveSync,
    openProject,
    createProject,
    duplicateProject,
    deleteProject,
    importProjectJson,
    syncNowWithDrive,
  } = useProjectStore();
  const [showNewModal, setShowNewModal] = useState(false);
  const [title, setTitle] = useState('');
  const [root, setRoot] = useState<RootNote>('C');
  const [scale, setScale] = useState<ScaleId>('major');
  const [bpm, setBpm] = useState(118);
  const [tsIdx, setTsIdx] = useState(0);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await createProject({
      title: title || '新しいスケッチ',
      bpm: Math.max(40, Math.min(240, bpm)),
      timeSignature: TIME_SIGS[tsIdx].value,
      defaultKey: { root, scale },
    });
    setShowNewModal(false);
    setTitle('');
  };

  const handleExportJson = (proj: SongProject, e: React.MouseEvent) => {
    e.stopPropagation();
    const blob = new Blob([JSON.stringify(proj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${proj.title.replace(/\s+/g, '_')}.pocketsketch.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      await importProjectJson(text);
      setImportError(null);
    } catch (err) {
      setImportError((err as Error).message || 'JSONの読み込みに失敗しました');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="flex h-full flex-col bg-slate-950 text-slate-100 safe-top safe-bottom">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-slate-800/80 bg-slate-900/80 px-4 py-3.5 backdrop-blur">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-indigo-500 shadow-lg shadow-sky-500/20">
            <Music2 className="h-5 w-5 text-white" />
          </div>
          <div>
            <h1 className="text-base font-bold tracking-tight text-white">PocketSketch DAW</h1>
            <p className="text-[11px] text-slate-400">出先で作曲 → Logic へ MIDI 出力</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-2 text-xs font-medium text-slate-200 active:scale-95"
            title="JSONプロジェクトを読み込む"
          >
            <Upload className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">読込</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => setShowNewModal(true)}
            className="flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 shadow-lg shadow-sky-500/25 active:scale-95"
          >
            <Plus className="h-4 w-4" />
            新規作成
          </button>
        </div>
      </header>

      {importError && (
        <div className="mx-4 mt-3 rounded-lg border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
          {importError}
        </div>
      )}

      {/* Project List */}
      <main className="flex-1 overflow-y-auto px-4 py-4">
        <div className="mx-auto max-w-2xl space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              スケッチ一覧 ({projects.length})
            </h2>
            <div className="flex items-center gap-2">
              {driveSync.online ? (
                <span className="flex items-center gap-1 text-[11px] text-emerald-400">
                  <Cloud className="h-3.5 w-3.5" />
                  {driveSync.syncing
                    ? 'Googleドライブへ保存中...'
                    : driveSync.lastDriveSyncAt
                      ? `Googleドライブ保存済 (${new Date(driveSync.lastDriveSyncAt).toLocaleTimeString('ja-JP', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })})`
                      : 'Googleドライブ自動保存 ON'}
                </span>
              ) : (
                <span className="flex items-center gap-1 text-[11px] text-amber-300">
                  <CloudOff className="h-3.5 w-3.5" /> オフライン（端末自動保存）
                </span>
              )}
              <button
                type="button"
                disabled={driveSync.syncing}
                onClick={() => syncNowWithDrive()}
                className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-semibold text-sky-300 active:scale-95 disabled:opacity-50"
                title="今すぐGoogleドライブへ同期"
              >
                <RefreshCw className={`h-3 w-3 ${driveSync.syncing ? 'animate-spin' : ''}`} />
                同期
              </button>
            </div>
          </div>

          {driveSync.lastDriveError && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-[11px] text-amber-200">
              Googleドライブ同期エラー: {driveSync.lastDriveError}
            </div>
          )}

          {projects.map((proj) => {
            const totalBars = proj.sections.reduce((sum, s) => sum + s.bars, 0);
            const scaleDef = SCALE_MAP[proj.defaultKey.scale];
            return (
              <div
                key={proj.id}
                onClick={() => openProject(proj.id)}
                className="group cursor-pointer rounded-2xl border border-slate-800 bg-slate-900/90 p-4 transition hover:border-sky-500/50 hover:bg-slate-900 active:scale-[0.99]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate text-base font-bold text-white">{proj.title}</h3>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-500 group-hover:text-sky-400" />
                    </div>
                    {proj.memo && (
                      <p className="mt-0.5 truncate text-xs text-slate-400">{proj.memo}</p>
                    )}
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="rounded-md bg-sky-500/15 px-2 py-0.5 font-medium text-sky-300">
                        {proj.defaultKey.root.replace('b', '♭').replace('#', '♯')} {scaleDef.jaName}
                      </span>
                      <span className="rounded-md bg-slate-800 px-2 py-0.5 text-slate-300">
                        {proj.bpm} BPM
                      </span>
                      <span className="rounded-md bg-slate-800 px-2 py-0.5 text-slate-300">
                        {proj.timeSignature.numerator}/{proj.timeSignature.denominator}
                      </span>
                      <span className="rounded-md bg-slate-800 px-2 py-0.5 text-slate-300">
                        {proj.sections.length}セクション / {totalBars}小節
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {proj.sections.map((sec) => (
                        <span
                          key={sec.id}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-slate-200"
                          style={{ backgroundColor: `${sec.color}28`, border: `1px solid ${sec.color}55` }}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: sec.color }}
                          />
                          {sec.name}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1.5">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => handleExportJson(proj, e)}
                        className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                        title="JSONバックアップ"
                      >
                        <Download className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          duplicateProject(proj.id);
                        }}
                        className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                        title="複製"
                      >
                        <Copy className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (window.confirm(`「${proj.title}」を削除しますか？`)) {
                            deleteProject(proj.id);
                          }
                        }}
                        className="rounded-lg p-2 text-slate-400 hover:bg-rose-950/70 hover:text-rose-400"
                        title="削除"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <span className="flex items-center gap-1 text-[10px] text-slate-500">
                      <Clock className="h-3 w-3" />
                      {new Date(proj.updatedAt).toLocaleDateString('ja-JP', {
                        month: 'numeric',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </main>

      {/* New Project Modal */}
      {showNewModal && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
          onClick={() => setShowNewModal(false)}
        >
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl border border-slate-700/80 bg-slate-900 p-5 shadow-2xl sm:rounded-3xl"
          >
            <h2 className="text-lg font-bold text-white">新規スケッチ作成</h2>
            <div className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">曲タイトル</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="例：帰りの電車サビ案"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-sky-500"
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-400">キー（ルート）</label>
                  <select
                    value={root}
                    onChange={(e) => setRoot(e.target.value as RootNote)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-sky-500"
                  >
                    {ROOT_NOTES.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-400">スケール</label>
                  <select
                    value={scale}
                    onChange={(e) => setScale(e.target.value as ScaleId)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-sky-500"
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
                  <label className="mb-1 block text-xs font-medium text-slate-400">テンポ (BPM)</label>
                  <input
                    type="number"
                    min={40}
                    max={240}
                    value={bpm}
                    onChange={(e) => setBpm(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-400">拍子</label>
                  <select
                    value={tsIdx}
                    onChange={(e) => setTsIdx(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-sky-500"
                  >
                    {TIME_SIGS.map((t, i) => (
                      <option key={t.label} value={i}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="rounded-xl px-4 py-2.5 text-sm font-medium text-slate-400 hover:bg-slate-800"
              >
                キャンセル
              </button>
              <button
                type="submit"
                className="rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-sky-500/20 active:scale-95"
              >
                作曲をはじめる
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

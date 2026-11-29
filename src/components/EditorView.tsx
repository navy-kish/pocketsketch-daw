import React, { useEffect, useState } from 'react';
import {
  Bell,
  ChevronLeft,
  CopyPlus,
  Download,
  Eraser,
  Keyboard,
  Magnet,
  MousePointer2,
  Pencil,
  Play,
  Redo2,
  Repeat,
  Sliders,
  Square,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useProjectStore } from '../store/useProjectStore';
import { audioEngine } from '../audio/audioEngine';
import { SCALE_MAP } from '../theory/scales';
import type { ChordEvent, GridTicks } from '../types/music';
import { SectionBar } from './SectionBar';
import { ChordTrack } from './ChordTrack';
import { ScoreView, type ScoreSizeMode } from './ScoreView';
import { PianoRoll } from './PianoRoll';
import { ChordPickerSheet } from './ChordPickerSheet';
import { MidiExportModal } from './MidiExportModal';
import { SettingsModal } from './SettingsModal';
import { VirtualKeyboard } from './VirtualKeyboard';

const LEFT_GUTTER_WIDTH = 52;

const GRID_OPTIONS: { label: string; value: GridTicks }[] = [
  { label: '1/4', value: 480 },
  { label: '1/8', value: 240 },
  { label: '1/16', value: 120 },
  { label: '1/8T', value: 160 },
  { label: 'Free', value: 30 },
];

export const EditorView: React.FC = () => {
  const project = useProjectStore((s) => s.getCurrentProject());
  const activeSection = useProjectStore((s) => s.getActiveSection());
  const effectiveKey = useProjectStore((s) => s.getEffectiveKey());

  const {
    past,
    future,
    tool,
    gridTicks,
    scaleSnap,
    selectedNoteIds,
    playScope,
    loopEnabled,
    metronomeEnabled,
    isPlaying,
    playheadTick,
    closeProject,
    undo,
    redo,
    setTool,
    setGridTicks,
    setScaleSnap,
    setPlayScope,
    setLoopEnabled,
    setMetronomeEnabled,
    setPlaybackState,
    setPlayheadTick,
    setActiveSection,
    deleteNotes,
    transposeSelectedNotes,
    duplicateSelectedNotesWithOffset,
    setSelectedNotesVelocity,
  } = useProjectStore();

  const [pxPerQuarter, setPxPerQuarter] = useState(56);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [scoreSize, setScoreSize] = useState<ScoreSizeMode>('standard');
  const [showKeyboard, setShowKeyboard] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [chordPickerTarget, setChordPickerTarget] = useState<{
    startTick: number;
    existingChord?: ChordEvent;
  } | null>(null);

  // Stop audio cleanly on unmount
  useEffect(() => {
    return () => {
      audioEngine.stop();
    };
  }, []);

  // Keyboard shortcuts for desktop testing (Space play/stop, Cmd/Ctrl+Z undo, Delete)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        const ids = useProjectStore.getState().selectedNoteIds;
        if (ids.length > 0) {
          e.preventDefault();
          deleteNotes(ids);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!project || !activeSection) return null;

  const togglePlay = async () => {
    if (useProjectStore.getState().isPlaying) {
      audioEngine.stop();
      setPlaybackState(false);
      return;
    }

    const st = useProjectStore.getState();
    setPlaybackState(true);
    await audioEngine.startPlayback({
      getProject: () => useProjectStore.getState().getCurrentProject(),
      activeSectionId: st.activeSectionId,
      scope: st.playScope,
      loop: st.loopEnabled,
      metronome: st.metronomeEnabled,
      startTickInSection: st.playheadTick,
      onPlayhead: (secId, tick) => {
        const cur = useProjectStore.getState();
        if (cur.activeSectionId !== secId) {
          setActiveSection(secId);
        }
        setPlayheadTick(tick);
      },
      onStopped: () => {
        setPlaybackState(false, 0);
      },
    });
  };

  const handleStopAndRewind = () => {
    audioEngine.stop();
    setPlaybackState(false, 0);
  };

  const handleBack = () => {
    audioEngine.stop();
    closeProject();
  };

  const selectedNotes = activeSection.melodyNotes.filter((n) => selectedNoteIds.includes(n.id));
  const avgSelectedVelocity =
    selectedNotes.length > 0
      ? Math.round(selectedNotes.reduce((s, n) => s + n.velocity, 0) / selectedNotes.length)
      : 96;

  return (
    <div className="flex h-full flex-col bg-slate-950 text-slate-100 safe-top safe-bottom">
      {/* Row 1: Top Header */}
      <header className="flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-2.5 py-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={handleBack}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-slate-200 active:scale-95"
            title="プロジェクト一覧へ戻る"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-xs font-bold text-white sm:text-sm">{project.title}</h1>
            <button
              type="button"
              onClick={() => setShowSettingsModal(true)}
              className="flex items-center gap-1.5 text-[10px] text-sky-300"
            >
              <span>
                {effectiveKey.root.replace('b', '♭').replace('#', '♯')}{' '}
                {SCALE_MAP[effectiveKey.scale].jaName}
              </span>
              <span className="text-slate-500">•</span>
              <span>{project.bpm} BPM</span>
              <span className="text-slate-500">•</span>
              <span>
                {project.timeSignature.numerator}/{project.timeSignature.denominator}
              </span>
            </button>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowSettingsModal(true)}
            className="flex h-8 items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 text-xs font-medium text-slate-200 active:scale-95"
            title="曲設定・音源ミキサー"
          >
            <Sliders className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">音源/設定</span>
          </button>
          <button
            type="button"
            onClick={() => setShowExportModal(true)}
            className="flex h-8 items-center gap-1 rounded-lg bg-sky-500 px-2.5 text-xs font-bold text-slate-950 shadow shadow-sky-500/20 active:scale-95"
          >
            <Download className="h-3.5 w-3.5" />
            <span>MIDI出力</span>
          </button>
        </div>
      </header>

      {/* Row 2: Transport Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/80 px-2.5 py-1.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={togglePlay}
            className={`flex h-8 w-10 items-center justify-center rounded-lg font-bold transition active:scale-95 ${
              isPlaying
                ? 'bg-amber-400 text-slate-950'
                : 'bg-emerald-500 text-slate-950'
            }`}
            title="再生 / 一時停止"
          >
            {isPlaying ? <Square className="h-3.5 w-3.5 fill-current" /> : <Play className="h-4 w-4 fill-current" />}
          </button>

          <button
            type="button"
            onClick={handleStopAndRewind}
            className="h-8 rounded-lg bg-slate-800 px-2 text-[11px] font-semibold text-slate-300 active:scale-95"
            title="先頭へ戻る"
          >
            頭出し
          </button>

          <button
            type="button"
            onClick={() => setPlayScope(playScope === 'section' ? 'all' : 'section')}
            className={`h-8 rounded-lg border px-2 text-[11px] font-semibold ${
              playScope === 'all'
                ? 'border-indigo-400/60 bg-indigo-500/20 text-indigo-200'
                : 'border-slate-700 bg-slate-800 text-slate-300'
            }`}
            title="セクション再生 / 全曲通し再生を切替"
          >
            {playScope === 'all' ? '全曲' : '区間'}
          </button>

          <button
            type="button"
            onClick={() => setLoopEnabled(!loopEnabled)}
            className={`flex h-8 w-8 items-center justify-center rounded-lg ${
              loopEnabled ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/50' : 'bg-slate-800 text-slate-500'
            }`}
            title="ループ再生"
          >
            <Repeat className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setMetronomeEnabled(!metronomeEnabled)}
            className={`flex h-8 w-8 items-center justify-center rounded-lg ${
              metronomeEnabled
                ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/50'
                : 'bg-slate-800 text-slate-500'
            }`}
            title="メトロノーム"
          >
            <Bell className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Right: Undo/Redo & Zoom */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={past.length === 0}
            onClick={undo}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-slate-200 disabled:opacity-30"
            title="元に戻す (Undo)"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={future.length === 0}
            onClick={redo}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-slate-200 disabled:opacity-30"
            title="やり直す (Redo)"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setPxPerQuarter((p) => Math.max(36, p - 12))}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-slate-300"
            title="横縮小"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setPxPerQuarter((p) => Math.min(112, p + 12))}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-slate-300"
            title="横拡大"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Row 3: Section Bar */}
      <SectionBar />

      {/* Row 4: Bar Ruler + Chord Track */}
      <ChordTrack
        section={activeSection}
        timeSignature={project.timeSignature}
        pxPerQuarter={pxPerQuarter}
        leftGutterWidth={LEFT_GUTTER_WIDTH}
        scrollLeft={scrollLeft}
        playheadTick={playheadTick}
        onSelectSlot={(startTick, existingChord) =>
          setChordPickerTarget({ startTick, existingChord })
        }
        onSeekPlayhead={(tick) => setPlayheadTick(tick)}
      />

      {/* Row 5: Real-Time Synchronized VexFlow Sheet Music View */}
      <ScoreView
        section={activeSection}
        timeSignature={project.timeSignature}
        effectiveKey={effectiveKey}
        pxPerQuarter={pxPerQuarter}
        leftGutterWidth={LEFT_GUTTER_WIDTH}
        scrollLeft={scrollLeft}
        playheadTick={playheadTick}
        sizeMode={scoreSize}
        onChangeSizeMode={setScoreSize}
      />

      {/* Row 6: Logic-Style Polyphonic Canvas Piano Roll */}
      <PianoRoll
        section={activeSection}
        timeSignature={project.timeSignature}
        effectiveKey={effectiveKey}
        pxPerQuarter={pxPerQuarter}
        leftGutterWidth={LEFT_GUTTER_WIDTH}
        scrollLeft={scrollLeft}
        onScrollLeftChange={setScrollLeft}
        playheadTick={playheadTick}
      />

      {/* Contextual Selection Action Bar (shown when notes are selected) */}
      {selectedNotes.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-emerald-500/30 bg-emerald-950/50 px-3 py-1.5 text-[11px]">
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-emerald-300">{selectedNotes.length}音選択中</span>
            <button
              type="button"
              onClick={() => transposeSelectedNotes(12)}
              className="rounded bg-slate-800 px-2 py-1 font-semibold text-slate-200"
            >
              +1Oct
            </button>
            <button
              type="button"
              onClick={() => transposeSelectedNotes(-12)}
              className="rounded bg-slate-800 px-2 py-1 font-semibold text-slate-200"
            >
              -1Oct
            </button>
            <button
              type="button"
              onClick={() => duplicateSelectedNotesWithOffset(0, 4)}
              className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 font-semibold text-sky-300"
              title="長3度上にハモリを複製"
            >
              <CopyPlus className="h-3 w-3" /> ハモリ(+3度)
            </button>
            <button
              type="button"
              onClick={() => duplicateSelectedNotesWithOffset(480, 0)}
              className="rounded bg-slate-800 px-2 py-1 font-semibold text-slate-200"
            >
              複製
            </button>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1 text-slate-300">
              <span>強さ:{avgSelectedVelocity}</span>
              <input
                type="range"
                min={20}
                max={127}
                value={avgSelectedVelocity}
                onChange={(e) => setSelectedNotesVelocity(Number(e.target.value))}
                className="w-20 accent-emerald-400"
              />
            </label>
            <button
              type="button"
              onClick={() => deleteNotes(selectedNoteIds)}
              className="flex items-center gap-1 rounded bg-rose-600/80 px-2 py-1 font-semibold text-white"
            >
              <Trash2 className="h-3 w-3" /> 削除
            </button>
          </div>
        </div>
      )}

      {/* Optional Collapsible Virtual Keyboard */}
      {showKeyboard && <VirtualKeyboard effectiveKey={effectiveKey} />}

      {/* Bottom Toolbar */}
      <footer className="flex items-center justify-between gap-2 border-t border-slate-800 bg-slate-900 px-2.5 py-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTool('pencil')}
            className={`flex h-9 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold ${
              tool === 'pencil'
                ? 'bg-sky-500 text-slate-950'
                : 'bg-slate-800 text-slate-300'
            }`}
          >
            <Pencil className="h-3.5 w-3.5" />
            <span>入力</span>
          </button>
          <button
            type="button"
            onClick={() => setTool('select')}
            className={`flex h-9 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold ${
              tool === 'select'
                ? 'bg-emerald-400 text-slate-950'
                : 'bg-slate-800 text-slate-300'
            }`}
          >
            <MousePointer2 className="h-3.5 w-3.5" />
            <span>選択</span>
          </button>
          <button
            type="button"
            onClick={() => setTool('eraser')}
            className={`flex h-9 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold ${
              tool === 'eraser'
                ? 'bg-rose-500 text-white'
                : 'bg-slate-800 text-slate-300'
            }`}
          >
            <Eraser className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">消す</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Grid Snap Selector */}
          <select
            value={gridTicks}
            onChange={(e) => setGridTicks(Number(e.target.value) as GridTicks)}
            className="h-9 rounded-xl border border-slate-700 bg-slate-800 px-2 text-xs font-semibold text-slate-200"
            title="グリッド分解能"
          >
            {GRID_OPTIONS.map((g) => (
              <option key={g.label} value={g.value}>
                Grid {g.label}
              </option>
            ))}
          </select>

          {/* Scale Snap Toggle */}
          <button
            type="button"
            onClick={() => setScaleSnap(!scaleSnap)}
            className={`flex h-9 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold ${
              scaleSnap
                ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/60'
                : 'bg-slate-800 text-slate-400'
            }`}
            title="スケール音へ自動スナップ（OFFで借用音・経過音を自由配置）"
          >
            <Magnet className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">スケール吸着</span>
          </button>

          {/* Virtual Keyboard Toggle */}
          <button
            type="button"
            onClick={() => setShowKeyboard((v) => !v)}
            className={`flex h-9 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold ${
              showKeyboard
                ? 'bg-indigo-500 text-white'
                : 'bg-slate-800 text-slate-300'
            }`}
            title="試聴キーボード表示"
          >
            <Keyboard className="h-4 w-4" />
          </button>
        </div>
      </footer>

      {/* Modals */}
      {chordPickerTarget && (
        <ChordPickerSheet
          startTick={chordPickerTarget.startTick}
          existingChord={chordPickerTarget.existingChord}
          effectiveKey={effectiveKey}
          timeSignature={project.timeSignature}
          sectionBars={activeSection.bars}
          onClose={() => setChordPickerTarget(null)}
        />
      )}

      {showExportModal && <MidiExportModal onClose={() => setShowExportModal(false)} />}
      {showSettingsModal && <SettingsModal onClose={() => setShowSettingsModal(false)} />}
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  ChevronLeft,
  ChevronRight,
  Copy,
  CopyPlus,
  Download,
  Eraser,
  Hand,
  Keyboard,
  Link2,
  ListFilter,
  Magnet,
  MousePointer2,
  Pencil,
  Play,
  Redo2,
  Repeat,
  SkipBack,
  Sliders,
  SlidersHorizontal,
  Square,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { useProjectStore } from '../store/useProjectStore';
import { audioEngine } from '../audio/audioEngine';
import { SCALE_MAP } from '../theory/scales';
import { PPQ, getTicksPerBar, type ChordEvent, type GridTicks } from '../types/music';
import { SectionBar } from './SectionBar';
import { ChordTrack } from './ChordTrack';
import { ScoreView, type ScoreSizeMode } from './ScoreView';
import { PianoRoll } from './PianoRoll';
import { BottomPlayheadBar } from './BottomPlayheadBar';
import { ChordPickerSheet } from './ChordPickerSheet';
import { BarCopySheet } from './BarCopySheet';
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

const QUICK_DURATIONS: { label: string; ticks: number }[] = [
  { label: '1/16', ticks: PPQ / 4 },
  { label: '1/8', ticks: PPQ / 2 },
  { label: '1/4', ticks: PPQ },
  { label: '1/2', ticks: PPQ * 2 },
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
    scaleFold,
    scrollMovesPlayhead,
    selectedNoteIds,
    playScope,
    loopEnabled,
    metronomeEnabled,
    isPlaying,
    playheadTick,
    barClipboard,
    closeProject,
    undo,
    redo,
    updateTrackSettings,
    setTool,
    setGridTicks,
    setScaleSnap,
    setScaleFold,
    setScrollMovesPlayhead,
    setPlayScope,
    setLoopEnabled,
    setMetronomeEnabled,
    setPlaybackState,
    setPlayheadTick,
    setActiveSection,
    deleteNotes,
    selectFollowingNotes,
    selectPrecedingNotes,
    invertNoteSelection,
    selectAllNotes,
    clearNoteSelection,
    shiftSelectedNotesTime,
    transposeSelectedNotes,
    duplicateSelectedNotesWithOffset,
    setSelectedNotesVelocity,
    setSelectedNotesDuration,
  } = useProjectStore();

  const [pxPerQuarter, setPxPerQuarter] = useState(58);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [scoreSize, setScoreSize] = useState<ScoreSizeMode>('standard');
  const [activePanel, setActivePanel] = useState<'none' | 'tools' | 'playback'>('none');
  const [selectionTab, setSelectionTab] = useState<'move' | 'style'>('move');
  const [showKeyboard, setShowKeyboard] = useState(false);
  const [showBarCopySheet, setShowBarCopySheet] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [chordPickerTarget, setChordPickerTarget] = useState<{
    startTick: number;
    existingChord?: ChordEvent;
  } | null>(null);

  const wasPlayingBeforeScrubRef = useRef(false);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden && audioEngine.isPlaying()) {
        audioEngine.stop();
        setPlaybackState(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      audioEngine.stop();
    };
  }, [setPlaybackState]);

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

  const ticksPerBar = getTicksPerBar(project.timeSignature, PPQ);
  const totalSectionTicks = activeSection.bars * ticksPerBar;
  const isChordMuted = project.tracks.chord.muted;
  const isMelodyMuted = project.tracks.melody.muted;

  const toggleChordMute = () => {
    updateTrackSettings((t) => {
      t.chord.muted = !t.chord.muted;
    });
  };

  const toggleMelodyMute = () => {
    updateTrackSettings((t) => {
      t.melody.muted = !t.melody.muted;
    });
  };

  const startPlaybackFrom = async (startTick: number) => {
    const st = useProjectStore.getState();
    const safeStart = startTick >= totalSectionTicks - 10 ? 0 : Math.max(0, startTick);
    setPlaybackState(true, safeStart);
    try {
      await audioEngine.startPlayback({
        getProject: () => useProjectStore.getState().getCurrentProject(),
        activeSectionId: st.activeSectionId,
        scope: st.playScope,
        loop: st.loopEnabled,
        metronome: st.metronomeEnabled,
        startTickInSection: safeStart,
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
    } catch (err) {
      console.error('Playback start failed:', err);
      audioEngine.stop();
      setPlaybackState(false);
    }
  };

  const togglePlay = async () => {
    const st = useProjectStore.getState();
    if (st.isPlaying || audioEngine.isPlaying()) {
      audioEngine.stop();
      setPlaybackState(false);
      return;
    }
    await startPlaybackFrom(st.playheadTick);
  };

  const handleRewindToStart = () => {
    const wasPlaying = useProjectStore.getState().isPlaying || audioEngine.isPlaying();
    audioEngine.stop();
    setScrollLeft(0);
    if (wasPlaying) {
      startPlaybackFrom(0);
    } else {
      setPlaybackState(false, 0);
    }
  };

  const handleSeekPlayhead = (tick: number, commit = false) => {
    const currentlyPlaying = useProjectStore.getState().isPlaying;
    if (!commit) {
      if (currentlyPlaying) {
        wasPlayingBeforeScrubRef.current = true;
        audioEngine.stop();
        setPlaybackState(false, tick);
      } else {
        setPlayheadTick(tick);
      }
      return;
    }

    setPlayheadTick(tick);
    if (wasPlayingBeforeScrubRef.current) {
      wasPlayingBeforeScrubRef.current = false;
      startPlaybackFrom(tick);
    }
  };

  const handleStepBar = (deltaBars: -1 | 1) => {
    const cur = useProjectStore.getState().playheadTick;
    const currentBarStart = Math.floor(cur / ticksPerBar) * ticksPerBar;
    let targetTick: number;
    if (deltaBars < 0 && cur > currentBarStart + PPQ * 0.25) {
      targetTick = currentBarStart;
    } else {
      targetTick = Math.max(
        0,
        Math.min(Math.max(0, totalSectionTicks - ticksPerBar), currentBarStart + deltaBars * ticksPerBar)
      );
    }

    const wasPlaying = useProjectStore.getState().isPlaying;
    setPlayheadTick(targetTick);

    const targetX = (targetTick / PPQ) * pxPerQuarter;
    setScrollLeft(Math.max(0, targetX - 16));

    if (wasPlaying) {
      startPlaybackFrom(targetTick);
    }
  };

  const handleScrollLeftChange = (nextScrollLeft: number, isUserScroll = false) => {
    const clampedScroll = Math.max(0, nextScrollLeft);
    setScrollLeft(clampedScroll);

    const st = useProjectStore.getState();
    if (isUserScroll && st.scrollMovesPlayhead && !st.isPlaying) {
      const rawTick = (clampedScroll / pxPerQuarter) * PPQ;
      const snapped = Math.max(
        0,
        Math.min(Math.max(0, totalSectionTicks - PPQ), Math.round(rawTick / PPQ) * PPQ)
      );
      if (snapped !== st.playheadTick) {
        setPlayheadTick(snapped);
      }
    }
  };

  const handleJumpScrollToPlayhead = () => {
    const px = (useProjectStore.getState().playheadTick / PPQ) * pxPerQuarter;
    setScrollLeft(Math.max(0, px - 24));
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
  const firstSelectedDur = selectedNotes[0]?.durationTick;
  const currentGridLabel = GRID_OPTIONS.find((g) => g.value === gridTicks)?.label ?? '1/8';
  const nudgeStepTicks = gridTicks <= 30 ? 120 : gridTicks;
  const nudgeStepLabel = gridTicks <= 30 ? '1/16' : currentGridLabel;

  const hasSpecialToolActive =
    tool === 'select' || tool === 'eraser' || scaleFold || showKeyboard;
  const hasPlaybackNotice =
    isChordMuted || isMelodyMuted || metronomeEnabled || scrollMovesPlayhead || playScope === 'all';

  return (
    <div className="relative flex h-full flex-col bg-slate-950 text-slate-100 safe-top safe-bottom">
      {/* Row 1: Clean Top Header */}
      <header className="flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={handleBack}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-slate-200 active:scale-95"
            title="プロジェクト一覧へ戻る"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => setShowSettingsModal(true)}
            className="min-w-0 text-left"
          >
            <h1 className="truncate text-xs font-bold leading-tight text-white sm:text-sm">
              {project.title}
            </h1>
            <div className="flex items-center gap-1.5 text-[10px] text-sky-300">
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
            </div>
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowBarCopySheet(true)}
            className="relative flex h-9 items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-2.5 text-xs font-semibold text-slate-200 active:scale-95"
            title="小節コピー・貼り付け"
          >
            <Copy className="h-3.5 w-3.5 text-sky-300" />
            <span>小節</span>
            {barClipboard && <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />}
          </button>
          <button
            type="button"
            onClick={() => setShowSettingsModal(true)}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-200 active:scale-95"
            title="曲設定・音源ミキサー"
          >
            <Sliders className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowExportModal(true)}
            className="flex h-9 items-center gap-1 rounded-xl bg-sky-500 px-3 text-xs font-bold text-slate-950 shadow shadow-sky-500/20 active:scale-95"
          >
            <Download className="h-3.5 w-3.5" />
            <span>MIDI</span>
          </button>
        </div>
      </header>

      {/* Row 2: Section Bar */}
      <SectionBar />

      {/* Row 3: Slim Bar Ruler + 1/8-Bar Chord Track (with 1-tap Chord Mute) */}
      <ChordTrack
        section={activeSection}
        timeSignature={project.timeSignature}
        pxPerQuarter={pxPerQuarter}
        leftGutterWidth={LEFT_GUTTER_WIDTH}
        scrollLeft={scrollLeft}
        onScrollLeftChange={handleScrollLeftChange}
        playheadTick={playheadTick}
        onSelectSlot={(startTick, existingChord) =>
          setChordPickerTarget({ startTick, existingChord })
        }
        onSeekPlayhead={handleSeekPlayhead}
        isMuted={isChordMuted}
        onToggleMute={toggleChordMute}
      />

      {/* Row 4: Real-Time Synchronized VexFlow Sheet Music View (with 1-tap Melody Mute) */}
      <ScoreView
        section={activeSection}
        timeSignature={project.timeSignature}
        effectiveKey={effectiveKey}
        pxPerQuarter={pxPerQuarter}
        leftGutterWidth={LEFT_GUTTER_WIDTH}
        scrollLeft={scrollLeft}
        onScrollLeftChange={handleScrollLeftChange}
        playheadTick={playheadTick}
        sizeMode={scoreSize}
        onChangeSizeMode={setScoreSize}
        isMelodyMuted={isMelodyMuted}
        onToggleMelodyMute={toggleMelodyMute}
      />

      {/* Row 5: Maximized Piano Roll */}
      <PianoRoll
        section={activeSection}
        timeSignature={project.timeSignature}
        effectiveKey={effectiveKey}
        pxPerQuarter={pxPerQuarter}
        onZoomChange={setPxPerQuarter}
        leftGutterWidth={LEFT_GUTTER_WIDTH}
        scrollLeft={scrollLeft}
        onScrollLeftChange={handleScrollLeftChange}
        playheadTick={playheadTick}
        isPlaying={isPlaying}
        isMuted={isMelodyMuted}
      />

      {/* Row 6: Bottom Playhead Scrub Bar */}
      <BottomPlayheadBar
        section={activeSection}
        timeSignature={project.timeSignature}
        pxPerQuarter={pxPerQuarter}
        leftGutterWidth={LEFT_GUTTER_WIDTH}
        scrollLeft={scrollLeft}
        onScrollLeftChange={handleScrollLeftChange}
        playheadTick={playheadTick}
        onSeekPlayhead={handleSeekPlayhead}
        onJumpScrollToPlayhead={handleJumpScrollToPlayhead}
      />

      {/* Contextual Selection Quick Bar (2-tab large-button bar when notes are selected) */}
      {selectedNotes.length > 0 && activePanel === 'none' && (
        <div className="space-y-2 border-t border-emerald-500/40 bg-slate-900/95 px-2.5 py-2 text-xs shadow-[0_-6px_20px_rgba(0,0,0,0.45)] backdrop-blur">
          {/* Header Row: count, mode tabs, deselect, delete */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              <span className="rounded-lg bg-emerald-500/20 px-2 py-1 text-[11px] font-extrabold text-emerald-300">
                {selectedNotes.length}音
              </span>
              <div className="flex rounded-lg bg-slate-800 p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setSelectionTab('move')}
                  className={`rounded-md px-2.5 py-1 transition ${
                    selectionTab === 'move'
                      ? 'bg-emerald-400 text-slate-950'
                      : 'text-slate-300'
                  }`}
                >
                  選択・移動
                </button>
                <button
                  type="button"
                  onClick={() => setSelectionTab('style')}
                  className={`rounded-md px-2.5 py-1 transition ${
                    selectionTab === 'style'
                      ? 'bg-emerald-400 text-slate-950'
                      : 'text-slate-300'
                  }`}
                >
                  長さ・音
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={clearNoteSelection}
                className="flex h-8 items-center gap-0.5 rounded-lg bg-slate-800 px-2.5 text-[11px] font-bold text-slate-200 active:scale-95"
                title="選択をすべて解除（非選択）"
              >
                <X className="h-3.5 w-3.5" />
                <span>解除</span>
              </button>
              <button
                type="button"
                onClick={() => deleteNotes(selectedNoteIds)}
                className="flex h-8 items-center gap-1 rounded-lg bg-rose-600 px-2.5 text-[11px] font-bold text-white active:scale-95"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>削除</span>
              </button>
            </div>
          </div>

          {selectionTab === 'move' ? (
            <div className="space-y-1.5">
              {/* Row 1: Range Selection Actions */}
              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={selectPrecedingNotes}
                  className="flex h-10 items-center justify-center gap-0.5 rounded-xl bg-sky-500/20 text-xs font-bold text-sky-200 ring-1 ring-sky-400/50 active:scale-95"
                  title="選択中ノートの位置以前をすべて選択"
                >
                  <ChevronLeft className="h-4 w-4 -ml-0.5" />
                  <span>以前</span>
                </button>
                <button
                  type="button"
                  onClick={selectFollowingNotes}
                  className="flex h-10 items-center justify-center gap-0.5 rounded-xl bg-sky-500/20 text-xs font-bold text-sky-200 ring-1 ring-sky-400/50 active:scale-95"
                  title="選択中ノートの位置以降をすべて選択"
                >
                  <span>以降</span>
                  <ChevronRight className="h-4 w-4 -mr-0.5" />
                </button>
                <button
                  type="button"
                  onClick={invertNoteSelection}
                  className="flex h-10 items-center justify-center rounded-xl bg-slate-800 text-xs font-bold text-amber-200 active:scale-95"
                  title="選択中と非選択を入れ替える"
                >
                  反転
                </button>
                <button
                  type="button"
                  onClick={selectAllNotes}
                  className="flex h-10 items-center justify-center rounded-xl bg-slate-800 text-xs font-bold text-slate-200 active:scale-95"
                  title="セクション内の全ノートを選択"
                >
                  全選択
                </button>
              </div>

              {/* Row 2: Batch Time & Pitch Nudge Buttons */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => shiftSelectedNotesTime(-nudgeStepTicks)}
                  className="flex h-10 flex-[1.2] items-center justify-center gap-0.5 rounded-xl bg-emerald-500/20 text-xs font-bold text-emerald-200 ring-1 ring-emerald-400/40 active:scale-95"
                  title={`選択ノートを ${nudgeStepLabel} 前にずらす`}
                >
                  <ChevronLeft className="h-4 w-4 -mr-0.5" />
                  <span>{nudgeStepLabel}</span>
                </button>
                <button
                  type="button"
                  onClick={() => shiftSelectedNotesTime(nudgeStepTicks)}
                  className="flex h-10 flex-[1.2] items-center justify-center gap-0.5 rounded-xl bg-emerald-500/20 text-xs font-bold text-emerald-200 ring-1 ring-emerald-400/40 active:scale-95"
                  title={`選択ノートを ${nudgeStepLabel} 後ろにずらす`}
                >
                  <span>{nudgeStepLabel}</span>
                  <ChevronRight className="h-4 w-4 -ml-0.5" />
                </button>
                <button
                  type="button"
                  onClick={() => transposeSelectedNotes(-1)}
                  className="flex h-10 flex-1 items-center justify-center rounded-xl bg-slate-800 text-xs font-bold text-slate-100 active:scale-95"
                  title="半音下げる"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                  <span>半</span>
                </button>
                <button
                  type="button"
                  onClick={() => transposeSelectedNotes(1)}
                  className="flex h-10 flex-1 items-center justify-center rounded-xl bg-slate-800 text-xs font-bold text-slate-100 active:scale-95"
                  title="半音上げる"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                  <span>半</span>
                </button>
                <button
                  type="button"
                  onClick={() => transposeSelectedNotes(-12)}
                  className="flex h-10 flex-1 items-center justify-center rounded-xl bg-slate-800 text-[11px] font-bold text-slate-200 active:scale-95"
                  title="1オクターブ下げる"
                >
                  -Oct
                </button>
                <button
                  type="button"
                  onClick={() => transposeSelectedNotes(12)}
                  className="flex h-10 flex-1 items-center justify-center rounded-xl bg-slate-800 text-[11px] font-bold text-slate-200 active:scale-95"
                  title="1オクターブ上げる"
                >
                  +Oct
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              {/* Row 1: One-tap durations */}
              <div className="grid grid-cols-4 gap-1.5">
                {QUICK_DURATIONS.map((d) => (
                  <button
                    key={d.label}
                    type="button"
                    onClick={() => setSelectedNotesDuration(d.ticks)}
                    className={`h-10 rounded-xl text-xs font-bold active:scale-95 ${
                      firstSelectedDur === d.ticks
                        ? 'bg-emerald-400 text-slate-950'
                        : 'bg-slate-800 text-slate-200'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>

              {/* Row 2: Harmony, Duplicate & Velocity */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => duplicateSelectedNotesWithOffset(0, 4)}
                    className="flex h-10 items-center gap-1 rounded-xl bg-slate-800 px-3 text-xs font-bold text-sky-300 active:scale-95"
                  >
                    <CopyPlus className="h-3.5 w-3.5" /> +3度ハモリ
                  </button>
                  <button
                    type="button"
                    onClick={() => duplicateSelectedNotesWithOffset(480, 0)}
                    className="flex h-10 items-center rounded-xl bg-slate-800 px-3 text-xs font-bold text-slate-200 active:scale-95"
                  >
                    複製
                  </button>
                </div>
                <label className="flex flex-1 items-center justify-end gap-1.5 text-slate-300">
                  <span className="text-[11px] font-semibold">強:{avgSelectedVelocity}</span>
                  <input
                    type="range"
                    min={20}
                    max={127}
                    value={avgSelectedVelocity}
                    onChange={(e) => setSelectedNotesVelocity(Number(e.target.value))}
                    className="w-24 accent-emerald-400"
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Optional Collapsible Virtual Keyboard */}
      {showKeyboard && <VirtualKeyboard effectiveKey={effectiveKey} />}

      {/* Backdrop for floating dock panels */}
      {activePanel !== 'none' && (
        <div
          onClick={() => setActivePanel('none')}
          className="fixed inset-0 z-30 bg-black/45"
        />
      )}

      {/* Bottom Tiered Thumb Dock: Only 5 Large (44px) Buttons per Row! */}
      <footer className="relative z-40 border-t border-slate-800 bg-slate-900/95 px-2 pt-2 pb-2.5 shadow-[0_-6px_20px_rgba(0,0,0,0.45)]">
        {/* Floating Overlay Panels anchored directly above the dock (zero layout shift!) */}
        {activePanel !== 'none' && (
          <div className="absolute right-0 bottom-full left-0 z-40 rounded-t-2xl border-t border-slate-700 bg-slate-900 px-3.5 pt-3 pb-3.5 shadow-[0_-12px_32px_rgba(0,0,0,0.75)]">
            {activePanel === 'tools' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-200">編集ツール・スケール設定</span>
                  <button
                    type="button"
                    onClick={() => setActivePanel('none')}
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-800"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* All 4 Modes (large 44px buttons) */}
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { id: 'pan' as const, label: '移動', icon: Hand, activeCls: 'bg-amber-400 text-slate-950' },
                    { id: 'pencil' as const, label: '入力', icon: Pencil, activeCls: 'bg-sky-500 text-slate-950' },
                    { id: 'select' as const, label: '選択', icon: MousePointer2, activeCls: 'bg-emerald-400 text-slate-950' },
                    { id: 'eraser' as const, label: '消す', icon: Eraser, activeCls: 'bg-rose-500 text-white' },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setTool(item.id);
                          setActivePanel('none');
                        }}
                        className={`flex h-11 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition active:scale-95 ${
                          tool === item.id ? item.activeCls : 'bg-slate-800 text-slate-200'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Grid Resolution */}
                <div>
                  <div className="mb-1.5 text-[11px] font-medium text-slate-400">グリッド分解能</div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {GRID_OPTIONS.map((g) => (
                      <button
                        key={g.label}
                        type="button"
                        onClick={() => setGridTicks(g.value)}
                        className={`h-10 rounded-xl text-xs font-bold transition active:scale-95 ${
                          gridTicks === g.value
                            ? 'bg-sky-500 text-slate-950'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Scale & Utility Toggles */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setScaleSnap(!scaleSnap)}
                    className={`flex h-11 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition active:scale-95 ${
                      scaleSnap
                        ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/70'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    <Magnet className="h-4 w-4" />
                    <span>スケール制限 {scaleSnap ? 'ON' : 'OFF'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setScaleFold(!scaleFold)}
                    className={`flex h-11 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition active:scale-95 ${
                      scaleFold
                        ? 'bg-fuchsia-500/30 text-fuchsia-200 ring-1 ring-fuchsia-400/70'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    <ListFilter className="h-4 w-4" />
                    <span>スケール絞込 {scaleFold ? 'ON' : 'OFF'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowKeyboard((v) => !v);
                      setActivePanel('none');
                    }}
                    className={`flex h-11 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition active:scale-95 ${
                      showKeyboard
                        ? 'bg-indigo-500 text-white'
                        : 'bg-slate-800 text-slate-200'
                    }`}
                  >
                    <Keyboard className="h-4 w-4" />
                    <span>試聴鍵盤 {showKeyboard ? 'ON' : 'OFF'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActivePanel('none');
                      setShowBarCopySheet(true);
                    }}
                    className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-slate-800 text-xs font-bold text-amber-200 active:scale-95"
                  >
                    <Copy className="h-4 w-4" />
                    <span>小節コピー・貼付</span>
                  </button>
                </div>
              </div>
            )}

            {activePanel === 'playback' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-200">再生設定・ミュート</span>
                  <button
                    type="button"
                    onClick={() => setActivePanel('none')}
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-800"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Big Track Mute Buttons */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={toggleChordMute}
                    className={`flex h-12 items-center justify-center gap-2 rounded-xl text-sm font-bold transition active:scale-95 ${
                      isChordMuted
                        ? 'bg-rose-500/30 text-rose-200 ring-1 ring-rose-400'
                        : 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-500/40'
                    }`}
                  >
                    {isChordMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
                    <span>コード {isChordMuted ? 'ミュート中' : 'ON'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={toggleMelodyMute}
                    className={`flex h-12 items-center justify-center gap-2 rounded-xl text-sm font-bold transition active:scale-95 ${
                      isMelodyMuted
                        ? 'bg-rose-500/30 text-rose-200 ring-1 ring-rose-400'
                        : 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-500/40'
                    }`}
                  >
                    {isMelodyMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
                    <span>メロディ {isMelodyMuted ? 'ミュート中' : 'ON'}</span>
                  </button>
                </div>

                {/* Playback Options */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPlayScope(playScope === 'section' ? 'all' : 'section')}
                    className={`flex h-11 items-center justify-center rounded-xl text-xs font-bold transition active:scale-95 ${
                      playScope === 'all'
                        ? 'bg-indigo-500/30 text-indigo-200 ring-1 ring-indigo-400/70'
                        : 'bg-slate-800 text-slate-200'
                    }`}
                  >
                    再生範囲: {playScope === 'all' ? '全曲通し' : 'この区間のみ'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setLoopEnabled(!loopEnabled)}
                    className={`flex h-11 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition active:scale-95 ${
                      loopEnabled
                        ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/60'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    <Repeat className="h-4 w-4" />
                    <span>ループ {loopEnabled ? 'ON' : 'OFF'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMetronomeEnabled(!metronomeEnabled)}
                    className={`flex h-11 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition active:scale-95 ${
                      metronomeEnabled
                        ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/70'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    <Bell className="h-4 w-4" />
                    <span>メトロノーム {metronomeEnabled ? 'ON' : 'OFF'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const next = !scrollMovesPlayhead;
                      setScrollMovesPlayhead(next);
                      if (next && !isPlaying) {
                        const rawTick = (scrollLeft / pxPerQuarter) * PPQ;
                        const snapped = Math.max(
                          0,
                          Math.min(Math.max(0, totalSectionTicks - PPQ), Math.round(rawTick / PPQ) * PPQ)
                        );
                        setPlayheadTick(snapped);
                      }
                    }}
                    className={`flex h-11 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition active:scale-95 ${
                      scrollMovesPlayhead
                        ? 'bg-amber-400/25 text-amber-200 ring-1 ring-amber-400/70'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    <Link2 className="h-4 w-4" />
                    <span>スクロール連動 {scrollMovesPlayhead ? 'ON' : 'OFF'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {/* Dock Row 1: Primary Editing & History (5 spacious 44px buttons) */}
        <div className="flex items-center gap-1.5 pb-1.5">
          <button
            type="button"
            onClick={() => setTool('pan')}
            className={`flex h-11 flex-1 items-center justify-center gap-1 rounded-xl text-xs font-bold transition active:scale-95 ${
              tool === 'pan' ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-200'
            }`}
          >
            <Hand className="h-4 w-4" />
            <span>移動</span>
          </button>

          <button
            type="button"
            onClick={() => setTool('pencil')}
            className={`flex h-11 flex-1 items-center justify-center gap-1 rounded-xl text-xs font-bold transition active:scale-95 ${
              tool === 'pencil' ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-200'
            }`}
          >
            <Pencil className="h-4 w-4" />
            <span>入力</span>
          </button>

          <button
            type="button"
            disabled={past.length === 0}
            onClick={undo}
            className="flex h-11 flex-1 items-center justify-center gap-1 rounded-xl bg-slate-800 text-xs font-bold text-slate-100 active:scale-95 disabled:opacity-30"
            title="元に戻す (Undo)"
          >
            <Undo2 className="h-4 w-4" />
            <span>戻す</span>
          </button>

          <button
            type="button"
            disabled={future.length === 0}
            onClick={redo}
            className="flex h-11 flex-[0.85] items-center justify-center rounded-xl bg-slate-800 text-slate-100 active:scale-95 disabled:opacity-30"
            title="やり直す (Redo)"
          >
            <Redo2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setActivePanel((p) => (p === 'tools' ? 'none' : 'tools'))}
            className={`relative flex h-11 flex-[1.2] flex-col items-center justify-center rounded-xl text-[11px] font-bold transition active:scale-95 ${
              activePanel === 'tools'
                ? 'bg-sky-500 text-slate-950'
                : hasSpecialToolActive
                  ? 'bg-fuchsia-500/25 text-fuchsia-100 ring-1 ring-fuchsia-400/60'
                  : 'bg-slate-800 text-slate-200'
            }`}
          >
            <div className="flex items-center gap-1">
              <Wrench className="h-3.5 w-3.5" />
              <span>ツール</span>
            </div>
            <span className="text-[9px] font-medium opacity-80">
              {tool === 'select'
                ? '選択中'
                : tool === 'eraser'
                  ? '消去中'
                  : `${currentGridLabel}${scaleFold ? '・絞' : ''}`}
            </span>
          </button>
        </div>

        {/* Dock Row 2 (Bottom-most): Primary Transport (5 spacious 44px buttons, Play at bottom-right) */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActivePanel((p) => (p === 'playback' ? 'none' : 'playback'))}
            className={`relative flex h-11 flex-1 flex-col items-center justify-center rounded-xl text-[11px] font-bold transition active:scale-95 ${
              activePanel === 'playback'
                ? 'bg-sky-500 text-slate-950'
                : hasPlaybackNotice
                  ? 'bg-slate-800 text-amber-200 ring-1 ring-amber-400/50'
                  : 'bg-slate-800 text-slate-200'
            }`}
            title="再生設定・ミュート・メトロノーム"
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span className="text-[9px] leading-tight">
              {isChordMuted || isMelodyMuted ? '消音あり' : '再生設定'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleRewindToStart}
            className="flex h-11 flex-1 items-center justify-center rounded-xl bg-slate-800 text-slate-100 active:scale-95"
            title="先頭に戻る（頭出し）"
          >
            <SkipBack className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => handleStepBar(-1)}
            className="flex h-11 flex-1 items-center justify-center gap-0.5 rounded-xl bg-slate-800 text-xs font-bold text-slate-100 active:scale-95"
            title="1小節戻る"
          >
            <ChevronLeft className="h-4 w-4 -mr-1" />
            <span>1小節</span>
          </button>

          <button
            type="button"
            onClick={() => handleStepBar(1)}
            className="flex h-11 flex-1 items-center justify-center gap-0.5 rounded-xl bg-slate-800 text-xs font-bold text-slate-100 active:scale-95"
            title="1小節進む"
          >
            <span>1小節</span>
            <ChevronRight className="h-4 w-4 -ml-1" />
          </button>

          <button
            type="button"
            onClick={togglePlay}
            className={`flex h-11 flex-[1.35] items-center justify-center gap-1.5 rounded-xl text-sm font-extrabold shadow-lg transition active:scale-95 ${
              isPlaying
                ? 'bg-amber-400 text-slate-950 shadow-amber-500/25'
                : 'bg-emerald-500 text-slate-950 shadow-emerald-500/25'
            }`}
            title="再生 / 停止"
          >
            {isPlaying ? (
              <>
                <Square className="h-4 w-4 fill-current" />
                <span>停止</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4 fill-current" />
                <span>再生</span>
              </>
            )}
          </button>
        </div>
      </footer>

      {/* Modals */}
      {chordPickerTarget && (
        <ChordPickerSheet
          startTick={chordPickerTarget.startTick}
          existingChord={chordPickerTarget.existingChord}
          sectionChords={activeSection.chords}
          effectiveKey={effectiveKey}
          timeSignature={project.timeSignature}
          sectionBars={activeSection.bars}
          onClose={() => setChordPickerTarget(null)}
        />
      )}

      {showBarCopySheet && (
        <BarCopySheet
          section={activeSection}
          timeSignature={project.timeSignature}
          onClose={() => setShowBarCopySheet(false)}
          onApplied={(destStartBar) => {
            const destTick = Math.max(0, (destStartBar - 1) * ticksPerBar);
            const destX = (destTick / PPQ) * pxPerQuarter;
            setScrollLeft(Math.max(0, destX - 16));
          }}
        />
      )}
      {showExportModal && <MidiExportModal onClose={() => setShowExportModal(false)} />}
      {showSettingsModal && <SettingsModal onClose={() => setShowSettingsModal(false)} />}
    </div>
  );
};

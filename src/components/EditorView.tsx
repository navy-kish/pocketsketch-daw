import React, { useEffect, useRef, useState } from 'react';
import {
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
  Square,
  Trash2,
  Undo2,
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
    transposeSelectedNotes,
    duplicateSelectedNotesWithOffset,
    setSelectedNotesVelocity,
    setSelectedNotesDuration,
  } = useProjectStore();

  const [pxPerQuarter, setPxPerQuarter] = useState(58);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [scoreSize, setScoreSize] = useState<ScoreSizeMode>('standard');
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

  // Step playhead backward / forward by 1 bar and keep it in view
  const handleStepBar = (deltaBars: -1 | 1) => {
    const cur = useProjectStore.getState().playheadTick;
    const currentBarStart = Math.floor(cur / ticksPerBar) * ticksPerBar;
    let targetTick: number;
    if (deltaBars < 0 && cur > currentBarStart + PPQ * 0.25) {
      // If mid-bar, snap cleanly to start of current bar first; otherwise previous bar
      targetTick = currentBarStart;
    } else {
      targetTick = Math.max(
        0,
        Math.min(Math.max(0, totalSectionTicks - ticksPerBar), currentBarStart + deltaBars * ticksPerBar)
      );
    }

    const wasPlaying = useProjectStore.getState().isPlaying;
    setPlayheadTick(targetTick);

    // Scroll timeline to bring target bar nicely into view
    const targetX = (targetTick / PPQ) * pxPerQuarter;
    setScrollLeft(Math.max(0, targetX - 16));

    if (wasPlaying) {
      startPlaybackFrom(targetTick);
    }
  };

  // Scroll -> Playhead sync mode handler
  const handleScrollLeftChange = (nextScrollLeft: number, isUserScroll = false) => {
    const clampedScroll = Math.max(0, nextScrollLeft);
    setScrollLeft(clampedScroll);

    const st = useProjectStore.getState();
    if (isUserScroll && st.scrollMovesPlayhead && !st.isPlaying) {
      const rawTick = (clampedScroll / pxPerQuarter) * PPQ;
      // Snap to nearest beat/half-bar at left edge of viewport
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

  return (
    <div className="flex h-full flex-col bg-slate-950 text-slate-100 safe-top safe-bottom">
      {/* Row 1: Ultra-Slim Top Header */}
      <header className="flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={handleBack}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-slate-200 active:scale-95"
            title="プロジェクト一覧へ戻る"
          >
            <ChevronLeft className="h-4 w-4" />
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
            className="relative flex h-8 items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 text-xs font-medium text-slate-200 active:scale-95"
            title="小節コピー・貼り付け（コード／メロディ選択）"
          >
            <Copy className="h-3.5 w-3.5 text-sky-300" />
            <span>小節</span>
            {barClipboard && (
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setShowSettingsModal(true)}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-slate-200 active:scale-95 sm:w-auto sm:gap-1 sm:px-2.5"
            title="曲設定・音源ミキサー"
          >
            <Sliders className="h-3.5 w-3.5" />
            <span className="hidden text-xs font-medium sm:inline">音源/設定</span>
          </button>
          <button
            type="button"
            onClick={() => setShowExportModal(true)}
            className="flex h-8 items-center gap-1 rounded-lg bg-sky-500 px-2.5 text-xs font-bold text-slate-950 shadow shadow-sky-500/20 active:scale-95"
          >
            <Download className="h-3.5 w-3.5" />
            <span>MIDI</span>
          </button>
        </div>
      </header>

      {/* Row 2: Section Bar */}
      <SectionBar />

      {/* Row 3: Upper Bar Ruler + 0.5-bar Chord Track */}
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
        onOpenBarCopy={() => setShowBarCopySheet(true)}
      />

      {/* Row 4: Real-Time Synchronized VexFlow Sheet Music View */}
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
      />

      {/* Row 5: Scale-Guided & Foldable Piano Roll */}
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
      />

      {/* Row 6: Bottom Playhead Scrub Bar (Right in Thumb Reach!) */}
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

      {/* Contextual Selection Quick Bar */}
      {selectedNotes.length > 0 && (
        <div className="space-y-1.5 border-t border-emerald-500/35 bg-emerald-950/60 px-2.5 py-2 text-[11px] backdrop-blur">
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              <span className="mr-0.5 font-bold text-emerald-300">長さ:</span>
              {QUICK_DURATIONS.map((d) => (
                <button
                  key={d.label}
                  type="button"
                  onClick={() => setSelectedNotesDuration(d.ticks)}
                  className={`rounded-md px-2 py-1 font-semibold active:scale-95 ${
                    firstSelectedDur === d.ticks
                      ? 'bg-emerald-400 text-slate-950'
                      : 'bg-slate-800 text-slate-200'
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => deleteNotes(selectedNoteIds)}
              className="flex items-center gap-1 rounded-md bg-rose-600/85 px-2.5 py-1 font-semibold text-white active:scale-95"
            >
              <Trash2 className="h-3 w-3" /> 削除
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => transposeSelectedNotes(12)}
                className="rounded-md bg-slate-800 px-2 py-1 font-semibold text-slate-200 active:scale-95"
              >
                +1Oct
              </button>
              <button
                type="button"
                onClick={() => transposeSelectedNotes(-12)}
                className="rounded-md bg-slate-800 px-2 py-1 font-semibold text-slate-200 active:scale-95"
              >
                -1Oct
              </button>
              <button
                type="button"
                onClick={() => duplicateSelectedNotesWithOffset(0, 4)}
                className="flex items-center gap-0.5 rounded-md bg-slate-800 px-2 py-1 font-semibold text-sky-300 active:scale-95"
                title="長3度上にハモリを複製"
              >
                <CopyPlus className="h-3 w-3" /> +3度
              </button>
              <button
                type="button"
                onClick={() => duplicateSelectedNotesWithOffset(480, 0)}
                className="rounded-md bg-slate-800 px-2 py-1 font-semibold text-slate-200 active:scale-95"
              >
                複製
              </button>
            </div>
            <label className="flex items-center gap-1 text-slate-300">
              <span>強:{avgSelectedVelocity}</span>
              <input
                type="range"
                min={20}
                max={127}
                value={avgSelectedVelocity}
                onChange={(e) => setSelectedNotesVelocity(Number(e.target.value))}
                className="w-20 accent-emerald-400"
              />
            </label>
          </div>
        </div>
      )}

      {/* Optional Collapsible Virtual Keyboard */}
      {showKeyboard && <VirtualKeyboard effectiveKey={effectiveKey} />}

      {/* Bottom 2-Row Thumb Dock (Right-Hand Thumb Optimized!) */}
      <footer className="border-t border-slate-800 bg-slate-900/95 px-2 pt-1.5 pb-2 shadow-[0_-6px_20px_rgba(0,0,0,0.4)]">
        {/* Dock Row 1: Editing Tools & Scale Controls */}
        <div className="flex items-center justify-between gap-1 pb-1.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setTool('pan')}
              className={`flex h-9 items-center gap-1 rounded-xl px-2 text-xs font-semibold transition active:scale-95 ${
                tool === 'pan'
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-slate-800 text-slate-300'
              }`}
              title="移動・スクロール専用モード"
            >
              <Hand className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">移動</span>
            </button>
            <button
              type="button"
              onClick={() => setTool('pencil')}
              className={`flex h-9 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold transition active:scale-95 ${
                tool === 'pencil'
                  ? 'bg-sky-500 text-slate-950'
                  : 'bg-slate-800 text-slate-300'
              }`}
              title="タップで配置・スワイプでスクロール"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>入力</span>
            </button>
            <button
              type="button"
              onClick={() => setTool('select')}
              className={`flex h-9 w-9 items-center justify-center rounded-xl text-xs font-semibold transition active:scale-95 sm:w-auto sm:gap-1 sm:px-2 ${
                tool === 'select'
                  ? 'bg-emerald-400 text-slate-950'
                  : 'bg-slate-800 text-slate-300'
              }`}
              title="範囲選択モード"
            >
              <MousePointer2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">選択</span>
            </button>
            <button
              type="button"
              onClick={() => setTool('eraser')}
              className={`flex h-9 w-9 items-center justify-center rounded-xl text-xs font-semibold transition active:scale-95 ${
                tool === 'eraser'
                  ? 'bg-rose-500 text-white'
                  : 'bg-slate-800 text-slate-300'
              }`}
              title="消しゴムモード"
            >
              <Eraser className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <select
              value={gridTicks}
              onChange={(e) => setGridTicks(Number(e.target.value) as GridTicks)}
              className="h-9 rounded-xl border border-slate-700 bg-slate-800 px-1.5 text-[11px] font-semibold text-slate-200"
              title="グリッド分解能"
            >
              {GRID_OPTIONS.map((g) => (
                <option key={g.label} value={g.value}>
                  {g.label}
                </option>
              ))}
            </select>

            {/* Scale Input Restriction (Snap) Toggle */}
            <button
              type="button"
              onClick={() => setScaleSnap(!scaleSnap)}
              className={`flex h-9 items-center gap-0.5 rounded-xl px-2 text-[11px] font-semibold transition active:scale-95 ${
                scaleSnap
                  ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/60'
                  : 'bg-slate-800 text-slate-400'
              }`}
              title="スケール入力制限 ON/OFF（OFFで自由入力）"
            >
              <Magnet className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">制限</span>
            </button>

            {/* Scale Fold (Show Scale-Only Rows) Toggle */}
            <button
              type="button"
              onClick={() => setScaleFold(!scaleFold)}
              className={`flex h-9 items-center gap-0.5 rounded-xl px-2 text-[11px] font-semibold transition active:scale-95 ${
                scaleFold
                  ? 'bg-fuchsia-500/30 text-fuchsia-200 ring-1 ring-fuchsia-400/70'
                  : 'bg-slate-800 text-slate-300'
              }`}
              title="スケール音のみ表示（Fold）切替"
            >
              <ListFilter className="h-3.5 w-3.5" />
              <span>絞込</span>
            </button>

            <button
              type="button"
              onClick={() => setShowKeyboard((v) => !v)}
              className={`flex h-9 w-9 items-center justify-center rounded-xl transition active:scale-95 ${
                showKeyboard ? 'bg-indigo-500 text-white' : 'bg-slate-800 text-slate-300'
              }`}
              title="試聴キーボード表示"
            >
              <Keyboard className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Dock Row 2 (Bottom-most): Left Toggles + Right-Thumb Priority Controls */}
        <div className="flex items-center justify-between gap-1 border-t border-slate-800/80 pt-1.5">
          {/* Left: Playback Mode & Scroll-Sync Toggles */}
          <div className="flex items-center gap-0.5 sm:gap-1">
            <button
              type="button"
              onClick={() => setPlayScope(playScope === 'section' ? 'all' : 'section')}
              className={`h-10 rounded-xl border px-1.5 text-[10px] font-semibold transition active:scale-95 sm:px-2 sm:text-[11px] ${
                playScope === 'all'
                  ? 'border-indigo-400/60 bg-indigo-500/20 text-indigo-200'
                  : 'border-slate-700 bg-slate-800 text-slate-300'
              }`}
              title="区間再生 / 全曲通し再生を切替"
            >
              {playScope === 'all' ? '全曲' : '区間'}
            </button>

            <button
              type="button"
              onClick={() => setLoopEnabled(!loopEnabled)}
              className={`flex h-10 w-7 items-center justify-center rounded-xl transition active:scale-95 sm:w-8 ${
                loopEnabled
                  ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/50'
                  : 'bg-slate-800 text-slate-500'
              }`}
              title="ループ再生"
            >
              <Repeat className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setMetronomeEnabled(!metronomeEnabled)}
              className={`flex h-10 w-7 items-center justify-center rounded-xl transition active:scale-95 sm:w-8 ${
                metronomeEnabled
                  ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/50'
                  : 'bg-slate-800 text-slate-500'
              }`}
              title="メトロノーム"
            >
              <Bell className="h-3.5 w-3.5" />
            </button>

            {/* Scroll -> Playhead Sync Mode Toggle */}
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
              className={`flex h-10 items-center justify-center gap-0.5 rounded-xl px-1.5 text-[11px] font-semibold transition active:scale-95 sm:px-2 ${
                scrollMovesPlayhead
                  ? 'bg-amber-400/25 text-amber-200 ring-1 ring-amber-400/70'
                  : 'bg-slate-800 text-slate-400'
              }`}
              title="スクロール連動モード：横スクロールすると再生バーが自動で付いてきます"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">連動</span>
            </button>
          </div>

          {/* Right (Right-Hand Thumb Zone): Undo / Redo / Rewind / -1Bar / +1Bar / BIG Play */}
          <div className="flex items-center gap-0.5 sm:gap-1">
            <button
              type="button"
              disabled={past.length === 0}
              onClick={undo}
              className="flex h-10 w-8 items-center justify-center rounded-xl bg-slate-800 text-slate-100 active:scale-95 disabled:opacity-30 sm:w-9"
              title="元に戻す (Undo)"
            >
              <Undo2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </button>

            <button
              type="button"
              disabled={future.length === 0}
              onClick={redo}
              className="flex h-10 w-8 items-center justify-center rounded-xl bg-slate-800 text-slate-100 active:scale-95 disabled:opacity-30 sm:w-9"
              title="やり直す (Redo)"
            >
              <Redo2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </button>

            <button
              type="button"
              onClick={handleRewindToStart}
              className="flex h-10 w-8 items-center justify-center rounded-xl bg-slate-800 text-slate-100 active:scale-95 sm:w-9"
              title="先頭に戻る（頭出し）"
            >
              <SkipBack className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </button>

            <button
              type="button"
              onClick={() => handleStepBar(-1)}
              className="flex h-10 items-center justify-center rounded-xl bg-slate-800 px-1 text-[11px] font-bold text-slate-100 active:scale-95 sm:px-1.5"
              title="1小節戻る"
            >
              <ChevronLeft className="h-3.5 w-3.5 -mr-0.5 sm:h-4 sm:w-4" />
              <span>1</span>
            </button>

            <button
              type="button"
              onClick={() => handleStepBar(1)}
              className="flex h-10 items-center justify-center rounded-xl bg-slate-800 px-1 text-[11px] font-bold text-slate-100 active:scale-95 sm:px-1.5"
              title="1小節進む"
            >
              <span>1</span>
              <ChevronRight className="h-3.5 w-3.5 -ml-0.5 sm:h-4 sm:w-4" />
            </button>

            <button
              type="button"
              onClick={togglePlay}
              className={`flex h-10 min-w-[54px] items-center justify-center gap-0.5 rounded-xl px-2 text-xs font-bold shadow-lg transition active:scale-95 sm:min-w-[60px] sm:gap-1 sm:px-3 ${
                isPlaying
                  ? 'bg-amber-400 text-slate-950 shadow-amber-500/25'
                  : 'bg-emerald-500 text-slate-950 shadow-emerald-500/25'
              }`}
              title="再生 / 停止"
            >
              {isPlaying ? (
                <>
                  <Square className="h-3 w-3 fill-current sm:h-3.5 sm:w-3.5" />
                  <span>停止</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-current sm:h-4 sm:w-4" />
                  <span>再生</span>
                </>
              )}
            </button>
          </div>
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

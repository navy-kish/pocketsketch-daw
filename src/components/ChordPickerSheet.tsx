import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  Sparkles,
  Trash2,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import {
  PPQ,
  ROOT_NOTES,
  formatChordSymbol,
  getTicksPerBar,
  type ChordCandidate,
  type ChordEvent,
  type ChordQuality,
  type KeySignatureSpec,
  type TimeSignatureSpec,
} from '../types/music';
import { getDiatonicChords, noteNameToPitchClass, SCALE_MAP } from '../theory/scales';
import { getBorrowedChordGroups } from '../theory/borrowed';
import {
  classifyChordFunction,
  getDiatonicDegreeFunction,
  getNextChordSuggestions,
  type HarmonicFunction,
} from '../theory/progression';
import { CHORD_PRESETS, instantiatePresetChords } from '../theory/presets';
import { audioEngine } from '../audio/audioEngine';
import { useProjectStore } from '../store/useProjectStore';

interface ChordPickerSheetProps {
  startTick: number;
  existingChord?: ChordEvent;
  sectionChords: ChordEvent[];
  effectiveKey: KeySignatureSpec;
  timeSignature: TimeSignatureSpec;
  sectionBars: number;
  onClose: () => void;
}

const FN_BADGE_STYLE: Record<HarmonicFunction, { label: string; className: string }> = {
  T: { label: 'T', className: 'bg-sky-500/30 text-sky-200 border border-sky-400/40' },
  SD: { label: 'SD', className: 'bg-emerald-500/30 text-emerald-200 border border-emerald-400/40' },
  D: { label: 'D', className: 'bg-amber-500/30 text-amber-200 border border-amber-400/50' },
  SDM: { label: 'SDM', className: 'bg-fuchsia-500/30 text-fuchsia-200 border border-fuchsia-400/50' },
  PASS: { label: '経過', className: 'bg-pink-500/30 text-pink-200 border border-pink-400/40' },
};

const CUSTOM_QUALITIES: { value: ChordQuality; label: string }[] = [
  { value: '', label: 'Major' },
  { value: 'm', label: 'm' },
  { value: '7', label: '7' },
  { value: 'maj7', label: 'maj7' },
  { value: 'm7', label: 'm7' },
  { value: 'm7b5', label: 'm7♭5' },
  { value: 'dim7', label: 'dim7' },
  { value: 'dim', label: 'dim' },
  { value: 'aug', label: 'aug' },
  { value: 'sus4', label: 'sus4' },
  { value: 'sus2', label: 'sus2' },
  { value: 'add9', label: 'add9' },
  { value: 'madd9', label: 'madd9' },
  { value: '6', label: '6' },
  { value: 'm6', label: 'm6' },
  { value: '9', label: '9' },
  { value: 'maj9', label: 'maj9' },
  { value: 'm9', label: 'm9' },
];

const TENSION_OPTIONS = ['9', 'b9', '#9', '11', '#11', '13', 'b13'];

export const ChordPickerSheet: React.FC<ChordPickerSheetProps> = ({
  startTick,
  existingChord,
  sectionChords,
  effectiveKey,
  timeSignature,
  sectionBars,
  onClose,
}) => {
  const {
    upsertChord,
    updateChordTiming,
    deleteChord,
    replaceSectionChords,
    lastChordDurationBars,
    setLastChordDurationBars,
  } = useProjectStore();
  const voicingMode = useProjectStore(
    (s) => s.getCurrentProject()?.tracks.chord.voicingMode ?? 'auto_voice_leading'
  );
  const ticksPerBar = getTicksPerBar(timeSignature, PPQ);
  const eighthBarTicks = Math.max(60, Math.round(ticksPerBar / 8));
  const maxSectionTicks = sectionBars * ticksPerBar;

  const [tab, setTab] = useState<'diatonic' | 'borrow' | 'custom' | 'presets'>(
    existingChord?.isBorrowed ? 'borrow' : 'diatonic'
  );
  const [useSevenths, setUseSevenths] = useState(true);

  const [currentStartTick, setCurrentStartTick] = useState<number>(
    existingChord?.startTick ?? startTick
  );
  const defaultNewDur = Math.max(
    eighthBarTicks,
    Math.min(
      maxSectionTicks - (existingChord?.startTick ?? startTick),
      Math.round(lastChordDurationBars * ticksPerBar)
    )
  );
  const [durationTick, setDurationTick] = useState<number>(
    existingChord?.durationTick ?? defaultNewDur
  );

  // Previewed (first-tap) chord waiting for second tap / confirmation
  const [previewed, setPreviewed] = useState<{
    key: string;
    candidate: ChordCandidate;
  } | null>(null);

  // Modifier state
  const [bassNote, setBassNote] = useState<string>(existingChord?.bass ?? '');
  const [tensions, setTensions] = useState<string[]>(existingChord?.tensions ?? []);

  // Custom tab state
  const [customRoot, setCustomRoot] = useState<string>(existingChord?.root ?? effectiveKey.root);
  const [customQuality, setCustomQuality] = useState<ChordQuality>(existingChord?.quality ?? 'maj7');

  const diatonicList = useMemo(
    () => getDiatonicChords(effectiveKey, useSevenths),
    [effectiveKey, useSevenths]
  );

  const borrowedGroups = useMemo(
    () => getBorrowedChordGroups(effectiveKey, useSevenths),
    [effectiveKey, useSevenths]
  );

  // Find the chord immediately preceding currentStartTick to compute functional harmony suggestions
  const prevChord = useMemo(() => {
    const earlier = sectionChords
      .filter((c) => c.id !== existingChord?.id && c.startTick < currentStartTick)
      .sort((a, b) => b.startTick - a.startTick);
    return earlier[0] ?? null;
  }, [sectionChords, existingChord?.id, currentStartTick]);

  const progressionAdvice = useMemo(
    () => getNextChordSuggestions(prevChord, effectiveKey, useSevenths),
    [prevChord, effectiveKey, useSevenths]
  );

  const recommendedChordKeys = useMemo(() => {
    return new Set(
      progressionAdvice.suggestions.map(
        (s) => `${noteNameToPitchClass(s.candidate.root)}:${s.candidate.quality}`
      )
    );
  }, [progressionAdvice.suggestions]);

  const barNum = Math.floor(currentStartTick / ticksPerBar) + 1;
  const subEighth = Math.round((currentStartTick % ticksPerBar) / eighthBarTicks);
  const durationEighths = Math.max(1, Math.round(durationTick / eighthBarTicks));
  const durationBarsLabel =
    durationEighths % 8 === 0
      ? `${durationEighths / 8}小節`
      : durationEighths < 8
        ? `${durationEighths}/8小節`
        : `${Math.floor(durationEighths / 8)}+${durationEighths % 8}/8小節`;

  const durationChoices = [
    { label: '1/8', ticks: eighthBarTicks },
    { label: '1/4', ticks: eighthBarTicks * 2 },
    { label: '1/2', ticks: eighthBarTicks * 4 },
    { label: '1小節', ticks: ticksPerBar },
    { label: '2小節', ticks: ticksPerBar * 2 },
  ].filter((d) => d.ticks <= maxSectionTicks);

  // Live-update position/duration immediately when editing an existing chord
  const applyStartTick = (nextStart: number) => {
    const clampedStart = Math.max(0, Math.min(maxSectionTicks - eighthBarTicks, nextStart));
    const clampedDur = Math.min(durationTick, maxSectionTicks - clampedStart);
    setCurrentStartTick(clampedStart);
    setDurationTick(Math.max(eighthBarTicks, clampedDur));
    if (existingChord) {
      updateChordTiming(existingChord.id, {
        startTick: clampedStart,
        durationTick: Math.max(eighthBarTicks, clampedDur),
      });
    }
  };

  const applyDurationTick = (nextDur: number) => {
    const clampedDur = Math.max(
      eighthBarTicks,
      Math.min(maxSectionTicks - currentStartTick, nextDur)
    );
    setDurationTick(clampedDur);
    setLastChordDurationBars(clampedDur / ticksPerBar);
    if (existingChord) {
      updateChordTiming(existingChord.id, { durationTick: clampedDur });
    }
  };

  const commitCandidate = (cand: ChordCandidate) => {
    const chordPayload = {
      id: existingChord?.id,
      startTick: currentStartTick,
      durationTick,
      root: cand.root,
      quality: cand.quality,
      bass: bassNote || null,
      tensions,
      isBorrowed: cand.isBorrowed,
      borrowCategory: cand.borrowCategory,
      borrowLabel: cand.borrowLabel,
      degreeLabel: cand.roman,
    };
    audioEngine.previewChord(chordPayload, voicingMode, 0.55);
    upsertChord(chordPayload);
    onClose();
  };

  // Single tap -> audition & highlight; second tap (double-tap) -> place chord!
  const handleTapCandidate = (cand: ChordCandidate, key: string) => {
    if (previewed?.key === key) {
      commitCandidate(cand);
      return;
    }
    setPreviewed({ key, candidate: cand });
    audioEngine.previewChord(
      {
        root: cand.root,
        quality: cand.quality,
        bass: bassNote || null,
        tensions,
      },
      voicingMode,
      0.85
    );
  };

  const handlePlaceCustom = () => {
    const chordPayload = {
      id: existingChord?.id,
      startTick: currentStartTick,
      durationTick,
      root: customRoot,
      quality: customQuality,
      bass: bassNote || null,
      tensions,
      isBorrowed: true,
      borrowCategory: 'custom' as const,
      borrowLabel: 'カスタム',
      degreeLabel: 'Custom',
    };
    audioEngine.previewChord(chordPayload, voicingMode, 0.6);
    upsertChord(chordPayload);
    onClose();
  };

  const toggleTension = (t: string) => {
    const nextTensions = tensions.includes(t)
      ? tensions.filter((x) => x !== t)
      : [...tensions, t];
    setTensions(nextTensions);
    if (previewed && (tab === 'diatonic' || tab === 'borrow')) {
      audioEngine.previewChord(
        {
          root: previewed.candidate.root,
          quality: previewed.candidate.quality,
          bass: bassNote || null,
          tensions: nextTensions,
        },
        voicingMode,
        0.75
      );
    }
  };

  const handleBassChange = (nextBass: string) => {
    setBassNote(nextBass);
    if (previewed && (tab === 'diatonic' || tab === 'borrow')) {
      audioEngine.previewChord(
        {
          root: previewed.candidate.root,
          quality: previewed.candidate.quality,
          bass: nextBass || null,
          tensions,
        },
        voicingMode,
        0.75
      );
    }
  };

  const previewedSymbol = previewed
    ? formatChordSymbol({
        root: previewed.candidate.root,
        quality: previewed.candidate.quality,
        tensions,
        bass: bassNote || null,
      })
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-xl flex-col rounded-t-3xl border border-slate-700/80 bg-slate-900 shadow-2xl sm:rounded-3xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div>
            <h3 className="text-sm font-bold text-white">
              {existingChord
                ? `コード編集: ${formatChordSymbol(existingChord)}（${barNum}小節 ${subEighth}/8）`
                : `コード配置（${barNum}小節 ${subEighth}/8）`}
            </h3>
            <p className="text-[11px] text-slate-400">
              スケール: {effectiveKey.root.replace('b', '♭').replace('#', '♯')}{' '}
              {SCALE_MAP[effectiveKey.scale].jaName}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {existingChord && (
              <button
                type="button"
                onClick={() => {
                  deleteChord(existingChord.id);
                  onClose();
                }}
                className="flex items-center gap-1 rounded-lg bg-rose-950/80 px-2.5 py-1.5 text-xs font-medium text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" /> 削除
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Position & Duration Fine Controls */}
        <div className="space-y-2 border-b border-slate-800/80 bg-slate-950/50 px-4 py-2.5">
          {/* Position Row + 3/4-note toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <span className="mr-0.5 text-[11px] text-slate-400">位置:</span>
              <button
                type="button"
                disabled={currentStartTick <= 0}
                onClick={() => applyStartTick(currentStartTick - eighthBarTicks)}
                className="flex h-7 items-center gap-0.5 rounded-md bg-slate-800 px-2 text-[11px] font-semibold text-slate-200 active:scale-95 disabled:opacity-30"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> 1/8
              </button>
              <span className="min-w-[56px] text-center font-mono text-xs font-bold text-amber-300">
                {barNum}.{subEighth}/8
              </span>
              <button
                type="button"
                disabled={currentStartTick >= maxSectionTicks - eighthBarTicks}
                onClick={() => applyStartTick(currentStartTick + eighthBarTicks)}
                className="flex h-7 items-center gap-0.5 rounded-md bg-slate-800 px-2 text-[11px] font-semibold text-slate-200 active:scale-95 disabled:opacity-30"
              >
                1/8 <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex items-center rounded-lg bg-slate-800 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setUseSevenths(false);
                  setPreviewed(null);
                }}
                className={`rounded-md px-2 py-0.5 font-semibold ${
                  !useSevenths ? 'bg-slate-600 text-white' : 'text-slate-400'
                }`}
              >
                3和音
              </button>
              <button
                type="button"
                onClick={() => {
                  setUseSevenths(true);
                  setPreviewed(null);
                }}
                className={`rounded-md px-2 py-0.5 font-semibold ${
                  useSevenths ? 'bg-slate-600 text-white' : 'text-slate-400'
                }`}
              >
                4和音(7th)
              </button>
            </div>
          </div>

          {/* Duration Row (1/8-bar steps + quick presets) */}
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-0.5 text-[11px] text-slate-400">長さ:</span>
            <button
              type="button"
              disabled={durationTick <= eighthBarTicks}
              onClick={() => applyDurationTick(durationTick - eighthBarTicks)}
              className="flex h-7 w-7 items-center justify-center rounded-md bg-slate-800 text-slate-200 active:scale-95 disabled:opacity-30"
              title="1/8小節短くする"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            {durationChoices.map((d) => (
              <button
                key={d.label}
                type="button"
                onClick={() => applyDurationTick(d.ticks)}
                className={`h-7 rounded-md px-2 text-[11px] font-semibold active:scale-95 ${
                  durationTick === d.ticks
                    ? 'bg-sky-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                {d.label}
              </button>
            ))}
            <button
              type="button"
              disabled={currentStartTick + durationTick >= maxSectionTicks}
              onClick={() => applyDurationTick(durationTick + eighthBarTicks)}
              className="flex h-7 w-7 items-center justify-center rounded-md bg-slate-800 text-slate-200 active:scale-95 disabled:opacity-30"
              title="1/8小節長くする"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <span className="ml-auto text-[10px] font-semibold text-slate-400">
              {durationBarsLabel}
            </span>
          </div>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-4 border-b border-slate-800 px-2 pt-2 text-xs font-semibold">
          {[
            { id: 'diatonic', label: 'ダイアトニック' },
            { id: 'borrow', label: '借用和音' },
            { id: 'custom', label: 'カスタム' },
            { id: 'presets', label: '定番進行' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`border-b-2 pb-2 text-center transition ${
                tab === t.id
                  ? t.id === 'borrow'
                    ? 'border-fuchsia-400 text-fuchsia-300'
                    : 'border-sky-400 text-sky-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Interaction Guide */}
        {(tab === 'diatonic' || tab === 'borrow') && (
          <div className="flex items-center justify-center gap-1.5 border-b border-slate-800/60 bg-slate-950/40 px-3 py-1.5 text-[11px] text-slate-300">
            <Volume2 className="h-3.5 w-3.5 text-sky-400" />
            <span>
              <strong className="text-white">1回タップ</strong>で試し聞き・
              <strong className="text-emerald-300">ダブルタップ</strong>で配置
            </span>
          </div>
        )}

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-4">
          {tab === 'diatonic' && (
            <div className="space-y-4">
              {/* Functional Harmony Next-Chord Suggestions (Diatonic + Borrowed!) */}
              <div className="rounded-2xl border border-amber-400/30 bg-slate-950/75 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-200">
                    <ArrowRight className="h-3.5 w-3.5 text-amber-400" />
                    <span>次のおすすめ進行候補（借用含む）</span>
                  </div>
                  <span className="truncate rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                    直前: {progressionAdvice.prevSummary}
                  </span>
                </div>
                <p className="mt-1 text-[10px] text-slate-400">{progressionAdvice.flowHint}</p>

                <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {progressionAdvice.suggestions.map((sug, idx) => {
                    const cand = sug.candidate;
                    const candKey = `sug:${cand.root}:${cand.quality}:${idx}`;
                    const isPreviewed = previewed?.key === candKey;
                    const fnBadge = FN_BADGE_STYLE[sug.fn];
                    return (
                      <button
                        key={candKey}
                        type="button"
                        onClick={() => handleTapCandidate(cand, candKey)}
                        className={`flex flex-col items-start rounded-xl border px-2.5 py-2 text-left transition active:scale-95 ${
                          isPreviewed
                            ? 'border-emerald-400 bg-emerald-500/20 ring-2 ring-emerald-400/70'
                            : cand.isBorrowed
                              ? 'border-fuchsia-500/45 bg-fuchsia-500/12 hover:bg-fuchsia-500/20'
                              : 'border-sky-500/35 bg-sky-500/12 hover:bg-sky-500/20'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-1">
                          <span className="text-sm font-bold text-white">
                            {formatChordSymbol({
                              root: cand.root,
                              quality: cand.quality,
                              tensions,
                              bass: bassNote || null,
                            })}
                          </span>
                          <div className="flex items-center gap-1">
                            {cand.isBorrowed && (
                              <span className="rounded bg-fuchsia-500/40 px-1 py-0.5 text-[9px] font-bold text-fuchsia-100">
                                借
                              </span>
                            )}
                            <span
                              className={`rounded px-1 py-0.5 text-[9px] font-bold ${fnBadge.className}`}
                            >
                              {fnBadge.label}
                            </span>
                          </div>
                        </div>
                        <span className="mt-0.5 line-clamp-1 text-[10px] text-slate-300/90">
                          {isPreviewed ? 'もう一度タップで配置' : sug.reason}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* All Diatonic Chords with T / SD / D Badges */}
              <div>
                <div className="mb-2 flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-300">ダイアトニック一覧</span>
                  <div className="flex items-center gap-1.5 text-[10px]">
                    <span className="rounded px-1.5 py-0.5 bg-sky-500/25 text-sky-200">T 安定</span>
                    <span className="rounded px-1.5 py-0.5 bg-emerald-500/25 text-emerald-200">SD 展開</span>
                    <span className="rounded px-1.5 py-0.5 bg-amber-500/25 text-amber-200">D 緊張</span>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {diatonicList.map((cand, idx) => {
                    const candKey = `dia:${cand.root}:${cand.quality}:${cand.roman}`;
                    const isPreviewed = previewed?.key === candKey;
                    const fn = getDiatonicDegreeFunction(idx, effectiveKey);
                    const fnBadge = FN_BADGE_STYLE[fn];
                    const isRecommended = recommendedChordKeys.has(
                      `${noteNameToPitchClass(cand.root)}:${cand.quality}`
                    );
                    return (
                      <button
                        key={candKey}
                        type="button"
                        onClick={() => handleTapCandidate(cand, candKey)}
                        className={`relative flex flex-col items-center justify-center rounded-xl border py-2.5 text-center transition active:scale-95 ${
                          isPreviewed
                            ? 'border-emerald-400 bg-sky-500/30 ring-2 ring-emerald-400/70'
                            : isRecommended
                              ? 'border-amber-400/55 bg-sky-500/20 hover:bg-sky-500/30'
                              : 'border-sky-500/30 bg-sky-500/12 hover:bg-sky-500/22'
                        }`}
                      >
                        <div className="flex items-center gap-1">
                          <span className="text-[10px] font-medium text-sky-300/85">
                            {cand.roman}
                          </span>
                          <span
                            className={`rounded px-1 py-0.2 text-[9px] font-bold ${fnBadge.className}`}
                          >
                            {fnBadge.label}
                          </span>
                        </div>
                        <span className="mt-0.5 text-base font-bold text-white">
                          {formatChordSymbol({
                            root: cand.root,
                            quality: cand.quality,
                            tensions,
                            bass: bassNote || null,
                          })}
                        </span>
                        {isPreviewed ? (
                          <span className="mt-1 rounded bg-emerald-400/90 px-1.5 py-0.5 text-[9px] font-bold text-slate-950">
                            再タップで配置
                          </span>
                        ) : isRecommended ? (
                          <span className="mt-0.5 text-[9px] font-semibold text-amber-300">
                            ★おすすめ
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>

              <ModifierPanel
                bassNote={bassNote}
                setBassNote={handleBassChange}
                tensions={tensions}
                toggleTension={toggleTension}
              />
            </div>
          )}

          {tab === 'borrow' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 rounded-xl border border-fuchsia-500/30 bg-fuchsia-950/30 px-3 py-2 text-[11px] text-fuchsia-200">
                <Sparkles className="h-4 w-4 shrink-0 text-fuchsia-400" />
                <span>
                  響きを聴き比べながら借用和音を選べます。配置区間ではピアノロールのガイドも自動で追従します。
                </span>
              </div>

              {borrowedGroups.map((group) => (
                <div key={group.category}>
                  <h4 className="text-xs font-bold text-fuchsia-200">{group.title}</h4>
                  <p className="mb-2 text-[11px] text-slate-400">{group.description}</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {group.chords.map((cand, idx) => {
                      const candKey = `bor:${group.category}:${cand.root}:${cand.quality}:${idx}`;
                      const isPreviewed = previewed?.key === candKey;
                      const fn = classifyChordFunction(cand, effectiveKey);
                      const fnBadge = FN_BADGE_STYLE[fn];
                      const isRecommended = recommendedChordKeys.has(
                        `${noteNameToPitchClass(cand.root)}:${cand.quality}`
                      );
                      return (
                        <button
                          key={candKey}
                          type="button"
                          onClick={() => handleTapCandidate(cand, candKey)}
                          className={`flex flex-col items-start rounded-xl border px-3 py-2.5 text-left transition active:scale-95 ${
                            isPreviewed
                              ? 'border-emerald-400 bg-fuchsia-500/30 ring-2 ring-emerald-400/70'
                              : isRecommended
                                ? 'border-amber-400/60 bg-fuchsia-500/18 hover:bg-fuchsia-500/25'
                                : 'border-fuchsia-500/35 bg-fuchsia-500/10 hover:bg-fuchsia-500/20'
                          }`}
                        >
                          <div className="flex w-full items-center justify-between gap-1">
                            <span className="text-sm font-bold text-white">
                              {formatChordSymbol({
                                root: cand.root,
                                quality: cand.quality,
                                tensions,
                                bass: bassNote || null,
                              })}
                            </span>
                            {isPreviewed ? (
                              <span className="rounded bg-emerald-400 px-1.5 py-0.5 text-[9px] font-bold text-slate-950">
                                再タップで配置
                              </span>
                            ) : (
                              <div className="flex items-center gap-1">
                                <span
                                  className={`rounded px-1 py-0.5 text-[9px] font-bold ${fnBadge.className}`}
                                >
                                  {fnBadge.label}
                                </span>
                                <span className="rounded bg-fuchsia-500/25 px-1.5 py-0.5 text-[10px] font-medium text-fuchsia-200">
                                  {cand.roman}
                                </span>
                              </div>
                            )}
                          </div>
                          {cand.hint && (
                            <span className="mt-1 line-clamp-1 text-[10px] text-slate-400">
                              {isRecommended ? `★ ${cand.hint}` : cand.hint}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              <ModifierPanel
                bassNote={bassNote}
                setBassNote={handleBassChange}
                tensions={tensions}
                toggleTension={toggleTension}
              />
            </div>
          )}

          {tab === 'custom' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3">
                <div>
                  <span className="text-[11px] text-slate-400">作成中のコード</span>
                  <div className="text-2xl font-bold text-white">
                    {formatChordSymbol({
                      root: customRoot,
                      quality: customQuality,
                      tensions,
                      bass: bassNote || null,
                    })}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      audioEngine.previewChord(
                        {
                          root: customRoot,
                          quality: customQuality,
                          tensions,
                          bass: bassNote || null,
                        },
                        voicingMode,
                        0.75
                      )
                    }
                    className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 active:scale-95"
                  >
                    試聴
                  </button>
                  <button
                    type="button"
                    onClick={handlePlaceCustom}
                    className="rounded-xl bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 active:scale-95"
                  >
                    配置する
                  </button>
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-xs font-medium text-slate-400">ルート音</div>
                <div className="grid grid-cols-6 gap-1.5">
                  {ROOT_NOTES.map((r) => (
                    <button
                      key={r.value}
                      type="button"
                      onClick={() => {
                        setCustomRoot(r.value);
                        audioEngine.previewChord(
                          { root: r.value, quality: customQuality, tensions, bass: bassNote || null },
                          voicingMode,
                          0.6
                        );
                      }}
                      className={`rounded-lg py-2 text-xs font-semibold ${
                        customRoot === r.value
                          ? 'bg-sky-500 text-slate-950'
                          : 'bg-slate-800 text-slate-200'
                      }`}
                    >
                      {r.value.replace('b', '♭').replace('#', '♯')}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-xs font-medium text-slate-400">コードクオリティ</div>
                <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
                  {CUSTOM_QUALITIES.map((q) => (
                    <button
                      key={q.label}
                      type="button"
                      onClick={() => {
                        setCustomQuality(q.value);
                        audioEngine.previewChord(
                          { root: customRoot, quality: q.value, tensions, bass: bassNote || null },
                          voicingMode,
                          0.6
                        );
                      }}
                      className={`rounded-lg py-2 text-xs font-semibold ${
                        customQuality === q.value
                          ? 'bg-fuchsia-500 text-white'
                          : 'bg-slate-800 text-slate-200'
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>

              <ModifierPanel
                bassNote={bassNote}
                setBassNote={handleBassChange}
                tensions={tensions}
                toggleTension={toggleTension}
              />
            </div>
          )}

          {tab === 'presets' && (
            <div className="space-y-2.5">
              <p className="text-xs text-slate-400">
                現在のキーへ自動移調し、このセクション全体にコード進行を一括配置します。
              </p>
              {CHORD_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    const chords = instantiatePresetChords(
                      preset,
                      effectiveKey,
                      timeSignature,
                      sectionBars,
                      PPQ
                    );
                    replaceSectionChords(chords);
                    if (chords[0]) audioEngine.previewChord(chords[0], voicingMode, 0.7);
                    onClose();
                  }}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3 text-left transition hover:border-sky-500/50 active:scale-[0.99]"
                >
                  <div>
                    <div className="flex items-center gap-1.5 text-sm font-bold text-white">
                      <Wand2 className="h-3.5 w-3.5 text-sky-400" />
                      {preset.name}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-400">{preset.description}</div>
                  </div>
                  <span className="rounded-lg bg-sky-500/20 px-2.5 py-1 text-xs font-semibold text-sky-300">
                    適用
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Sticky Bottom Preview & Confirm Bar for Diatonic / Borrow tabs */}
        {(tab === 'diatonic' || tab === 'borrow') && previewed && previewedSymbol && (
          <div className="flex items-center justify-between gap-2 border-t border-slate-800 bg-slate-950/90 px-4 py-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  audioEngine.previewChord(
                    {
                      root: previewed.candidate.root,
                      quality: previewed.candidate.quality,
                      bass: bassNote || null,
                      tensions,
                    },
                    voicingMode,
                    0.85
                  )
                }
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 text-sky-300 active:scale-95"
                title="もう一度試し聞き"
              >
                <Volume2 className="h-4 w-4" />
              </button>
              <div>
                <div className="text-[10px] text-slate-400">試し聞き中</div>
                <div className="text-base font-bold text-white">{previewedSymbol}</div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => commitCandidate(previewed.candidate)}
              className="flex h-10 items-center gap-1.5 rounded-xl bg-emerald-400 px-5 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 active:scale-95"
            >
              <Check className="h-4 w-4" />
              配置する
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

const ModifierPanel: React.FC<{
  bassNote: string;
  setBassNote: (v: string) => void;
  tensions: string[];
  toggleTension: (t: string) => void;
}> = ({ bassNote, setBassNote, tensions, toggleTension }) => (
  <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
    <div>
      <div className="mb-1.5 text-[11px] font-medium text-slate-400">テンション追加（任意）</div>
      <div className="flex flex-wrap gap-1.5">
        {TENSION_OPTIONS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => toggleTension(t)}
            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
              tensions.includes(t)
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-800 text-slate-300'
            }`}
          >
            {t}
          </button>
        ))}
      </div>
    </div>
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11px] font-medium text-slate-400">オンコード（ベース音指定）</span>
      <select
        value={bassNote}
        onChange={(e) => setBassNote(e.target.value)}
        className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-white"
      >
        <option value="">なし（ルート音）</option>
        {ROOT_NOTES.map((r) => (
          <option key={r.value} value={r.value}>
            /{r.value.replace('b', '♭').replace('#', '♯')}
          </option>
        ))}
      </select>
    </div>
  </div>
);

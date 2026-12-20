import { create } from 'zustand';
import { current, produce } from 'immer';
import {
  PPQ,
  getTicksPerBar,
  type ChordEvent,
  type GridTicks,
  type KeySignatureSpec,
  type MelodyNote,
  type Section,
  type SectionType,
  type SongProject,
  type TimeSignatureSpec,
  type TrackSettings,
} from '../types/music';
import { createDemoProject, db } from './db';
import {
  deleteProjectOnServer,
  fetchDriveSyncStatus,
  fetchServerProjects,
  pushProjectToServer,
  triggerDriveSyncNow,
  type DriveSyncStatus,
} from './syncService';
import {
  applyBarsPaste,
  extractBarsSlice,
  type BarClipboard,
  type CopyTarget,
} from '../theory/barCopy';
import {
  clampGroupPitchDelta,
  clampGroupTickDelta,
  invertSelectedNoteIds,
  selectFollowingNoteIds,
  selectPrecedingNoteIds,
} from '../theory/noteSelection';

export type EditorTool = 'pan' | 'pencil' | 'select' | 'eraser';
export type PlayScope = 'section' | 'all';

const MAX_HISTORY = 50;

export const SECTION_PRESETS: { type: SectionType; name: string; color: string; defaultBars: number }[] = [
  { type: 'intro', name: 'Intro', color: '#8b5cf6', defaultBars: 4 },
  { type: 'verse', name: 'Aメロ', color: '#38bdf8', defaultBars: 4 },
  { type: 'pre_chorus', name: 'Bメロ', color: '#f59e0b', defaultBars: 4 },
  { type: 'chorus', name: 'サビ', color: '#f43f5e', defaultBars: 4 },
  { type: 'interlude', name: '間奏', color: '#10b981', defaultBars: 4 },
  { type: 'bridge', name: 'Bridge', color: '#ec4899', defaultBars: 4 },
  { type: 'outro', name: 'Outro', color: '#64748b', defaultBars: 4 },
];

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let serverSyncTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSave(
  project: SongProject,
  onDriveStatus?: (status: DriveSyncStatus) => void
) {
  if (saveTimer) clearTimeout(saveTimer);
  const snapshot = structuredClone(project);
  saveTimer = setTimeout(() => {
    db.projects.put(snapshot).catch((err) => {
      console.error('Failed to auto-save project:', err);
    });
  }, 200);

  // Sync to local Ubuntu server -> auto-backups to Google Drive via rclone
  if (serverSyncTimer) clearTimeout(serverSyncTimer);
  serverSyncTimer = setTimeout(async () => {
    const status = await pushProjectToServer(snapshot);
    if (status && onDriveStatus) {
      onDriveStatus(status);
      // Poll once after server's 8s debounce window to refresh "synced" timestamp
      window.setTimeout(async () => {
        const updated = await fetchDriveSyncStatus();
        if (updated) onDriveStatus(updated);
      }, 10500);
    }
  }, 600);
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

interface ProjectStoreState {
  initialized: boolean;
  projects: SongProject[];
  currentProjectId: string | null;
  activeSectionId: string | null;

  // Undo / Redo for current project
  past: SongProject[];
  future: SongProject[];

  // Editor UI states
  tool: EditorTool;
  gridTicks: GridTicks;
  scaleSnap: boolean;
  scaleFold: boolean;
  scrollMovesPlayhead: boolean;
  selectedNoteIds: string[];
  lastNoteDuration: number;
  lastChordDurationBars: number;
  playScope: PlayScope;
  loopEnabled: boolean;
  metronomeEnabled: boolean;
  isPlaying: boolean;
  playheadTick: number; // ticks within activeSection

  // Cloud & Google Drive backup status
  driveSync: DriveSyncStatus;

  // Bar range clipboard (chords / melody / both)
  barClipboard: BarClipboard | null;

  // Lifecycle
  init: () => Promise<void>;
  syncNowWithDrive: () => Promise<boolean>;
  openProject: (id: string) => void;
  closeProject: () => void;
  createProject: (params: {
    title: string;
    bpm: number;
    timeSignature: TimeSignatureSpec;
    defaultKey: KeySignatureSpec;
  }) => Promise<SongProject>;
  duplicateProject: (id: string) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  importProjectJson: (jsonStr: string) => Promise<SongProject>;

  // Helpers
  getCurrentProject: () => SongProject | null;
  getActiveSection: () => Section | null;
  getEffectiveKey: () => KeySignatureSpec;

  // Undo/Redo
  undo: () => void;
  redo: () => void;

  // Mutators (auto-saved + undoable)
  mutateCurrentProject: (recipe: (draft: SongProject) => void, recordHistory?: boolean) => void;

  // Project settings
  updateProjectMeta: (patch: Partial<Pick<SongProject, 'title' | 'memo' | 'bpm' | 'timeSignature' | 'defaultKey'>>) => void;
  updateTrackSettings: (recipe: (tracks: TrackSettings) => void) => void;

  // Section actions
  setActiveSection: (sectionId: string) => void;
  addSection: (presetType: SectionType, customName?: string, bars?: number) => void;
  updateSection: (sectionId: string, patch: Partial<Pick<Section, 'name' | 'color' | 'bars' | 'keyOverride'>>) => void;
  duplicateSection: (sectionId: string) => void;
  moveSection: (sectionId: string, direction: -1 | 1) => void;
  deleteSection: (sectionId: string) => void;

  // Chord actions
  upsertChord: (chord: Omit<ChordEvent, 'id'> & { id?: string }) => void;
  updateChordDuration: (chordId: string, durationTick: number) => void;
  moveChord: (chordId: string, startTick: number) => void;
  updateChordTiming: (
    chordId: string,
    patch: { startTick?: number; durationTick?: number }
  ) => void;
  deleteChord: (chordId: string) => void;
  replaceSectionChords: (chords: ChordEvent[]) => void;

  // Melody note actions
  addNote: (note: Omit<MelodyNote, 'id'>) => MelodyNote | null;
  updateNotes: (updater: (notes: MelodyNote[]) => void, recordHistory?: boolean) => void;
  deleteNotes: (ids: string[]) => void;
  selectFollowingNotes: () => void;
  selectPrecedingNotes: () => void;
  invertNoteSelection: () => void;
  selectAllNotes: () => void;
  clearNoteSelection: () => void;
  shiftSelectedNotesTime: (deltaTicks: number) => void;
  transposeSelectedNotes: (semitones: number) => void;
  duplicateSelectedNotesWithOffset: (tickOffset: number, semitoneOffset: number) => void;
  setSelectedNotesVelocity: (velocity: number) => void;
  setSelectedNotesDuration: (durationTick: number) => void;

  // Bar copy & paste actions (chords / melody / both)
  copyBarRange: (startBar: number, endBar: number, target: CopyTarget) => BarClipboard | null;
  pasteBarClipboard: (destStartBar: number, pasteTarget?: CopyTarget) => void;
  repeatBarRangeImmediately: (startBar: number, endBar: number, target: CopyTarget) => void;

  // Editor UI actions
  setTool: (tool: EditorTool) => void;
  setGridTicks: (grid: GridTicks) => void;
  setScaleSnap: (snap: boolean) => void;
  setScaleFold: (fold: boolean) => void;
  setScrollMovesPlayhead: (enabled: boolean) => void;
  setSelectedNoteIds: (ids: string[]) => void;
  setLastNoteDuration: (ticks: number) => void;
  setLastChordDurationBars: (bars: number) => void;
  setPlayScope: (scope: PlayScope) => void;
  setLoopEnabled: (enabled: boolean) => void;
  setMetronomeEnabled: (enabled: boolean) => void;
  setPlaybackState: (isPlaying: boolean, playheadTick?: number) => void;
  setPlayheadTick: (tick: number) => void;
}

export const useProjectStore = create<ProjectStoreState>((set, get) => ({
  initialized: false,
  projects: [],
  currentProjectId: null,
  activeSectionId: null,
  past: [],
  future: [],

  tool: 'pencil',
  gridTicks: 240, // 1/8 note default
  scaleSnap: true, // Scale input constraint ON by default
  scaleFold: false, // Toggleable scale-only rows mode
  scrollMovesPlayhead: false, // Toggleable scroll -> playhead sync mode
  selectedNoteIds: [],
  lastNoteDuration: 480,
  lastChordDurationBars: 1, // Remembers last chosen chord length (supports 1/8-bar steps)
  playScope: 'section',
  loopEnabled: true,
  metronomeEnabled: false,
  isPlaying: false,
  playheadTick: 0,
  driveSync: {
    online: false,
    syncing: false,
    lastDriveSyncAt: null,
    lastDriveError: null,
  },
  barClipboard: null,

  init: async () => {
    if (get().initialized) return;
    let localProjects = await db.projects.orderBy('updatedAt').reverse().toArray();
    const serverRes = await fetchServerProjects();

    if (serverRes) {
      // Bidirectional merge by updatedAt (latest wins)
      const mergedMap = new Map<string, SongProject>();
      for (const lp of localProjects) mergedMap.set(lp.id, lp);

      for (const sp of serverRes.projects) {
        const local = mergedMap.get(sp.id);
        if (!local || String(sp.updatedAt) > String(local.updatedAt)) {
          mergedMap.set(sp.id, sp);
          await db.projects.put(sp);
        }
      }

      // Push any local-only or newer local projects up to server -> Google Drive
      const serverMap = new Map(serverRes.projects.map((p) => [p.id, p]));
      for (const p of mergedMap.values()) {
        const sp = serverMap.get(p.id);
        if (!sp || String(p.updatedAt) > String(sp.updatedAt)) {
          pushProjectToServer(p);
        }
      }

      localProjects = Array.from(mergedMap.values()).sort((a, b) =>
        String(b.updatedAt).localeCompare(String(a.updatedAt))
      );
      set({ driveSync: serverRes.drive });
    }

    if (localProjects.length === 0) {
      const demo = createDemoProject();
      await db.projects.put(demo);
      pushProjectToServer(demo);
      localProjects = [demo];
    }

    set({
      initialized: true,
      projects: localProjects,
    });
  },

  syncNowWithDrive: async () => {
    set((s) => ({ driveSync: { ...s.driveSync, syncing: true, lastDriveError: null } }));
    // Push all current local projects first so server has latest copies
    const projects = get().projects;
    for (const p of projects) {
      await pushProjectToServer(p);
    }
    const res = await triggerDriveSyncNow();
    if (!res) {
      set((s) => ({
        driveSync: {
          ...s.driveSync,
          online: false,
          syncing: false,
          lastDriveError: 'サーバーに接続できません（オフライン）',
        },
      }));
      return false;
    }
    set({ driveSync: res.drive });
    return res.ok;
  },

  openProject: (id) => {
    const proj = get().projects.find((p) => p.id === id);
    if (!proj) return;
    set({
      currentProjectId: proj.id,
      activeSectionId: proj.sections[0]?.id ?? null,
      past: [],
      future: [],
      selectedNoteIds: [],
      playheadTick: 0,
      isPlaying: false,
    });
  },

  closeProject: () => {
    set({
      currentProjectId: null,
      activeSectionId: null,
      past: [],
      future: [],
      selectedNoteIds: [],
      isPlaying: false,
      playheadTick: 0,
    });
  },

  createProject: async ({ title, bpm, timeSignature, defaultKey }) => {
    const now = new Date().toISOString();
    const firstSecId = makeId('sec');
    const project: SongProject = {
      id: makeId('proj'),
      title: title.trim() || '無題のスケッチ',
      memo: '',
      createdAt: now,
      updatedAt: now,
      ppq: PPQ,
      bpm,
      timeSignature,
      defaultKey,
      tracks: {
        chord: {
          instrument: 'electric_piano',
          volume: 0.72,
          muted: false,
          solo: false,
          accompanimentStyle: 'block',
          voicingMode: 'auto_voice_leading',
        },
        melody: {
          instrument: 'piano',
          volume: 0.88,
          muted: false,
          solo: false,
        },
      },
      sections: [
        {
          id: firstSecId,
          name: 'Aメロ',
          type: 'verse',
          color: '#38bdf8',
          bars: 4,
          keyOverride: null,
          chords: [],
          melodyNotes: [],
        },
      ],
    };
    await db.projects.put(project);
    pushProjectToServer(project).then((st) => st && set({ driveSync: st }));
    set((s) => ({
      projects: [project, ...s.projects],
      currentProjectId: project.id,
      activeSectionId: firstSecId,
      past: [],
      future: [],
      selectedNoteIds: [],
      playheadTick: 0,
    }));
    return project;
  },

  duplicateProject: async (id) => {
    const src = get().projects.find((p) => p.id === id);
    if (!src) return;
    const now = new Date().toISOString();
    const copy: SongProject = {
      ...structuredClone(src),
      id: makeId('proj'),
      title: `${src.title} (コピー)`,
      createdAt: now,
      updatedAt: now,
    };
    await db.projects.put(copy);
    pushProjectToServer(copy).then((st) => st && set({ driveSync: st }));
    set((s) => ({ projects: [copy, ...s.projects] }));
  },

  deleteProject: async (id) => {
    await db.projects.delete(id);
    deleteProjectOnServer(id).then((st) => st && set({ driveSync: st }));
    set((s) => ({
      projects: s.projects.filter((p) => p.id !== id),
      currentProjectId: s.currentProjectId === id ? null : s.currentProjectId,
    }));
  },

  importProjectJson: async (jsonStr) => {
    const parsed = JSON.parse(jsonStr) as SongProject;
    if (!parsed || !Array.isArray(parsed.sections) || parsed.sections.length === 0) {
      throw new Error('有効な PocketSketch プロジェクト JSON ではありません');
    }
    const now = new Date().toISOString();
    const imported: SongProject = {
      ...parsed,
      id: makeId('proj'),
      updatedAt: now,
    };
    await db.projects.put(imported);
    pushProjectToServer(imported).then((st) => st && set({ driveSync: st }));
    set((s) => ({ projects: [imported, ...s.projects] }));
    return imported;
  },

  getCurrentProject: () => {
    const { projects, currentProjectId } = get();
    if (!currentProjectId) return null;
    return projects.find((p) => p.id === currentProjectId) ?? null;
  },

  getActiveSection: () => {
    const proj = get().getCurrentProject();
    if (!proj) return null;
    const { activeSectionId } = get();
    return proj.sections.find((s) => s.id === activeSectionId) ?? proj.sections[0] ?? null;
  },

  getEffectiveKey: () => {
    const proj = get().getCurrentProject();
    const sec = get().getActiveSection();
    if (sec?.keyOverride) return sec.keyOverride;
    if (proj) return proj.defaultKey;
    return { root: 'C', scale: 'major' };
  },

  mutateCurrentProject: (recipe, recordHistory = true) => {
    const current = get().getCurrentProject();
    if (!current) return;

    const next = produce(current, (draft) => {
      recipe(draft);
      draft.updatedAt = new Date().toISOString();
    });

    if (next === current) return;

    scheduleSave(next, (driveSync) => set({ driveSync }));

    set((s) => ({
      projects: s.projects.map((p) => (p.id === next.id ? next : p)),
      past: recordHistory ? [...s.past.slice(-(MAX_HISTORY - 1)), current] : s.past,
      future: recordHistory ? [] : s.future,
    }));
  },

  undo: () => {
    const { past, future } = get();
    const current = get().getCurrentProject();
    if (!current || past.length === 0) return;
    const previous = past[past.length - 1];
    scheduleSave(previous, (driveSync) => set({ driveSync }));
    set((s) => ({
      projects: s.projects.map((p) => (p.id === previous.id ? previous : p)),
      past: s.past.slice(0, -1),
      future: [current, ...future].slice(0, MAX_HISTORY),
      activeSectionId: previous.sections.some((sec) => sec.id === s.activeSectionId)
        ? s.activeSectionId
        : previous.sections[0]?.id ?? null,
      selectedNoteIds: [],
    }));
  },

  redo: () => {
    const { future } = get();
    const current = get().getCurrentProject();
    if (!current || future.length === 0) return;
    const restored = future[0];
    scheduleSave(restored, (driveSync) => set({ driveSync }));
    set((s) => ({
      projects: s.projects.map((p) => (p.id === restored.id ? restored : p)),
      past: [...s.past, current].slice(-MAX_HISTORY),
      future: s.future.slice(1),
      activeSectionId: restored.sections.some((sec) => sec.id === s.activeSectionId)
        ? s.activeSectionId
        : restored.sections[0]?.id ?? null,
      selectedNoteIds: [],
    }));
  },

  updateProjectMeta: (patch) => {
    get().mutateCurrentProject((draft) => {
      Object.assign(draft, patch);
    });
  },

  updateTrackSettings: (recipe) => {
    get().mutateCurrentProject((draft) => {
      recipe(draft.tracks);
    }, false);
  },

  setActiveSection: (sectionId) => {
    set({
      activeSectionId: sectionId,
      selectedNoteIds: [],
      playheadTick: 0,
    });
  },

  addSection: (presetType, customName, bars) => {
    const preset = SECTION_PRESETS.find((p) => p.type === presetType) ?? SECTION_PRESETS[1];
    const newId = makeId('sec');
    get().mutateCurrentProject((draft) => {
      draft.sections.push({
        id: newId,
        name: customName?.trim() || preset.name,
        type: presetType,
        color: preset.color,
        bars: bars ?? preset.defaultBars,
        keyOverride: null,
        chords: [],
        melodyNotes: [],
      });
    });
    set({ activeSectionId: newId, selectedNoteIds: [], playheadTick: 0 });
  },

  updateSection: (sectionId, patch) => {
    get().mutateCurrentProject((draft) => {
      const sec = draft.sections.find((s) => s.id === sectionId);
      if (!sec) return;
      Object.assign(sec, patch);
      if (typeof patch.bars === 'number') {
        const maxTick = patch.bars * getTicksPerBar(draft.timeSignature, draft.ppq);
        sec.chords = sec.chords
          .filter((c) => c.startTick < maxTick)
          .map((c) => ({ ...c, durationTick: Math.min(c.durationTick, maxTick - c.startTick) }));
        sec.melodyNotes = sec.melodyNotes
          .filter((n) => n.startTick < maxTick)
          .map((n) => ({ ...n, durationTick: Math.min(n.durationTick, maxTick - n.startTick) }));
      }
    });
  },

  duplicateSection: (sectionId) => {
    const newId = makeId('sec');
    get().mutateCurrentProject((draft) => {
      const idx = draft.sections.findIndex((s) => s.id === sectionId);
      if (idx === -1) return;
      const src = current(draft.sections[idx]);
      const cloned: Section = {
        ...src,
        id: newId,
        name: `${src.name} 2`,
        keyOverride: src.keyOverride ? { ...src.keyOverride } : null,
        chords: src.chords.map((c) => ({ ...c, tensions: [...c.tensions], id: makeId('ch') })),
        melodyNotes: src.melodyNotes.map((n) => ({ ...n, id: makeId('mn') })),
      };
      draft.sections.splice(idx + 1, 0, cloned);
    });
    set({ activeSectionId: newId, selectedNoteIds: [] });
  },

  moveSection: (sectionId, direction) => {
    get().mutateCurrentProject((draft) => {
      const idx = draft.sections.findIndex((s) => s.id === sectionId);
      const target = idx + direction;
      if (idx === -1 || target < 0 || target >= draft.sections.length) return;
      const [item] = draft.sections.splice(idx, 1);
      draft.sections.splice(target, 0, item);
    });
  },

  deleteSection: (sectionId) => {
    const proj = get().getCurrentProject();
    if (!proj || proj.sections.length <= 1) return;
    let nextActive = get().activeSectionId;
    get().mutateCurrentProject((draft) => {
      const idx = draft.sections.findIndex((s) => s.id === sectionId);
      if (idx === -1) return;
      draft.sections.splice(idx, 1);
      if (nextActive === sectionId) {
        nextActive = draft.sections[Math.max(0, idx - 1)]?.id ?? draft.sections[0]?.id ?? null;
      }
    });
    set({ activeSectionId: nextActive, selectedNoteIds: [], playheadTick: 0 });
  },

  upsertChord: (chordInput) => {
    const sec = get().getActiveSection();
    if (!sec) return;
    get().mutateCurrentProject((draft) => {
      const targetSec = draft.sections.find((s) => s.id === sec.id);
      if (!targetSec) return;
      const ticksPerBar = getTicksPerBar(draft.timeSignature, draft.ppq);
      const minStep = Math.max(60, Math.round(ticksPerBar / 8));
      const maxTick = targetSec.bars * ticksPerBar;
      const id = chordInput.id ?? makeId('ch');
      const startTick = Math.max(0, Math.min(maxTick - minStep, chordInput.startTick));
      const durationTick = Math.max(minStep, Math.min(maxTick - startTick, chordInput.durationTick));
      const endTick = startTick + durationTick;

      // Remove or trim overlapping chords cleanly
      const updated: ChordEvent[] = [];
      for (const existing of targetSec.chords) {
        if (existing.id === id) continue;
        const exEnd = existing.startTick + existing.durationTick;
        if (exEnd <= startTick || existing.startTick >= endTick) {
          updated.push(existing);
        } else if (existing.startTick < startTick) {
          updated.push({ ...existing, durationTick: startTick - existing.startTick });
        } else if (exEnd > endTick) {
          updated.push({
            ...existing,
            startTick: endTick,
            durationTick: exEnd - endTick,
          });
        }
      }

      updated.push({
        ...chordInput,
        id,
        startTick,
        durationTick,
      });
      updated.sort((a, b) => a.startTick - b.startTick);
      targetSec.chords = updated;
    });
  },

  updateChordDuration: (chordId, durationTick) => {
    get().updateChordTiming(chordId, { durationTick });
  },

  moveChord: (chordId, startTick) => {
    get().updateChordTiming(chordId, { startTick });
  },

  updateChordTiming: (chordId, patch) => {
    const sec = get().getActiveSection();
    if (!sec) return;
    get().mutateCurrentProject((draft) => {
      const targetSec = draft.sections.find((s) => s.id === sec.id);
      if (!targetSec) return;
      const target = targetSec.chords.find((c) => c.id === chordId);
      if (!target) return;

      const ticksPerBar = getTicksPerBar(draft.timeSignature, draft.ppq);
      const minStep = Math.max(60, Math.round(ticksPerBar / 8));
      const maxTick = targetSec.bars * ticksPerBar;
      const nextStart = Math.max(
        0,
        Math.min(maxTick - minStep, patch.startTick ?? target.startTick)
      );
      const nextDur = Math.max(
        minStep,
        Math.min(maxTick - nextStart, patch.durationTick ?? target.durationTick)
      );
      const nextEnd = nextStart + nextDur;

      // Resolve overlaps cleanly with other chords
      const updated: ChordEvent[] = [];
      for (const existing of targetSec.chords) {
        if (existing.id === chordId) continue;
        const exEnd = existing.startTick + existing.durationTick;
        if (exEnd <= nextStart || existing.startTick >= nextEnd) {
          updated.push(existing);
        } else if (existing.startTick < nextStart) {
          updated.push({ ...existing, durationTick: nextStart - existing.startTick });
        } else if (exEnd > nextEnd) {
          updated.push({
            ...existing,
            startTick: nextEnd,
            durationTick: exEnd - nextEnd,
          });
        }
      }

      updated.push({
        ...target,
        startTick: nextStart,
        durationTick: nextDur,
      });
      updated.sort((a, b) => a.startTick - b.startTick);
      targetSec.chords = updated;
    });
  },

  deleteChord: (chordId) => {
    const sec = get().getActiveSection();
    if (!sec) return;
    get().mutateCurrentProject((draft) => {
      const targetSec = draft.sections.find((s) => s.id === sec.id);
      if (!targetSec) return;
      targetSec.chords = targetSec.chords.filter((c) => c.id !== chordId);
    });
  },

  replaceSectionChords: (chords) => {
    const sec = get().getActiveSection();
    if (!sec) return;
    get().mutateCurrentProject((draft) => {
      const targetSec = draft.sections.find((s) => s.id === sec.id);
      if (!targetSec) return;
      targetSec.chords = chords;
    });
  },

  addNote: (noteInput) => {
    const sec = get().getActiveSection();
    if (!sec) return null;
    const newNote: MelodyNote = {
      ...noteInput,
      id: makeId('mn'),
    };
    get().mutateCurrentProject((draft) => {
      const targetSec = draft.sections.find((s) => s.id === sec.id);
      if (!targetSec) return;
      targetSec.melodyNotes.push(newNote);
    });
    set({ selectedNoteIds: [newNote.id], lastNoteDuration: newNote.durationTick });
    return newNote;
  },

  updateNotes: (updater, recordHistory = true) => {
    const sec = get().getActiveSection();
    if (!sec) return;
    get().mutateCurrentProject((draft) => {
      const targetSec = draft.sections.find((s) => s.id === sec.id);
      if (!targetSec) return;
      updater(targetSec.melodyNotes);
    }, recordHistory);
  },

  deleteNotes: (ids) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    get().updateNotes((notes) => {
      for (let i = notes.length - 1; i >= 0; i--) {
        if (idSet.has(notes[i].id)) notes.splice(i, 1);
      }
    });
    set((s) => ({ selectedNoteIds: s.selectedNoteIds.filter((id) => !idSet.has(id)) }));
  },

  selectFollowingNotes: () => {
    const sec = get().getActiveSection();
    if (!sec) return;
    const nextIds = selectFollowingNoteIds(sec.melodyNotes, get().selectedNoteIds);
    set({ selectedNoteIds: nextIds });
  },

  selectPrecedingNotes: () => {
    const sec = get().getActiveSection();
    if (!sec) return;
    const nextIds = selectPrecedingNoteIds(sec.melodyNotes, get().selectedNoteIds);
    set({ selectedNoteIds: nextIds });
  },

  invertNoteSelection: () => {
    const sec = get().getActiveSection();
    if (!sec) return;
    const nextIds = invertSelectedNoteIds(sec.melodyNotes, get().selectedNoteIds);
    set({ selectedNoteIds: nextIds });
  },

  selectAllNotes: () => {
    const sec = get().getActiveSection();
    if (!sec) return;
    set({ selectedNoteIds: sec.melodyNotes.map((n) => n.id) });
  },

  clearNoteSelection: () => {
    set({ selectedNoteIds: [] });
  },

  shiftSelectedNotesTime: (deltaTicks) => {
    const proj = get().getCurrentProject();
    const sec = get().getActiveSection();
    const ids = get().selectedNoteIds;
    if (!proj || !sec || ids.length === 0 || deltaTicks === 0) return;
    const maxTick = sec.bars * getTicksPerBar(proj.timeSignature, proj.ppq);
    const safeDelta = clampGroupTickDelta(sec.melodyNotes, ids, deltaTicks, maxTick);
    if (safeDelta === 0) return;
    const idSet = new Set(ids);
    get().updateNotes((notes) => {
      for (const n of notes) {
        if (idSet.has(n.id)) {
          n.startTick = Math.max(0, Math.min(maxTick - n.durationTick, n.startTick + safeDelta));
        }
      }
    });
  },

  transposeSelectedNotes: (semitones) => {
    const sec = get().getActiveSection();
    const ids = get().selectedNoteIds;
    if (!sec || ids.length === 0 || semitones === 0) return;
    const safeDelta = clampGroupPitchDelta(sec.melodyNotes, ids, semitones, 48, 91);
    if (safeDelta === 0) return;
    const idSet = new Set(ids);
    get().updateNotes((notes) => {
      for (const n of notes) {
        if (idSet.has(n.id)) {
          n.midi = Math.max(48, Math.min(91, n.midi + safeDelta));
        }
      }
    });
  },

  duplicateSelectedNotesWithOffset: (tickOffset, semitoneOffset) => {
    const proj = get().getCurrentProject();
    const sec = get().getActiveSection();
    const ids = get().selectedNoteIds;
    if (!proj || !sec || ids.length === 0) return;
    const maxTick = sec.bars * getTicksPerBar(proj.timeSignature, proj.ppq);
    const idSet = new Set(ids);
    const newIds: string[] = [];

    get().updateNotes((notes) => {
      const toAdd: MelodyNote[] = [];
      for (const n of notes) {
        if (!idSet.has(n.id)) continue;
        const start = Math.max(0, Math.min(maxTick - 120, n.startTick + tickOffset));
        const dur = Math.min(n.durationTick, maxTick - start);
        const newId = makeId('mn');
        newIds.push(newId);
        toAdd.push({
          ...n,
          id: newId,
          startTick: start,
          durationTick: Math.max(120, dur),
          midi: Math.max(36, Math.min(96, n.midi + semitoneOffset)),
        });
      }
      notes.push(...toAdd);
    });
    if (newIds.length > 0) set({ selectedNoteIds: newIds });
  },

  setSelectedNotesVelocity: (velocity) => {
    const ids = get().selectedNoteIds;
    if (ids.length === 0) return;
    const v = Math.max(10, Math.min(127, Math.round(velocity)));
    const idSet = new Set(ids);
    get().updateNotes((notes) => {
      for (const n of notes) {
        if (idSet.has(n.id)) n.velocity = v;
      }
    });
  },

  setSelectedNotesDuration: (durationTick) => {
    const proj = get().getCurrentProject();
    const sec = get().getActiveSection();
    const ids = get().selectedNoteIds;
    if (!proj || !sec || ids.length === 0) return;
    const maxTick = sec.bars * getTicksPerBar(proj.timeSignature, proj.ppq);
    const dur = Math.max(60, Math.round(durationTick));
    const idSet = new Set(ids);
    get().updateNotes((notes) => {
      for (const n of notes) {
        if (idSet.has(n.id)) {
          n.durationTick = Math.max(60, Math.min(maxTick - n.startTick, dur));
        }
      }
    });
    set({ lastNoteDuration: dur });
  },

  copyBarRange: (startBar, endBar, target) => {
    const proj = get().getCurrentProject();
    const sec = get().getActiveSection();
    if (!proj || !sec) return null;
    const clip = extractBarsSlice(sec, startBar, endBar, target, proj.timeSignature, proj.ppq);
    set({ barClipboard: clip });
    return clip;
  },

  pasteBarClipboard: (destStartBar, pasteTarget) => {
    const clip = get().barClipboard;
    const sec = get().getActiveSection();
    if (!clip || !sec) return;
    const effectiveTarget = pasteTarget ?? clip.target;
    get().mutateCurrentProject((draft) => {
      const idx = draft.sections.findIndex((s) => s.id === sec.id);
      if (idx === -1) return;
      draft.sections[idx] = applyBarsPaste(
        current(draft.sections[idx]),
        clip,
        destStartBar,
        effectiveTarget,
        current(draft.timeSignature),
        makeId,
        draft.ppq
      );
    });
    set({ selectedNoteIds: [] });
  },

  repeatBarRangeImmediately: (startBar, endBar, target) => {
    const proj = get().getCurrentProject();
    const sec = get().getActiveSection();
    if (!proj || !sec) return;
    const clip = extractBarsSlice(sec, startBar, endBar, target, proj.timeSignature, proj.ppq);
    const safeEnd = Math.max(1, Math.min(sec.bars, Math.max(startBar, endBar)));
    const destStartBar = safeEnd + 1;
    set({ barClipboard: clip });
    get().mutateCurrentProject((draft) => {
      const idx = draft.sections.findIndex((s) => s.id === sec.id);
      if (idx === -1) return;
      draft.sections[idx] = applyBarsPaste(
        current(draft.sections[idx]),
        clip,
        destStartBar,
        target,
        current(draft.timeSignature),
        makeId,
        draft.ppq
      );
    });
    set({ selectedNoteIds: [] });
  },

  setTool: (tool) => set({ tool }),
  setGridTicks: (gridTicks) => set({ gridTicks }),
  setScaleSnap: (scaleSnap) => set({ scaleSnap }),
  setScaleFold: (scaleFold) => set({ scaleFold }),
  setScrollMovesPlayhead: (scrollMovesPlayhead) => set({ scrollMovesPlayhead }),
  setSelectedNoteIds: (selectedNoteIds) => set({ selectedNoteIds }),
  setLastNoteDuration: (lastNoteDuration) => set({ lastNoteDuration }),
  setLastChordDurationBars: (lastChordDurationBars) => set({ lastChordDurationBars }),
  setPlayScope: (playScope) => set({ playScope }),
  setLoopEnabled: (loopEnabled) => set({ loopEnabled }),
  setMetronomeEnabled: (metronomeEnabled) => set({ metronomeEnabled }),
  setPlaybackState: (isPlaying, playheadTick) =>
    set((s) => ({
      isPlaying,
      playheadTick: typeof playheadTick === 'number' ? playheadTick : s.playheadTick,
    })),
  setPlayheadTick: (playheadTick) => set({ playheadTick }),
}));

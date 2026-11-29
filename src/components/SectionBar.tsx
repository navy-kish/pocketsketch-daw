import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  Plus,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import { SECTION_PRESETS, useProjectStore } from '../store/useProjectStore';
import { ROOT_NOTES, type RootNote, type ScaleId, type Section } from '../types/music';
import { SCALE_DEFINITIONS } from '../theory/scales';

const SECTION_COLORS = [
  '#38bdf8',
  '#8b5cf6',
  '#f59e0b',
  '#f43f5e',
  '#10b981',
  '#ec4899',
  '#06b6d4',
  '#64748b',
];

export const SectionBar: React.FC = () => {
  const project = useProjectStore((s) => s.getCurrentProject());
  const activeSectionId = useProjectStore((s) => s.activeSectionId);
  const {
    setActiveSection,
    addSection,
    updateSection,
    duplicateSection,
    moveSection,
    deleteSection,
  } = useProjectStore();

  const [showAddMenu, setShowAddMenu] = useState(false);
  const [editingSection, setEditingSection] = useState<Section | null>(null);

  if (!project) return null;

  const activeSec = project.sections.find((s) => s.id === activeSectionId) ?? project.sections[0];

  return (
    <>
      <div className="flex items-center gap-1.5 border-b border-slate-800 bg-slate-900/90 px-2.5 py-1.5">
        <div className="no-scrollbar flex flex-1 items-center gap-1.5 overflow-x-auto">
          {project.sections.map((sec) => {
            const isActive = sec.id === activeSec?.id;
            return (
              <div
                key={sec.id}
                onClick={() => setActiveSection(sec.id)}
                className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                  isActive
                    ? 'bg-slate-800 text-white ring-1 ring-sky-400/70'
                    : 'bg-slate-950/60 text-slate-400 hover:text-slate-200'
                }`}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: sec.color }}
                />
                <span>{sec.name}</span>
                <span className="text-[10px] font-normal text-slate-400">{sec.bars}小節</span>
                {sec.keyOverride && (
                  <span className="rounded bg-amber-500/20 px-1 text-[9px] text-amber-300">
                    転調
                  </span>
                )}
                {isActive && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingSection(sec);
                    }}
                    className="ml-0.5 rounded p-0.5 text-slate-400 hover:bg-slate-700 hover:text-white"
                    title="セクション設定"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setShowAddMenu(true)}
          className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-sky-300 active:scale-95"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>セクション</span>
        </button>
      </div>

      {/* Add Section Sheet */}
      {showAddMenu && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 sm:items-center sm:p-4"
          onClick={() => setShowAddMenu(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl border border-slate-700 bg-slate-900 p-5 sm:rounded-3xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">セクションを追加</h3>
              <button
                type="button"
                onClick={() => setShowAddMenu(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {SECTION_PRESETS.map((preset) => (
                <button
                  key={preset.type}
                  type="button"
                  onClick={() => {
                    addSection(preset.type, preset.name, preset.defaultBars);
                    setShowAddMenu(false);
                  }}
                  className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/80 px-3 py-3 text-left text-sm font-medium text-slate-100 hover:border-sky-500/50 active:scale-95"
                >
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: preset.color }}
                  />
                  <span>{preset.name}</span>
                  <span className="ml-auto text-[11px] text-slate-500">{preset.defaultBars}小節</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Edit Section Modal */}
      {editingSection && (
        <SectionEditModal
          section={
            project.sections.find((s) => s.id === editingSection.id) ?? editingSection
          }
          index={project.sections.findIndex((s) => s.id === editingSection.id)}
          totalCount={project.sections.length}
          defaultKey={project.defaultKey}
          onClose={() => setEditingSection(null)}
          onUpdate={(patch) => updateSection(editingSection.id, patch)}
          onDuplicate={() => {
            duplicateSection(editingSection.id);
            setEditingSection(null);
          }}
          onMove={(dir) => moveSection(editingSection.id, dir)}
          onDelete={() => {
            deleteSection(editingSection.id);
            setEditingSection(null);
          }}
        />
      )}
    </>
  );
};

interface SectionEditModalProps {
  section: Section;
  index: number;
  totalCount: number;
  defaultKey: { root: RootNote; scale: ScaleId };
  onClose: () => void;
  onUpdate: (patch: Partial<Pick<Section, 'name' | 'color' | 'bars' | 'keyOverride'>>) => void;
  onDuplicate: () => void;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
}

const SectionEditModal: React.FC<SectionEditModalProps> = ({
  section,
  index,
  totalCount,
  defaultKey,
  onClose,
  onUpdate,
  onDuplicate,
  onMove,
  onDelete,
}) => {
  const [name, setName] = useState(section.name);
  const [useOverride, setUseOverride] = useState(Boolean(section.keyOverride));
  const [overrideRoot, setOverrideRoot] = useState<RootNote>(
    section.keyOverride?.root ?? defaultKey.root
  );
  const [overrideScale, setOverrideScale] = useState<ScaleId>(
    section.keyOverride?.scale ?? defaultKey.scale
  );

  const applyKeyOverride = (enabled: boolean, r: RootNote, sc: ScaleId) => {
    setUseOverride(enabled);
    setOverrideRoot(r);
    setOverrideScale(sc);
    onUpdate({ keyOverride: enabled ? { root: r, scale: sc } : null });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl border border-slate-700 bg-slate-900 p-5 sm:rounded-3xl"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-white">セクション設定</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <label className="mb-1 block text-xs text-slate-400">セクション名（Logicのマーカー名になります）</label>
            <input
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                onUpdate({ name: e.target.value || section.name });
              }}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-sky-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-slate-400">小節数</label>
              <div className="flex items-center gap-1.5">
                {[2, 4, 8, 12, 16].map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => onUpdate({ bars: b })}
                    className={`flex-1 rounded-lg py-1.5 text-xs font-semibold ${
                      section.bars === b
                        ? 'bg-sky-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {b}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">並び替え</label>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={index <= 0}
                  onClick={() => onMove(-1)}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-slate-800 py-1.5 text-xs text-slate-200 disabled:opacity-30"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> 前へ
                </button>
                <button
                  type="button"
                  disabled={index >= totalCount - 1}
                  onClick={() => onMove(1)}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-slate-800 py-1.5 text-xs text-slate-200 disabled:opacity-30"
                >
                  後へ <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs text-slate-400">カラー</label>
            <div className="flex gap-2">
              {SECTION_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onUpdate({ color: c })}
                  className={`h-7 w-7 rounded-full transition ${
                    section.color === c ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-slate-900' : ''
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>

          {/* Section Modulation / Key Override */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <label className="flex items-center justify-between text-xs font-semibold text-slate-200">
              <span>このセクションだけ転調する</span>
              <input
                type="checkbox"
                checked={useOverride}
                onChange={(e) => applyKeyOverride(e.target.checked, overrideRoot, overrideScale)}
                className="h-4 w-4 accent-sky-500"
              />
            </label>
            {useOverride && (
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <select
                  value={overrideRoot}
                  onChange={(e) =>
                    applyKeyOverride(true, e.target.value as RootNote, overrideScale)
                  }
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white"
                >
                  {ROOT_NOTES.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
                <select
                  value={overrideScale}
                  onChange={(e) =>
                    applyKeyOverride(true, overrideRoot, e.target.value as ScaleId)
                  }
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white"
                >
                  {SCALE_DEFINITIONS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.jaName}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={onDuplicate}
              className="flex items-center gap-1.5 rounded-xl bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <Copy className="h-3.5 w-3.5" /> セクション複製
            </button>
            <button
              type="button"
              disabled={totalCount <= 1}
              onClick={onDelete}
              className="flex items-center gap-1.5 rounded-xl bg-rose-950/80 px-3.5 py-2 text-xs font-medium text-rose-300 disabled:opacity-30"
            >
              <Trash2 className="h-3.5 w-3.5" /> 削除
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

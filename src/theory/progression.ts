import type { ChordCandidate, ChordEvent, KeySignatureSpec } from '../types/music';
import { getDiatonicChords, noteNameToPitchClass, SCALE_MAP } from './scales';
import { getBorrowedChordGroups } from './borrowed';

export type HarmonicFunction = 'T' | 'SD' | 'D' | 'SDM' | 'PASS';

export interface HarmonicFunctionMeta {
  code: HarmonicFunction;
  shortLabel: string;
  jaLabel: string;
}

export const HARMONIC_FUNCTION_META: Record<HarmonicFunction, HarmonicFunctionMeta> = {
  T: { code: 'T', shortLabel: 'T', jaLabel: 'トニック（安定）' },
  SD: { code: 'SD', shortLabel: 'SD', jaLabel: 'サブドミナント（展開）' },
  D: { code: 'D', shortLabel: 'D', jaLabel: 'ドミナント（緊張→解決）' },
  SDM: { code: 'SDM', shortLabel: 'SDM', jaLabel: 'サブドミマイナー（切ない借用）' },
  PASS: { code: 'PASS', shortLabel: '経過', jaLabel: '経過和音' },
};

export interface SuggestedChord {
  candidate: ChordCandidate;
  fn: HarmonicFunction;
  reason: string;
  priority: 'primary' | 'borrowed' | 'alternative';
}

/**
 * Classifies a chord (diatonic or borrowed) into its functional harmony role
 * within the current key.
 */
export function classifyChordFunction(
  chord: Pick<ChordEvent, 'root' | 'quality' | 'isBorrowed' | 'borrowCategory'>,
  key: KeySignatureSpec
): HarmonicFunction {
  const rootPc = noteNameToPitchClass(key.root);
  const chordPc = noteNameToPitchClass(chord.root);
  const semi = (chordPc - rootPc + 12) % 12;
  const isMinorKey = SCALE_MAP[key.scale].isMinorLike;

  if (chord.borrowCategory === 'secondary_dominant' || chord.borrowCategory === 'tritone_sub') {
    return 'D';
  }
  if (chord.borrowCategory === 'passing_dim_aug') {
    return chord.quality === 'aug' ? 'D' : 'PASS';
  }

  // Borrowed modal interchange chords
  if (chord.isBorrowed) {
    if (!isMinorKey) {
      // Major key SDM chords: ivm (5), bVI (8), bVII (10), ii°/m7b5 (2), bIII (3), bII (1)
      if ([1, 2, 3, 5, 8, 10].includes(semi)) return 'SDM';
      if (semi === 7 && chord.quality === '7') return 'D';
    } else {
      if (semi === 7 && (chord.quality === '' || chord.quality === '7')) return 'D';
      if (semi === 0 && (chord.quality === '' || chord.quality === 'maj7')) return 'T';
      if ([1, 2, 5].includes(semi)) return 'SD';
    }
  }

  if (!isMinorKey) {
    // Major-like scales
    if (semi === 0 || semi === 4 || semi === 9) return 'T'; // I, iii, vi
    if (semi === 2 || semi === 5) return 'SD'; // ii, IV
    if (semi === 7 || semi === 11) return 'D'; // V, vii°
    if (semi === 10 || semi === 8) return 'SDM';
  } else {
    // Minor-like scales
    if (semi === 0 || semi === 3 || semi === 8) return 'T'; // i, bIII, bVI
    if (semi === 2 || semi === 5) return 'SD'; // ii°, iv (or IV in dorian)
    if (semi === 7 || semi === 10 || semi === 11) return 'D'; // v/V, bVII, vii°
    if (semi === 1) return 'SDM';
  }

  return 'SD';
}

export function getDiatonicDegreeFunction(
  degreeIndex: number,
  key: KeySignatureSpec
): HarmonicFunction {
  const isMinorKey = SCALE_MAP[key.scale].isMinorLike;
  if (!isMinorKey) {
    const map: HarmonicFunction[] = ['T', 'SD', 'T', 'SD', 'D', 'T', 'D'];
    return map[degreeIndex] ?? 'T';
  }
  const map: HarmonicFunction[] = ['T', 'SD', 'T', 'SD', 'D', 'T', 'D'];
  return map[degreeIndex] ?? 'T';
}

/**
 * Recommends musically natural next chords (both diatonic and borrowed)
 * based on functional harmony flow from the preceding chord.
 */
export function getNextChordSuggestions(
  prevChord: ChordEvent | null,
  key: KeySignatureSpec,
  useSevenths: boolean
): {
  prevSummary: string;
  flowHint: string;
  suggestions: SuggestedChord[];
} {
  const diatonic = getDiatonicChords(key, useSevenths);
  const borrowedAll = getBorrowedChordGroups(key, useSevenths).flatMap((g) => g.chords);
  const rootPc = noteNameToPitchClass(key.root);
  const isMinorKey = SCALE_MAP[key.scale].isMinorLike;

  const findDiatonic = (idx: number) => diatonic[idx] ?? null;
  const findBorrowedBySemiAndQuality = (semi: number, qualities?: string[]) =>
    borrowedAll.find((c) => {
      const pc = noteNameToPitchClass(c.root);
      const s = (pc - rootPc + 12) % 12;
      if (s !== ((semi % 12) + 12) % 12) return false;
      return !qualities || qualities.includes(c.quality);
    }) ?? null;

  const suggestions: SuggestedChord[] = [];
  const seen = new Set<string>();

  const push = (
    cand: ChordCandidate | null,
    reason: string,
    priority: SuggestedChord['priority']
  ) => {
    if (!cand) return;
    const k = `${noteNameToPitchClass(cand.root)}:${cand.quality}`;
    if (seen.has(k)) return;
    seen.add(k);
    suggestions.push({
      candidate: cand,
      fn: classifyChordFunction(cand, key),
      reason,
      priority,
    });
  };

  // Case 0: Start of progression (no preceding chord)
  if (!prevChord) {
    push(findDiatonic(0), '王道スタート (T)', 'primary');
    push(findDiatonic(3), '王道・丸サ開始 (SD)', 'primary');
    push(findDiatonic(5), '切ない・小室開始 (T)', 'primary');
    push(findDiatonic(1), 'おしゃれ開始 (SD)', 'alternative');
    if (!isMinorKey) {
      push(findBorrowedBySemiAndQuality(8), '劇的スタート (借用♭VI)', 'borrowed');
    } else {
      push(findBorrowedBySemiAndQuality(7, ['7', '']), '緊張スタート (借用V7)', 'borrowed');
    }
    return {
      prevSummary: '曲・セクションの開始',
      flowHint: 'まずは T（安定）や SD（展開）から始めると自然に流れます',
      suggestions,
    };
  }

  const prevPc = noteNameToPitchClass(prevChord.root);
  const prevSemi = (prevPc - rootPc + 12) % 12;
  const prevFn = classifyChordFunction(prevChord, key);

  // Special Case A: Preceding chord is Secondary Dominant (V7/x) -> resolve down a 5th!
  if (prevChord.borrowCategory === 'secondary_dominant') {
    const resolvePc = (prevPc + 5) % 12;
    const targetDiatonic = diatonic.find((c) => noteNameToPitchClass(c.root) === resolvePc) ?? null;
    push(targetDiatonic, 'セカンダリー王道解決 (5度下行)', 'primary');
    // Deceptive resolution up a semitone (e.g. E7 -> Fmaj7)
    const deceptivePc = (prevPc + 1) % 12;
    const deceptiveDiatonic =
      diatonic.find((c) => noteNameToPitchClass(c.root) === deceptivePc) ?? null;
    push(deceptiveDiatonic, '切ない偽解決 (半音上行)', 'alternative');
    // Extended dominant chain (V7 -> V7 down a 5th)
    const chainDom =
      borrowedAll.find(
        (c) =>
          noteNameToPitchClass(c.root) === resolvePc &&
          c.quality === '7'
      ) ?? null;
    push(chainDom, 'ドミナント連鎖 (ジャジー展開)', 'borrowed');
    push(findDiatonic(0), 'トニックへ着地 (T)', 'alternative');
    return {
      prevSummary: `${prevChord.root}${prevChord.quality}（セカンダリーD）`,
      flowHint: '5度下のターゲット和音へ強く解決するのが基本です',
      suggestions,
    };
  }

  // Special Case B: Preceding chord is Tritone Substitution (bII7 etc.) -> resolve down a semitone!
  if (prevChord.borrowCategory === 'tritone_sub') {
    const resolvePc = (prevPc + 11) % 12;
    const targetDiatonic = diatonic.find((c) => noteNameToPitchClass(c.root) === resolvePc) ?? null;
    push(targetDiatonic, '裏コード王道解決 (半音下行)', 'primary');
    push(findDiatonic(0), 'トニック着地 (T)', 'alternative');
    push(findDiatonic(5), '代理トニック着地 (T)', 'alternative');
    return {
      prevSummary: `${prevChord.root}${prevChord.quality}（裏コード D）`,
      flowHint: '半音下のコードへ滑らかに解決します',
      suggestions,
    };
  }

  // Special Case C: Passing Diminished -> resolve up a semitone!
  if (prevChord.borrowCategory === 'passing_dim_aug' && prevChord.quality.includes('dim')) {
    const resolvePc = (prevPc + 1) % 12;
    const targetDiatonic = diatonic.find((c) => noteNameToPitchClass(c.root) === resolvePc) ?? null;
    push(targetDiatonic, '経過ディミニッシュ解決 (半音上行)', 'primary');
    push(findDiatonic(4), 'ドミナントへ接続 (D)', 'alternative');
    return {
      prevSummary: `${prevChord.root}${prevChord.quality}（経過和音）`,
      flowHint: '半音上のダイアトニックコードへ滑らかに繋がります',
      suggestions,
    };
  }

  // Standard Functional Harmony Flows:
  if (prevFn === 'T') {
    // T -> SD (strongest expansion), D, other T, or borrowed secondary dominant / SDM
    push(findDiatonic(3), 'T → SD 王道展開 (IV)', 'primary');
    push(findDiatonic(1), 'T → SD おしゃれ展開 (ii)', 'primary');
    push(findDiatonic(4), 'T → D 勢いよく推進 (V)', 'primary');
    push(findDiatonic(5), 'T → T 切なく変化 (vi)', 'alternative');
    if (!isMinorKey) {
      push(findBorrowedBySemiAndQuality(4, ['7']), '借用: V7/vi (エモい転換)', 'borrowed');
      push(findBorrowedBySemiAndQuality(0, ['7']), '借用: V7/IV (IVへ導く)', 'borrowed');
      push(findBorrowedBySemiAndQuality(5, ['m7', 'm']), '借用: ivm (切ないSDM)', 'borrowed');
      push(findBorrowedBySemiAndQuality(10), '借用: ♭VII (ロック・浮遊感)', 'borrowed');
    } else {
      push(findBorrowedBySemiAndQuality(7, ['7', '']), '借用: V7 (強いドミナント)', 'borrowed');
      push(findBorrowedBySemiAndQuality(5, ['7', '']), '借用: IV (ドリアン感)', 'borrowed');
    }
    return {
      prevSummary: `${prevChord.root}${prevChord.quality}（T トニック）`,
      flowHint: 'T（安定）からは SD（展開）や D（緊張）、借用ドミナントへ自由に広げられます',
      suggestions,
    };
  }

  if (prevFn === 'SD') {
    // SD -> D (strongest!), SDM borrowed (IV -> ivm!), V7/vi (Marusa!), passing #iv°7, or T
    push(findDiatonic(4), 'SD → D 王道の流れ (V)', 'primary');
    if (!isMinorKey) {
      push(findBorrowedBySemiAndQuality(5, ['m7', 'm']), '借用: IV → ivm (泣ける定番)', 'borrowed');
      push(findBorrowedBySemiAndQuality(4, ['7']), '借用: V7/vi (丸サ進行)', 'borrowed');
      push(findBorrowedBySemiAndQuality(6, ['dim7']), '借用: ♯iv°7 (半音上昇→V)', 'borrowed');
    } else {
      push(findBorrowedBySemiAndQuality(7, ['7', '']), '借用: V7 (強い解決準備)', 'borrowed');
    }
    push(findDiatonic(0), 'SD → T 穏やかな解決 (I)', 'alternative');
    push(findDiatonic(2), 'SD → T 王道折り返し (iii)', 'alternative');
    if (prevSemi === 5) {
      push(findDiatonic(1), 'SD → SD 代理展開 (ii)', 'alternative');
    }
    return {
      prevSummary: `${prevChord.root}${prevChord.quality}（SD サブドミナント）`,
      flowHint: 'SD からは D（V7）への推進や、借用 ivm・セカンダリー V7/vi が定番です',
      suggestions,
    };
  }

  if (prevFn === 'SDM') {
    // SDM (ivm, bVI, bVII) -> T (I), D (V7), or bVI -> bVII -> I
    push(findDiatonic(0), 'SDM → T 切ない着地 (I)', 'primary');
    push(findDiatonic(4), 'SDM → D 劇的な盛り上げ (V)', 'primary');
    if (prevSemi === 8) {
      // bVI -> bVII -> I (Mario / dramatic cadence)
      push(findBorrowedBySemiAndQuality(10), '借用: ♭VI → ♭VII → I', 'borrowed');
    } else if (prevSemi === 10) {
      push(findBorrowedBySemiAndQuality(8), '借用: ♭VII → ♭VI 逆行展開', 'borrowed');
    }
    push(findDiatonic(2), '代理トニックへ柔着地 (iii)', 'alternative');
    push(findDiatonic(5), '代理トニックへ着地 (vi)', 'alternative');
    return {
      prevSummary: `${prevChord.root}${prevChord.quality}（SDM 借用）`,
      flowHint: 'SDM（切ない借用）は T（I）への解決や D（V）への盛り上げが最も映えます',
      suggestions,
    };
  }

  // prevFn === 'D' (Dominant: V, vii°, etc.)
  push(findDiatonic(0), 'D → T 王道の完全終止 (I)', 'primary');
  push(findDiatonic(5), 'D → T 切ない偽終止 (vi)', 'primary');
  push(findDiatonic(2), 'D → T 王道進行 (V → iii)', 'primary');
  if (!isMinorKey) {
    push(findBorrowedBySemiAndQuality(8), '借用: 劇的な偽終止 (♭VI)', 'borrowed');
    push(findBorrowedBySemiAndQuality(1, ['7']), '借用: 裏コード代理 (♭II7)', 'borrowed');
    push(findBorrowedBySemiAndQuality(8, ['dim7']), '借用: ♯v°7 (半音上昇→vi)', 'borrowed');
  } else {
    push(findBorrowedBySemiAndQuality(0, ['maj7', '']), '借用: ピカルディ終止 (I)', 'borrowed');
  }
  push(findDiatonic(3), 'ロック風折り返し (IV)', 'alternative');

  return {
    prevSummary: `${prevChord.root}${prevChord.quality}（D ドミナント）`,
    flowHint: 'D（緊張）からは T（I / vi / iii）への解決、または借用 ♭VI への偽終止が王道です',
    suggestions,
  };
}

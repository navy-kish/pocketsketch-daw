import type { BorrowCategory, ChordCandidate, ChordQuality, KeySignatureSpec } from '../types/music';
import { formatChordSymbol } from '../types/music';
import {
  getDiatonicChords,
  noteNameToPitchClass,
  pitchClassToName,
  prefersFlats,
  SCALE_MAP,
} from './scales';

export interface BorrowedChordGroup {
  category: BorrowCategory;
  title: string;
  description: string;
  chords: ChordCandidate[];
}

function makeCandidate(params: {
  pc: number;
  useFlats: boolean;
  quality: ChordQuality;
  roman: string;
  category: BorrowCategory;
  borrowLabel: string;
  hint?: string;
}): ChordCandidate {
  const root = pitchClassToName(params.pc, params.useFlats);
  return {
    root,
    quality: params.quality,
    bass: null,
    tensions: [],
    symbol: formatChordSymbol({ root, quality: params.quality }),
    roman: params.roman,
    isBorrowed: true,
    borrowCategory: params.category,
    borrowLabel: params.borrowLabel,
    hint: params.hint,
  };
}

/**
 * Generates musically practical borrowed chords for the given key & scale:
 * 1. Modal Interchange (Parallel Minor/Major & Mode borrowings)
 * 2. Secondary Dominants (V7/x)
 * 3. Tritone Substitutions (bII7/x)
 * 4. Passing Diminished & Augmented
 */
export function getBorrowedChordGroups(
  key: KeySignatureSpec,
  useSevenths: boolean
): BorrowedChordGroup[] {
  const rootPc = noteNameToPitchClass(key.root);
  const def = SCALE_MAP[key.scale];
  const useFlats = prefersFlats(key);
  const diatonic = getDiatonicChords(key, useSevenths);
  const diatonicKeys = new Set(diatonic.map((c) => `${noteNameToPitchClass(c.root)}:${c.quality}`));

  const dedupe = (list: ChordCandidate[]) => {
    const seen = new Set<string>();
    return list.filter((c) => {
      const k = `${noteNameToPitchClass(c.root)}:${c.quality}`;
      if (diatonicKeys.has(k) || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };

  // 1. Modal Interchange
  const modalList: ChordCandidate[] = !def.isMinorLike
    ? [
        makeCandidate({
          pc: (rootPc + 5) % 12,
          useFlats: true,
          quality: useSevenths ? 'm7' : 'm',
          roman: 'iv',
          category: 'modal_interchange',
          borrowLabel: '同主短調',
          hint: 'サブドミナントマイナー（切ない響き）',
        }),
        makeCandidate({
          pc: (rootPc + 8) % 12,
          useFlats: true,
          quality: useSevenths ? 'maj7' : '',
          roman: '♭VI',
          category: 'modal_interchange',
          borrowLabel: '同主短調',
          hint: '壮大・ドラマチックな転回',
        }),
        makeCandidate({
          pc: (rootPc + 10) % 12,
          useFlats: true,
          quality: useSevenths ? '7' : '',
          roman: '♭VII',
          category: 'modal_interchange',
          borrowLabel: 'ミクソリディアン',
          hint: '力強い終止（♭VII → I）',
        }),
        makeCandidate({
          pc: (rootPc + 3) % 12,
          useFlats: true,
          quality: useSevenths ? 'maj7' : '',
          roman: '♭III',
          category: 'modal_interchange',
          borrowLabel: '同主短調',
          hint: 'ロック・アニソン定番の転回',
        }),
        makeCandidate({
          pc: (rootPc + 2) % 12,
          useFlats: true,
          quality: 'm7b5',
          roman: 'iiø7',
          category: 'modal_interchange',
          borrowLabel: '同主短調',
          hint: 'マイナーツーファイブ導入',
        }),
        makeCandidate({
          pc: (rootPc + 7) % 12,
          useFlats: true,
          quality: useSevenths ? 'm7' : 'm',
          roman: 'v',
          category: 'modal_interchange',
          borrowLabel: '同主短調',
          hint: '柔らかいドミナント回避',
        }),
        makeCandidate({
          pc: (rootPc + 1) % 12,
          useFlats: true,
          quality: useSevenths ? 'maj7' : '',
          roman: '♭II',
          category: 'modal_interchange',
          borrowLabel: 'フリジアン',
          hint: 'ナポリの和音・劇的な着地',
        }),
      ]
    : [
        makeCandidate({
          pc: (rootPc + 7) % 12,
          useFlats,
          quality: useSevenths ? '7' : '',
          roman: 'V',
          category: 'modal_interchange',
          borrowLabel: 'ハーモニック短',
          hint: '強い解決感（V7 → i）',
        }),
        makeCandidate({
          pc: (rootPc + 5) % 12,
          useFlats,
          quality: useSevenths ? '7' : '',
          roman: 'IV',
          category: 'modal_interchange',
          borrowLabel: 'ドリアン',
          hint: 'おしゃれ・都会的な浮遊感',
        }),
        makeCandidate({
          pc: rootPc,
          useFlats,
          quality: useSevenths ? 'maj7' : '',
          roman: 'I',
          category: 'modal_interchange',
          borrowLabel: 'ピカルディ',
          hint: 'マイナー曲の明るい終止',
        }),
        makeCandidate({
          pc: (rootPc + 1) % 12,
          useFlats: true,
          quality: useSevenths ? 'maj7' : '',
          roman: '♭II',
          category: 'modal_interchange',
          borrowLabel: 'フリジアン',
          hint: 'ダークで緊張感のある進行',
        }),
        makeCandidate({
          pc: (rootPc + 2) % 12,
          useFlats,
          quality: useSevenths ? 'm7' : 'm',
          roman: 'ii',
          category: 'modal_interchange',
          borrowLabel: 'ドリアン',
          hint: '柔らかいマイナーサブドミナント',
        }),
      ];

  // 2. Secondary Dominants (V7 targeting diatonic degrees II, III, IV, V, VI)
  const secDomTargets = !def.isMinorLike
    ? [
        { targetDegreeIdx: 1, roman: 'V7/ii' },
        { targetDegreeIdx: 2, roman: 'V7/iii' },
        { targetDegreeIdx: 3, roman: 'V7/IV' },
        { targetDegreeIdx: 4, roman: 'V7/V' },
        { targetDegreeIdx: 5, roman: 'V7/vi' },
      ]
    : [
        { targetDegreeIdx: 2, roman: 'V7/♭III' },
        { targetDegreeIdx: 3, roman: 'V7/iv' },
        { targetDegreeIdx: 4, roman: 'V7/v' },
        { targetDegreeIdx: 5, roman: 'V7/♭VI' },
        { targetDegreeIdx: 6, roman: 'V7/♭VII' },
      ];

  const secondaryDominants: ChordCandidate[] = secDomTargets
    .filter((t) => t.targetDegreeIdx < diatonic.length)
    .map((t) => {
      const target = diatonic[t.targetDegreeIdx];
      const targetPc = noteNameToPitchClass(target.root);
      const domPc = (targetPc + 7) % 12;
      return makeCandidate({
        pc: domPc,
        useFlats,
        quality: '7',
        roman: t.roman,
        category: 'secondary_dominant',
        borrowLabel: 'セカンダリー',
        hint: `${target.symbol} へ解決`,
      });
    });

  // 3. Tritone Substitutions (bII7 -> I, bVI7 -> V, bIII7 -> ii)
  const tritoneSubs: ChordCandidate[] = [
    makeCandidate({
      pc: (rootPc + 1) % 12,
      useFlats: true,
      quality: '7',
      roman: 'subV7/I',
      category: 'tritone_sub',
      borrowLabel: '裏コード',
      hint: `V7の代理（${diatonic[0]?.symbol ?? key.root} へ半音下降）`,
    }),
    makeCandidate({
      pc: (rootPc + 8) % 12,
      useFlats: true,
      quality: '7',
      roman: 'subV7/V',
      category: 'tritone_sub',
      borrowLabel: '裏コード',
      hint: `${diatonic[4]?.symbol ?? 'V'} へ半音下降`,
    }),
    makeCandidate({
      pc: (rootPc + 3) % 12,
      useFlats: true,
      quality: '7',
      roman: 'subV7/ii',
      category: 'tritone_sub',
      borrowLabel: '裏コード',
      hint: `${diatonic[1]?.symbol ?? 'ii'} へ半音下降`,
    }),
  ];

  // 4. Passing Diminished & Augmented
  const passingList: ChordCandidate[] = [
    makeCandidate({
      pc: (rootPc + 1) % 12,
      useFlats: false,
      quality: 'dim7',
      roman: '♯i°7',
      category: 'passing_dim_aug',
      borrowLabel: '経過ディミニッシュ',
      hint: 'I → ♯i°7 → ii の半音上昇',
    }),
    makeCandidate({
      pc: (rootPc + 3) % 12,
      useFlats: false,
      quality: 'dim7',
      roman: '♯ii°7',
      category: 'passing_dim_aug',
      borrowLabel: '経過ディミニッシュ',
      hint: 'ii → ♯ii°7 → iii の半音上昇',
    }),
    makeCandidate({
      pc: (rootPc + 6) % 12,
      useFlats: false,
      quality: 'dim7',
      roman: '♯iv°7',
      category: 'passing_dim_aug',
      borrowLabel: '経過ディミニッシュ',
      hint: 'IV → ♯iv°7 → V の定番進行',
    }),
    makeCandidate({
      pc: (rootPc + 8) % 12,
      useFlats: false,
      quality: 'dim7',
      roman: '♯v°7',
      category: 'passing_dim_aug',
      borrowLabel: '経過ディミニッシュ',
      hint: 'V → ♯v°7 → vi の定番進行',
    }),
    makeCandidate({
      pc: (rootPc + 7) % 12,
      useFlats,
      quality: 'aug',
      roman: 'V+',
      category: 'passing_dim_aug',
      borrowLabel: 'オーギュメント',
      hint: '浮遊感あるドミナント解決',
    }),
  ];

  const groups: BorrowedChordGroup[] = [
    {
      category: 'modal_interchange',
      title: 'モーダルインターチェンジ（同主調・モード借用）',
      description: '同じルート音の別スケールから借りる定番コード（例：IVm, ♭VI, ♭VII）',
      chords: dedupe(modalList),
    },
    {
      category: 'secondary_dominant',
      title: 'セカンダリードミナント',
      description: '各ダイアトニックコードへ強く解決させるドミナント7th',
      chords: dedupe(secondaryDominants),
    },
    {
      category: 'tritone_sub',
      title: '裏コード（トリトーン代理）',
      description: '半音下行で都会的・ジャジーに解決させる代理ドミナント',
      chords: dedupe(tritoneSubs),
    },
    {
      category: 'passing_dim_aug',
      title: 'パッシングディミニッシュ / オーギュメント',
      description: 'コード間を半音で滑らかに繋ぐ経過和音',
      chords: dedupe(passingList),
    },
  ];
  return groups.filter((g) => g.chords.length > 0);
}

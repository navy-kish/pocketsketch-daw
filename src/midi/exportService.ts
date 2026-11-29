import JSZip from 'jszip';
import type { MidiExportOptions, SongProject } from '../types/music';
import { buildCombinedMidi, buildSplitMidi } from './smfWriter';

function sanitizeFileName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_');
  return cleaned || 'PocketSketch';
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function shareOrDownload(
  files: File[],
  title: string,
  preferShare: boolean
): Promise<'shared' | 'downloaded'> {
  if (
    preferShare &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files })
  ) {
    try {
      await navigator.share({
        title,
        files,
      });
      return 'shared';
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') {
        return 'shared';
      }
      // Fall through to standard download
    }
  }

  for (const file of files) {
    triggerDownload(file, file.name);
  }
  return 'downloaded';
}

export async function exportProjectMidi(
  project: SongProject,
  options: MidiExportOptions,
  activeSectionId: string | undefined,
  preferShare = true
): Promise<{ status: 'shared' | 'downloaded'; filenames: string[] }> {
  const baseName = sanitizeFileName(project.title);
  const suffix =
    options.scope === 'active_section' && activeSectionId
      ? `_${sanitizeFileName(
          project.sections.find((s) => s.id === activeSectionId)?.name ?? 'section'
        )}`
      : '';

  if (options.mode === 'format1_combined') {
    const bytes = buildCombinedMidi(project, options, activeSectionId);
    const filename = `${baseName}${suffix}_all.mid`;
    const file = new File([bytes.buffer as ArrayBuffer], filename, { type: 'audio/midi' });
    const status = await shareOrDownload([file], `${project.title} (MIDI)`, preferShare);
    return { status, filenames: [filename] };
  }

  const { chordsMidi, melodyMidi } = buildSplitMidi(project, options, activeSectionId);

  if (options.mode === 'chords_only') {
    const filename = `${baseName}${suffix}_chords.mid`;
    const file = new File([chordsMidi.buffer as ArrayBuffer], filename, { type: 'audio/midi' });
    const status = await shareOrDownload([file], `${project.title} Chords`, preferShare);
    return { status, filenames: [filename] };
  }

  if (options.mode === 'melody_only') {
    const filename = `${baseName}${suffix}_melody.mid`;
    const file = new File([melodyMidi.buffer as ArrayBuffer], filename, { type: 'audio/midi' });
    const status = await shareOrDownload([file], `${project.title} Melody`, preferShare);
    return { status, filenames: [filename] };
  }

  // split_zip: on iOS Share Sheet we can share both .mid files directly (super convenient for AirDrop -> Logic!)
  // or package into ZIP for desktop download
  const chordsName = `${baseName}${suffix}_chords.mid`;
  const melodyName = `${baseName}${suffix}_melody.mid`;
  const midiFiles = [
    new File([chordsMidi.buffer as ArrayBuffer], chordsName, { type: 'audio/midi' }),
    new File([melodyMidi.buffer as ArrayBuffer], melodyName, { type: 'audio/midi' }),
  ];

  if (
    preferShare &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: midiFiles })
  ) {
    const status = await shareOrDownload(midiFiles, `${project.title} (Chords & Melody)`, true);
    return { status, filenames: [chordsName, melodyName] };
  }

  // Desktop fallback: download as ZIP containing both .mid files
  const zip = new JSZip();
  zip.file(chordsName, chordsMidi);
  zip.file(melodyName, melodyMidi);
  const blob = await zip.generateAsync({ type: 'blob' });
  const zipName = `${baseName}${suffix}_split_midi.zip`;
  triggerDownload(blob, zipName);
  return { status: 'downloaded', filenames: [zipName] };
}

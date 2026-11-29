import * as Tone from 'tone';
import {
  PPQ,
  getTicksPerBar,
  type ChordEvent,
  type ChordInstrument,
  type MelodyInstrument,
  type Section,
  type SongProject,
  type VoicingMode,
} from '../types/music';
import { buildChordVoicing, expandChordsToNotes } from '../theory/voicing';

interface ScheduledPlaybackEvent {
  track: 'chord' | 'melody' | 'metronome';
  midi: number;
  startTick: number;
  durationTick: number;
  velocity: number;
  accent?: boolean;
}

interface SectionSpan {
  section: Section;
  startTick: number;
  endTick: number;
}

function midiToFreq(midi: number): number {
  return Tone.Frequency(midi, 'midi').toFrequency();
}

function createSynthForPreset(preset: ChordInstrument | MelodyInstrument): Tone.PolySynth {
  switch (preset) {
    case 'electric_piano':
      return new Tone.PolySynth(Tone.FMSynth, {
        harmonicity: 2,
        modulationIndex: 2.2,
        oscillator: { type: 'sine' },
        envelope: { attack: 0.008, decay: 0.7, sustain: 0.25, release: 0.6 },
        modulation: { type: 'sine' },
        modulationEnvelope: { attack: 0.01, decay: 0.4, sustain: 0.1, release: 0.3 },
      });
    case 'acoustic_guitar':
      return new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'triangle' },
        envelope: { attack: 0.005, decay: 0.45, sustain: 0.12, release: 0.4 },
      });
    case 'warm_pad':
      return new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'sine' },
        envelope: { attack: 0.18, decay: 0.4, sustain: 0.75, release: 0.9 },
      });
    case 'synth_lead':
      return new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'sawtooth' },
        envelope: { attack: 0.012, decay: 0.2, sustain: 0.55, release: 0.25 },
      });
    case 'flute':
      return new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'sine' },
        envelope: { attack: 0.06, decay: 0.15, sustain: 0.7, release: 0.25 },
      });
    case 'bell':
      return new Tone.PolySynth(Tone.FMSynth, {
        harmonicity: 5.1,
        modulationIndex: 4.5,
        oscillator: { type: 'sine' },
        envelope: { attack: 0.004, decay: 0.9, sustain: 0.08, release: 0.8 },
      });
    case 'piano':
    default:
      return new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'triangle8' },
        envelope: { attack: 0.008, decay: 0.55, sustain: 0.22, release: 0.5 },
      });
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<undefined>((resolve) => {
        timer = window.setTimeout(() => resolve(undefined), ms);
      }),
    ]);
  } catch {
    return undefined;
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

class PocketAudioEngine {
  private masterGain: Tone.Gain | null = null;
  private reverb: Tone.Reverb | null = null;
  private chordGain: Tone.Gain | null = null;
  private melodyGain: Tone.Gain | null = null;
  private chordSynth: Tone.PolySynth | null = null;
  private melodySynth: Tone.PolySynth | null = null;
  private metronomeSynth: Tone.MembraneSynth | null = null;

  private currentChordPreset: ChordInstrument = 'electric_piano';
  private currentMelodyPreset: MelodyInstrument = 'piano';

  private playing = false;
  private playGeneration = 0;
  private schedulerTimer: number | null = null;
  private rafId: number | null = null;

  // Monotonic timestamp guards to prevent Tone.js "Start time must be strictly greater" errors
  private lastChordTriggerTime = 0;
  private lastMelodyTriggerTime = 0;
  private lastMetronomeTriggerTime = 0;

  isPlaying(): boolean {
    return this.playing;
  }

  async ensureUnlocked(): Promise<void> {
    try {
      const ctx = Tone.getContext();
      const rawCtx = ctx.rawContext as AudioContext | undefined;
      const state = rawCtx?.state ?? ctx.state;

      if (state !== 'running') {
        // Never let Tone.start() or resume() hang forever on iOS Safari interrupted states
        await withTimeout(Tone.start(), 600);
        if ((rawCtx?.state ?? Tone.getContext().state) !== 'running') {
          await withTimeout(Tone.getContext().resume(), 600);
        }
      }
    } catch (err) {
      console.warn('Audio unlock warning:', err);
    }
    this.ensureGraph();
  }

  private ensureGraph(): void {
    if (this.masterGain) return;
    try {
      this.masterGain = new Tone.Gain(0.85).toDestination();
      // Use direct dry path + parallel reverb so audio never blocks on reverb buffer generation
      this.chordGain = new Tone.Gain(0.7).connect(this.masterGain);
      this.melodyGain = new Tone.Gain(0.85).connect(this.masterGain);

      try {
        this.reverb = new Tone.Reverb({ decay: 1.5, wet: 0.22 }).connect(this.masterGain);
        this.chordGain.connect(this.reverb);
        this.melodyGain.connect(this.reverb);
      } catch {
        // Reverb optional; dry path already connected
      }

      this.chordSynth = createSynthForPreset(this.currentChordPreset);
      this.chordSynth.maxPolyphony = 20;
      this.chordSynth.connect(this.chordGain);

      this.melodySynth = createSynthForPreset(this.currentMelodyPreset);
      this.melodySynth.maxPolyphony = 16;
      this.melodySynth.connect(this.melodyGain);

      this.metronomeSynth = new Tone.MembraneSynth({
        pitchDecay: 0.015,
        octaves: 3,
        envelope: { attack: 0.001, decay: 0.06, sustain: 0, release: 0.02 },
      }).connect(this.masterGain);
      this.metronomeSynth.volume.value = -10;
    } catch (err) {
      console.error('Audio graph init error:', err);
    }
  }

  private syncInstruments(project: SongProject): void {
    this.ensureGraph();
    try {
      if (project.tracks.chord.instrument !== this.currentChordPreset && this.chordGain) {
        this.chordSynth?.releaseAll();
        this.chordSynth?.dispose();
        this.currentChordPreset = project.tracks.chord.instrument;
        this.chordSynth = createSynthForPreset(this.currentChordPreset);
        this.chordSynth.maxPolyphony = 20;
        this.chordSynth.connect(this.chordGain);
        this.lastChordTriggerTime = 0;
      }
      if (project.tracks.melody.instrument !== this.currentMelodyPreset && this.melodyGain) {
        this.melodySynth?.releaseAll();
        this.melodySynth?.dispose();
        this.currentMelodyPreset = project.tracks.melody.instrument;
        this.melodySynth = createSynthForPreset(this.currentMelodyPreset);
        this.melodySynth.maxPolyphony = 16;
        this.melodySynth.connect(this.melodyGain);
        this.lastMelodyTriggerTime = 0;
      }
      if (this.chordGain) {
        const anySolo = project.tracks.chord.solo || project.tracks.melody.solo;
        const audible = anySolo ? project.tracks.chord.solo : !project.tracks.chord.muted;
        const targetGain = audible ? project.tracks.chord.volume * 0.7 : 0;
        this.chordGain.gain.setValueAtTime(targetGain, Tone.now());
      }
      if (this.melodyGain) {
        const anySolo = project.tracks.chord.solo || project.tracks.melody.solo;
        const audible = anySolo ? project.tracks.melody.solo : !project.tracks.melody.muted;
        const targetGain = audible ? project.tracks.melody.volume * 0.85 : 0;
        this.melodyGain.gain.setValueAtTime(targetGain, Tone.now());
      }
    } catch (err) {
      console.warn('syncInstruments warning:', err);
    }
  }

  private safeTriggerMelody(midi: number, durSec: number, time: number, vel: number): void {
    if (!this.melodySynth) return;
    try {
      const safeTime = Math.max(Tone.now() + 0.004, time, this.lastMelodyTriggerTime + 0.0005);
      this.lastMelodyTriggerTime = safeTime;
      this.melodySynth.triggerAttackRelease(midiToFreq(midi), Math.max(0.03, durSec), safeTime, vel);
    } catch {
      // Never crash scheduler on transient audio timing edge cases
    }
  }

  private safeTriggerChord(midi: number, durSec: number, time: number, vel: number): void {
    if (!this.chordSynth) return;
    try {
      const safeTime = Math.max(Tone.now() + 0.004, time, this.lastChordTriggerTime + 0.0005);
      this.lastChordTriggerTime = safeTime;
      this.chordSynth.triggerAttackRelease(midiToFreq(midi), Math.max(0.04, durSec), safeTime, vel);
    } catch {
      // Safe guard
    }
  }

  private safeTriggerMetronome(accent: boolean, time: number): void {
    if (!this.metronomeSynth) return;
    try {
      const safeTime = Math.max(Tone.now() + 0.004, time, this.lastMetronomeTriggerTime + 0.002);
      this.lastMetronomeTriggerTime = safeTime;
      this.metronomeSynth.triggerAttackRelease(accent ? 'C5' : 'G4', '32n', safeTime);
    } catch {
      // Safe guard
    }
  }

  async previewNote(midi: number, velocity = 96, durationSec = 0.28): Promise<void> {
    await this.ensureUnlocked();
    this.safeTriggerMelody(midi, durationSec, Tone.now() + 0.005, velocity / 127);
  }

  async previewChord(
    chord: Pick<ChordEvent, 'root' | 'quality' | 'tensions' | 'bass'>,
    voicingMode: VoicingMode = 'auto_voice_leading',
    durationSec = 0.75
  ): Promise<void> {
    await this.ensureUnlocked();
    const { allNotes } = buildChordVoicing(chord, voicingMode, 64, true);
    const baseNow = Tone.now() + 0.008;
    allNotes.forEach((m, i) => {
      this.safeTriggerChord(m, durationSec, baseNow + i * 0.008, 0.52);
    });
  }

  stop(): void {
    this.playGeneration++;
    this.playing = false;
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    try {
      this.chordSynth?.releaseAll();
      this.melodySynth?.releaseAll();
    } catch {
      // Ignore release errors on suspended context
    }
  }

  async startPlayback(params: {
    getProject: () => SongProject | null;
    activeSectionId: string | null;
    scope: 'section' | 'all';
    loop: boolean;
    metronome: boolean;
    startTickInSection?: number;
    onPlayhead: (sectionId: string, tickInSection: number) => void;
    onStopped: () => void;
  }): Promise<void> {
    // Stop any previous playback first and claim a fresh generation token
    this.stop();
    const myGen = this.playGeneration;

    await this.ensureUnlocked();

    // If stop() or another startPlayback() happened while unlocking audio, abort cleanly!
    if (this.playGeneration !== myGen) return;

    const initialProject = params.getProject();
    if (!initialProject || initialProject.sections.length === 0) {
      params.onStopped();
      return;
    }

    this.syncInstruments(initialProject);
    this.playing = true;

    const buildTimeline = (proj: SongProject) => {
      const ppq = proj.ppq || PPQ;
      const ticksPerBar = getTicksPerBar(proj.timeSignature, ppq);
      const targetSections =
        params.scope === 'section'
          ? proj.sections.filter((s) => s.id === params.activeSectionId)
          : proj.sections;
      const sections = targetSections.length > 0 ? targetSections : [proj.sections[0]];

      const spans: SectionSpan[] = [];
      const events: ScheduledPlaybackEvent[] = [];
      let cursor = 0;

      for (const sec of sections) {
        const len = sec.bars * ticksPerBar;
        spans.push({ section: sec, startTick: cursor, endTick: cursor + len });

        const expandedChords = expandChordsToNotes(
          sec.chords,
          proj.tracks.chord.accompanimentStyle,
          proj.tracks.chord.voicingMode,
          true,
          ppq
        );
        for (const n of expandedChords) {
          events.push({
            track: 'chord',
            midi: n.midi,
            startTick: cursor + n.startTick,
            durationTick: n.durationTick,
            velocity: n.velocity,
          });
        }
        for (const n of sec.melodyNotes) {
          events.push({
            track: 'melody',
            midi: n.midi,
            startTick: cursor + n.startTick,
            durationTick: n.durationTick,
            velocity: n.velocity,
          });
        }

        if (params.metronome) {
          const beatTicks = Math.round((4 / proj.timeSignature.denominator) * ppq);
          for (let t = 0; t < len; t += beatTicks) {
            events.push({
              track: 'metronome',
              midi: t % ticksPerBar === 0 ? 76 : 64,
              startTick: cursor + t,
              durationTick: 60,
              velocity: 90,
              accent: t % ticksPerBar === 0,
            });
          }
        }

        cursor += len;
      }

      return { spans, events, totalTicks: Math.max(ticksPerBar, cursor), ppq };
    };

    const initialTimeline = buildTimeline(initialProject);
    const activeSpanInit =
      initialTimeline.spans.find((sp) => sp.section.id === params.activeSectionId) ??
      initialTimeline.spans[0];
    const sectionBaseTick = activeSpanInit ? activeSpanInit.startTick : 0;
    const rawOffset = sectionBaseTick + Math.max(0, params.startTickInSection ?? 0);
    // If playhead was at or past the end, start cleanly from 0
    const initialOffset =
      rawOffset >= initialTimeline.totalTicks - 10 ? 0 : Math.max(0, rawOffset);

    const startAudioTime = Tone.now() + 0.04;
    let lastScheduledTick = initialOffset - 0.001;
    let cycleStartAudioTime = startAudioTime;
    let cycleStartTick = initialOffset;

    const tickToSec = (ticks: number, bpm: number, ppq: number) => (ticks / ppq) * (60 / bpm);
    const secToTick = (sec: number, bpm: number, ppq: number) => (sec / (60 / bpm)) * ppq;

    const scheduleWindow = () => {
      if (!this.playing || this.playGeneration !== myGen) return;
      try {
        const proj = params.getProject();
        if (!proj) {
          this.stop();
          params.onStopped();
          return;
        }
        this.syncInstruments(proj);
        const { events, totalTicks, ppq } = buildTimeline(proj);
        const now = Tone.now();
        const lookaheadSec = 0.14;

        const currentTick =
          cycleStartTick + secToTick(Math.max(0, now - cycleStartAudioTime), proj.bpm, ppq);
        const windowEndTick =
          cycleStartTick +
          secToTick(Math.max(0, now + lookaheadSec - cycleStartAudioTime), proj.bpm, ppq);

        const scheduleSlice = (
          fromTick: number,
          toTick: number,
          baseAudioTime: number,
          baseTick: number
        ) => {
          for (const ev of events) {
            if (ev.startTick > fromTick && ev.startTick <= toTick) {
              const eventTime = Math.max(
                now + 0.006,
                baseAudioTime + tickToSec(ev.startTick - baseTick, proj.bpm, ppq)
              );
              const durSec = Math.max(0.04, tickToSec(ev.durationTick, proj.bpm, ppq));
              if (ev.track === 'chord') {
                this.safeTriggerChord(ev.midi, durSec, eventTime, (ev.velocity / 127) * 0.68);
              } else if (ev.track === 'melody') {
                this.safeTriggerMelody(ev.midi, durSec, eventTime, (ev.velocity / 127) * 0.88);
              } else if (ev.track === 'metronome') {
                this.safeTriggerMetronome(Boolean(ev.accent), eventTime);
              }
            }
          }
        };

        if (windowEndTick >= totalTicks) {
          scheduleSlice(lastScheduledTick, totalTicks - 0.0001, cycleStartAudioTime, cycleStartTick);
          if (params.loop) {
            const remainingTicksInCycle = Math.max(0, totalTicks - cycleStartTick);
            cycleStartAudioTime =
              cycleStartAudioTime + tickToSec(remainingTicksInCycle, proj.bpm, ppq);
            cycleStartTick = 0;
            const wrapEnd = Math.max(0, windowEndTick - totalTicks);
            lastScheduledTick = -0.001;
            scheduleSlice(lastScheduledTick, wrapEnd, cycleStartAudioTime, 0);
            lastScheduledTick = wrapEnd;
          } else {
            lastScheduledTick = totalTicks;
            if (currentTick >= totalTicks) {
              this.stop();
              params.onStopped();
            }
          }
        } else {
          scheduleSlice(lastScheduledTick, windowEndTick, cycleStartAudioTime, cycleStartTick);
          lastScheduledTick = windowEndTick;
        }
      } catch (err) {
        console.error('Playback scheduler error:', err);
      }
    };

    const updatePlayhead = () => {
      if (!this.playing || this.playGeneration !== myGen) return;
      try {
        const proj = params.getProject();
        if (!proj) return;
        const { spans, totalTicks, ppq } = buildTimeline(proj);
        const elapsed = Tone.now() - cycleStartAudioTime;
        const rawTick = cycleStartTick + secToTick(Math.max(0, elapsed), proj.bpm, ppq);
        const clamped = params.loop
          ? ((rawTick % totalTicks) + totalTicks) % totalTicks
          : Math.min(totalTicks, rawTick);

        const activeSpan =
          spans.find((sp) => clamped >= sp.startTick && clamped < sp.endTick) ??
          spans[spans.length - 1];
        if (activeSpan) {
          params.onPlayhead(activeSpan.section.id, clamped - activeSpan.startTick);
        }
      } catch (err) {
        console.error('Playhead update error:', err);
      }
      if (this.playing && this.playGeneration === myGen) {
        this.rafId = window.requestAnimationFrame(updatePlayhead);
      }
    };

    scheduleWindow();
    this.schedulerTimer = window.setInterval(scheduleWindow, 40);
    this.rafId = window.requestAnimationFrame(updatePlayhead);
  }
}

export const audioEngine = new PocketAudioEngine();

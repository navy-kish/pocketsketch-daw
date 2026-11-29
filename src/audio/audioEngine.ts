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

class PocketAudioEngine {
  private unlocked = false;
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
  private schedulerTimer: number | null = null;
  private rafId: number | null = null;

  async ensureUnlocked(): Promise<void> {
    if (!this.unlocked) {
      await Tone.start();
      this.unlocked = true;
    }
    const ctx = Tone.getContext();
    if (ctx.state !== 'running') {
      await ctx.resume();
    }
    this.ensureGraph();
  }

  private ensureGraph(): void {
    if (this.masterGain) return;
    this.masterGain = new Tone.Gain(0.85).toDestination();
    this.reverb = new Tone.Reverb({ decay: 1.6, wet: 0.18 }).connect(this.masterGain);

    this.chordGain = new Tone.Gain(0.7).connect(this.reverb);
    this.melodyGain = new Tone.Gain(0.85).connect(this.reverb);

    this.chordSynth = createSynthForPreset(this.currentChordPreset);
    this.chordSynth.maxPolyphony = 16;
    this.chordSynth.connect(this.chordGain);

    this.melodySynth = createSynthForPreset(this.currentMelodyPreset);
    this.melodySynth.maxPolyphony = 12;
    this.melodySynth.connect(this.melodyGain);

    this.metronomeSynth = new Tone.MembraneSynth({
      pitchDecay: 0.015,
      octaves: 3,
      envelope: { attack: 0.001, decay: 0.07, sustain: 0, release: 0.03 },
    }).connect(this.masterGain);
    this.metronomeSynth.volume.value = -10;
  }

  private syncInstruments(project: SongProject): void {
    this.ensureGraph();
    if (project.tracks.chord.instrument !== this.currentChordPreset && this.chordGain) {
      this.chordSynth?.dispose();
      this.currentChordPreset = project.tracks.chord.instrument;
      this.chordSynth = createSynthForPreset(this.currentChordPreset);
      this.chordSynth.maxPolyphony = 16;
      this.chordSynth.connect(this.chordGain);
    }
    if (project.tracks.melody.instrument !== this.currentMelodyPreset && this.melodyGain) {
      this.melodySynth?.dispose();
      this.currentMelodyPreset = project.tracks.melody.instrument;
      this.melodySynth = createSynthForPreset(this.currentMelodyPreset);
      this.melodySynth.maxPolyphony = 12;
      this.melodySynth.connect(this.melodyGain);
    }
    if (this.chordGain) {
      const anySolo = project.tracks.chord.solo || project.tracks.melody.solo;
      const audible = anySolo ? project.tracks.chord.solo : !project.tracks.chord.muted;
      this.chordGain.gain.rampTo(audible ? project.tracks.chord.volume * 0.75 : 0, 0.03);
    }
    if (this.melodyGain) {
      const anySolo = project.tracks.chord.solo || project.tracks.melody.solo;
      const audible = anySolo ? project.tracks.melody.solo : !project.tracks.melody.muted;
      this.melodyGain.gain.rampTo(audible ? project.tracks.melody.volume * 0.9 : 0, 0.03);
    }
  }

  async previewNote(midi: number, velocity = 96, durationSec = 0.28): Promise<void> {
    await this.ensureUnlocked();
    this.melodySynth?.triggerAttackRelease(midiToFreq(midi), durationSec, Tone.now(), velocity / 127);
  }

  async previewChord(
    chord: Pick<ChordEvent, 'root' | 'quality' | 'tensions' | 'bass'>,
    voicingMode: VoicingMode = 'auto_voice_leading',
    durationSec = 0.75
  ): Promise<void> {
    await this.ensureUnlocked();
    const { allNotes } = buildChordVoicing(chord, voicingMode, 64, true);
    const now = Tone.now();
    allNotes.forEach((m, i) => {
      // subtle strum feel (8ms)
      this.chordSynth?.triggerAttackRelease(midiToFreq(m), durationSec, now + i * 0.008, 0.55);
    });
  }

  stop(): void {
    this.playing = false;
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.chordSynth?.releaseAll();
    this.melodySynth?.releaseAll();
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
    await this.ensureUnlocked();
    this.stop();

    const initialProject = params.getProject();
    if (!initialProject || initialProject.sections.length === 0) return;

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

    const initialOffset = Math.max(0, params.startTickInSection ?? 0);
    const startAudioTime = Tone.now() + 0.05;
    let lastScheduledTick = initialOffset - 0.001;
    let cycleStartAudioTime = startAudioTime;
    let cycleStartTick = initialOffset;

    const tickToSec = (ticks: number, bpm: number, ppq: number) => (ticks / ppq) * (60 / bpm);
    const secToTick = (sec: number, bpm: number, ppq: number) => (sec / (60 / bpm)) * ppq;

    const scheduleWindow = () => {
      if (!this.playing) return;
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
        cycleStartTick + secToTick(Math.max(0, now + lookaheadSec - cycleStartAudioTime), proj.bpm, ppq);

      const scheduleSlice = (fromTick: number, toTick: number, baseAudioTime: number, baseTick: number) => {
        for (const ev of events) {
          if (ev.startTick > fromTick && ev.startTick <= toTick) {
            const eventTime = Math.max(
              now + 0.005,
              baseAudioTime + tickToSec(ev.startTick - baseTick, proj.bpm, ppq)
            );
            const durSec = Math.max(0.04, tickToSec(ev.durationTick, proj.bpm, ppq));
            if (ev.track === 'chord') {
              this.chordSynth?.triggerAttackRelease(
                midiToFreq(ev.midi),
                durSec,
                eventTime,
                (ev.velocity / 127) * 0.72
              );
            } else if (ev.track === 'melody') {
              this.melodySynth?.triggerAttackRelease(
                midiToFreq(ev.midi),
                durSec,
                eventTime,
                (ev.velocity / 127) * 0.9
              );
            } else if (ev.track === 'metronome') {
              this.metronomeSynth?.triggerAttackRelease(ev.accent ? 'C5' : 'G4', '32n', eventTime);
            }
          }
        }
      };

      if (windowEndTick >= totalTicks) {
        scheduleSlice(lastScheduledTick, totalTicks - 0.0001, cycleStartAudioTime, cycleStartTick);
        if (params.loop) {
          const remainingTicksInCycle = totalTicks - cycleStartTick;
          cycleStartAudioTime = cycleStartAudioTime + tickToSec(remainingTicksInCycle, proj.bpm, ppq);
          cycleStartTick = 0;
          const wrapEnd = windowEndTick - totalTicks;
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
    };

    const updatePlayhead = () => {
      if (!this.playing) return;
      const proj = params.getProject();
      if (!proj) return;
      const { spans, totalTicks, ppq } = buildTimeline(proj);
      const elapsed = Tone.now() - cycleStartAudioTime;
      const rawTick = cycleStartTick + secToTick(Math.max(0, elapsed), proj.bpm, ppq);
      const clamped = params.loop ? ((rawTick % totalTicks) + totalTicks) % totalTicks : Math.min(totalTicks, rawTick);

      const activeSpan =
        spans.find((sp) => clamped >= sp.startTick && clamped < sp.endTick) ?? spans[spans.length - 1];
      if (activeSpan) {
        params.onPlayhead(activeSpan.section.id, clamped - activeSpan.startTick);
      }
      this.rafId = window.requestAnimationFrame(updatePlayhead);
    };

    scheduleWindow();
    this.schedulerTimer = window.setInterval(scheduleWindow, 40);
    this.rafId = window.requestAnimationFrame(updatePlayhead);
  }
}

export const audioEngine = new PocketAudioEngine();

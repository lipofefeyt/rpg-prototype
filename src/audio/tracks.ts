/**
 * Background music as data (no audio files, no Phaser dependency). A track is a chord per bar plus
 * a written melody; bass, arpeggio and drums are patterns that follow the chords. compileTrack()
 * flattens it to timed notes and audio/music.ts plays them. One time unit is an eighth note.
 */

export const UNITS_PER_BAR = 8;

interface Part { wave: OscillatorType; vol: number }

interface Track {
  bpm: number;
  /** Low-pass cutoff in Hz: lower is softer and darker. */
  cutoff: number;
  /** One chord per bar: "C", "Am", "F#m", "B7"... */
  chords: string;
  /** One string per bar: "note:units" or "-:units" for a rest; each bar adds up to 8. */
  melody: string[];
  lead: Part;
  /** Notes per bar as [start unit, length, semitones above the chord root]. */
  bass: Part & { pattern: [number, number, number][] };
  /** Chord tone per eighth note (0 = root, 1 = third, 2 = fifth, 3 = root an octave up), null = rest. */
  arp?: Part & { octave: number; pattern: (number | null)[] };
  /** Eight steps per bar, "x" = hit. */
  drums?: { vol: number; kick: string; snare: string; hat: string };
}

export const TRACKS = {
  /** Title, Crossroads and Seaside: warm and unhurried. */
  town: {
    bpm: 96, cutoff: 2600,
    chords: "C G Am F C F G G  F G Em Am F G C C",
    melody: [
      "E5:3 G5:1 C6:2 G5:2", "D5:3 G5:1 B5:2 G5:2", "C5:2 E5:2 A5:3 G5:1", "F5:2 A5:2 G5:2 F5:2",
      "E5:3 G5:1 E5:2 C5:2", "F5:2 E5:1 F5:1 A5:4", "G5:2 F5:1 E5:1 D5:4", "D5:2 E5:1 F5:1 G5:4",
      "A5:3 G5:1 F5:2 A5:2", "B5:3 A5:1 G5:4", "G5:2 E5:2 B4:2 E5:2", "A4:2 C5:2 E5:4",
      "F5:2 A5:2 C6:2 A5:2", "G5:2 D5:2 F5:2 D5:2", "E5:2 D5:2 C5:4", "C5:4 -:4",
    ],
    lead: { wave: "triangle", vol: 0.16 },
    bass: { wave: "triangle", vol: 0.15, pattern: [[0, 3, 0], [4, 3, 7]] },
    arp: { wave: "square", vol: 0.022, octave: 4, pattern: [0, 2, 1, 2, 3, 2, 1, 2] },
  },
  /** Deep Forest and Eastern Plains: a minor-key travelling tune. */
  wild: {
    bpm: 112, cutoff: 2400,
    chords: "Am Am G G F F G E  Am C G D F G Am Am",
    melody: [
      "A4:3 B4:1 C5:2 E5:2", "C5:2 B4:2 A4:4", "G4:3 A4:1 B4:2 D5:2", "B4:2 A4:2 G4:4",
      "A4:2 C5:2 F5:3 E5:1", "D5:2 C5:2 A4:4", "B4:2 D5:2 G5:3 F5:1", "E5:4 G#4:2 B4:2",
      "C5:3 B4:1 A4:2 E5:2", "E5:3 D5:1 C5:2 G5:2", "D5:3 C5:1 B4:2 G4:2", "A4:2 D5:2 F#5:4",
      "F5:2 E5:1 F5:1 A5:2 F5:2", "G5:2 F5:1 G5:1 B5:4", "A5:2 E5:2 C5:2 E5:2", "A4:6 -:2",
    ],
    lead: { wave: "square", vol: 0.055 },
    bass: { wave: "triangle", vol: 0.17, pattern: [[0, 2, 0], [3, 1, 0], [4, 2, 7], [6, 2, 0]] },
    arp: { wave: "triangle", vol: 0.05, octave: 4, pattern: [0, 1, 2, 1, 0, 1, 2, 1] },
    drums: { vol: 0.07, kick: "x...x...", snare: "........", hat: "..x...xx" },
  },
  /** Limestone Cavern: slow, sparse and low. */
  cave: {
    bpm: 72, cutoff: 1500,
    chords: "Dm Dm Bb A Dm Gm Bb A",
    melody: [
      "D5:4 F5:2 E5:2", "D5:6 -:2", "Bb4:4 D5:2 F5:2", "E5:4 C#5:4",
      "A5:4 G5:2 F5:2", "G5:3 F5:1 D5:4", "F5:2 D5:2 Bb4:4", "A4:6 -:2",
    ],
    lead: { wave: "sine", vol: 0.12 },
    bass: { wave: "triangle", vol: 0.18, pattern: [[0, 7, 0]] },
    arp: { wave: "sine", vol: 0.045, octave: 4, pattern: [null, null, 2, null, 3, null, 1, null] },
  },
  /** Wild encounters. */
  battle: {
    bpm: 152, cutoff: 3200,
    chords: "Em Em C D Em Em C B  G D Em C Am B Em B7",
    melody: [
      "E5:1 E5:1 G5:1 E5:1 B5:2 A5:1 G5:1", "F#5:1 G5:1 E5:2 B4:2 E5:2", "C5:1 E5:1 G5:2 E5:1 G5:1 C6:2", "A5:1 F#5:1 D5:2 F#5:2 A5:2",
      "B5:2 A5:1 G5:1 E5:2 G5:2", "F#5:1 G5:1 F#5:1 E5:1 B4:4", "C5:2 E5:2 G5:2 E5:2", "D#5:2 F#5:2 B5:4",
      "G5:3 B5:1 D6:2 B5:2", "A5:3 F#5:1 D5:2 F#5:2", "G5:3 F#5:1 E5:2 B4:2", "C5:2 E5:2 G5:4",
      "A5:2 G5:1 E5:1 C5:2 E5:2", "F#5:2 D#5:2 B4:2 D#5:2", "E5:2 G5:1 F#5:1 E5:4", "F#5:2 A5:2 B5:4",
    ],
    lead: { wave: "square", vol: 0.06 },
    bass: { wave: "triangle", vol: 0.19, pattern: [[0, 1, 0], [1, 1, 0], [2, 1, 12], [3, 1, 0], [4, 1, 0], [5, 1, 0], [6, 1, 12], [7, 1, 7]] },
    arp: { wave: "square", vol: 0.018, octave: 4, pattern: [0, 1, 2, 3, 2, 1, 0, 1] },
    drums: { vol: 0.11, kick: "x..xx...", snare: "..x...x.", hat: "xxxxxxxx" },
  },
  /** Boss fights: faster, lower and harsher. */
  boss: {
    bpm: 164, cutoff: 3000,
    chords: "Cm Cm Ab G Cm Bb Ab G  Fm Cm Ab Eb Fm G Cm G7",
    melody: [
      "C5:2 Eb5:1 D5:1 C5:2 G5:2", "Ab5:1 G5:1 F5:1 Eb5:1 D5:2 C5:2", "C5:2 Eb5:2 Ab5:3 G5:1", "G5:2 F5:1 D5:1 B4:4",
      "C6:2 Bb5:1 G5:1 Eb5:2 G5:2", "F5:2 D5:2 Bb5:4", "Ab5:2 G5:1 Eb5:1 C5:2 Eb5:2", "D5:2 G5:2 B5:4",
      "F5:3 Ab5:1 C6:4", "Eb5:3 G5:1 C6:4", "C6:2 Bb5:1 Ab5:1 Eb5:4", "G5:2 Bb5:2 Eb5:4",
      "F5:1 G5:1 Ab5:2 F5:2 C5:2", "G5:1 Ab5:1 G5:2 D5:2 B4:2", "C5:2 G5:2 Eb5:2 C5:2", "D5:2 F5:2 G5:4",
    ],
    lead: { wave: "sawtooth", vol: 0.065 },
    bass: { wave: "square", vol: 0.085, pattern: [[0, 1, 0], [1, 1, 0], [2, 1, 0], [3, 1, 12], [4, 1, 0], [5, 1, 0], [6, 1, 12], [7, 1, 10]] },
    arp: { wave: "triangle", vol: 0.05, octave: 3, pattern: [0, 2, 3, 2, 0, 2, 3, 2] },
    drums: { vol: 0.13, kick: "x.xx..x.", snare: "..x...x.", hat: "x.x.x.xx" },
  },
} satisfies Record<string, Track>;

export type TrackName = keyof typeof TRACKS;

// ── Compiling ─────────────────────────────────────────────────────────────────

export interface Note { at: number; len: number; vol: number; wave: OscillatorType; freq: number }
export interface Drum { at: number; vol: number; drum: "kick" | "snare" | "hat" }
export interface CompiledTrack { events: (Note | Drum)[]; units: number; unitSeconds: number; cutoff: number }

const SEMITONE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function pitchClass(letter: string, accidental: string): number {
  return SEMITONE[letter] + (accidental === "#" ? 1 : accidental === "b" ? -1 : 0);
}

const freqOf = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

/** "F#5" -> MIDI number (C4 = 60). */
export function parseNote(name: string): number {
  const m = /^([A-G])([#b]?)(\d)$/.exec(name);
  if (!m) throw new Error(`Bad note: ${name}`);
  return pitchClass(m[1], m[2]) + 12 * (Number(m[3]) + 1);
}

/** Chord name -> root pitch class and the semitone offsets of its tones. */
export function parseChord(name: string): { root: number; tones: number[] } {
  const m = /^([A-G])([#b]?)(m?)(7?)$/.exec(name);
  if (!m) throw new Error(`Bad chord: ${name}`);
  return { root: (pitchClass(m[1], m[2]) + 12) % 12, tones: [0, m[3] ? 3 : 4, 7, ...(m[4] ? [10] : [])] };
}

export function compileTrack(name: TrackName): CompiledTrack {
  const t: Track = TRACKS[name];
  const chords = t.chords.trim().split(/\s+/).map(parseChord);
  if (chords.length !== t.melody.length) throw new Error(`${name}: ${chords.length} chords, ${t.melody.length} melody bars`);
  const events: (Note | Drum)[] = [];

  chords.forEach((chord, bar) => {
    const start = bar * UNITS_PER_BAR;
    let u = 0;
    for (const token of t.melody[bar].split(" ")) {
      const [note, units] = token.split(":");
      if (note !== "-") events.push({ at: start + u, len: Number(units), vol: t.lead.vol, wave: t.lead.wave, freq: freqOf(parseNote(note)) });
      u += Number(units);
    }
    if (u !== UNITS_PER_BAR) throw new Error(`${name}: melody bar ${bar + 1} has ${u} units`);

    const bassRoot = 36 + chord.root; // C2..B2
    for (const [at, len, up] of t.bass.pattern) events.push({ at: start + at, len, vol: t.bass.vol, wave: t.bass.wave, freq: freqOf(bassRoot + up) });

    const arp = t.arp;
    arp?.pattern.forEach((step, i) => {
      if (step === null) return;
      const midi = 12 * (arp.octave + 1) + chord.root + (step === 3 ? 12 : chord.tones[step]);
      events.push({ at: start + i, len: 1, vol: arp.vol, wave: arp.wave, freq: freqOf(midi) });
    });

    if (t.drums) {
      for (const drum of ["kick", "snare", "hat"] as const) {
        [...t.drums[drum]].forEach((c, i) => { if (c === "x") events.push({ at: start + i, vol: t.drums!.vol, drum }); });
      }
    }
  });

  events.sort((a, b) => a.at - b.at);
  return { events, units: chords.length * UNITS_PER_BAR, unitSeconds: 30 / t.bpm, cutoff: t.cutoff };
}

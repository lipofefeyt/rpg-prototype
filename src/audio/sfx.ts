/**
 * Sound effects, synthesised in code (no audio files, no Phaser dependency). Each effect is a
 * few chiptune voices - a waveform sliding from one pitch to another under a decaying envelope -
 * mixed to mono samples by renderSfx(). Playback lives in audio/sound.ts.
 */

type Wave = "square" | "pulse" | "tri" | "sine" | "noise";

interface Voice {
  wave: Wave;
  /** Pitch in Hz, or [start, end] for a slide. For noise: how often the random value changes. */
  f: number | [number, number];
  /** Start time and length in seconds. */
  at?: number;
  len: number;
  /** Level relative to the other voices of the effect (default 1). */
  vol?: number;
  /** Fade-in seconds (default 0.003, just enough to avoid a click). */
  attack?: number;
  /** Decay shape: higher dies away faster (default 1.5). */
  decay?: number;
}

interface Sfx { peak: number; voices: Voice[] }

/** Notes of a tune, `step` seconds apart, each ringing for `len`. */
function tune(wave: Wave, notes: number[], step: number, len: number, opts: Partial<Voice> = {}): Voice[] {
  return notes.map((f, i) => ({ wave, f, at: (opts.at ?? 0) + i * step, len: i === notes.length - 1 ? len * 2 : len, vol: opts.vol, attack: opts.attack, decay: opts.decay }));
}

const C4 = 261.6, G4 = 392, A4 = 440, C5 = 523.3, D5 = 587.3, E5 = 659.3, G5 = 784, A5 = 880, C6 = 1046.5, E6 = 1318.5, G6 = 1568;

export const SFX = {
  // Interface
  move:       { peak: 0.10, voices: [{ wave: "square", f: 620, len: 0.035 }] },
  select:     { peak: 0.16, voices: tune("square", [E5, A5], 0.045, 0.06) },
  back:       { peak: 0.14, voices: tune("square", [A5 / 2, E5 / 2], 0.045, 0.055) },
  denied:     { peak: 0.16, voices: tune("pulse", [165, 139], 0.08, 0.08) },
  text:       { peak: 0.045, voices: [{ wave: "tri", f: 520, len: 0.022 }] },
  coin:       { peak: 0.17, voices: tune("square", [988, E6], 0.065, 0.12) },
  equip:      { peak: 0.20, voices: [{ wave: "noise", f: [9000, 3000], len: 0.07, vol: 0.6 }, { wave: "tri", f: [900, 1250], at: 0.03, len: 0.16 }, { wave: "sine", f: 2480, at: 0.03, len: 0.24, vol: 0.4 }] },
  heal:       { peak: 0.18, voices: tune("tri", [C5, E5, G5, C6], 0.07, 0.16, { attack: 0.01 }) },

  // World
  door:       { peak: 0.16, voices: [{ wave: "noise", f: [700, 2600], len: 0.32, attack: 0.12, decay: 1 }] },
  encounter:  { peak: 0.24, voices: [...tune("square", [G4, C5, G4, C5, E5, G5], 0.06, 0.07), { wave: "noise", f: [6000, 900], at: 0.34, len: 0.2, vol: 0.5 }] },
  quest:      { peak: 0.18, voices: tune("pulse", [G5, C6], 0.11, 0.17) },
  questDone:  { peak: 0.22, voices: [...tune("square", [C5, E5, G5, C6], 0.1, 0.16), ...tune("tri", [C4, G4], 0.2, 0.3)] },
  rest:       { peak: 0.18, voices: tune("sine", [G5, E5, C5, G4], 0.2, 0.42, { attack: 0.03 }) },

  // Battle
  swing:      { peak: 0.13, voices: [{ wave: "noise", f: [2500, 9000], len: 0.12, attack: 0.05 }] },
  cast:       { peak: 0.15, voices: [{ wave: "tri", f: [330, 1400], len: 0.3, attack: 0.05, decay: 0.7 }, { wave: "square", f: [660, 2800], len: 0.3, vol: 0.2, attack: 0.08, decay: 0.7 }] },
  hit:        { peak: 0.30, voices: [{ wave: "noise", f: [5000, 700], len: 0.15 }, { wave: "tri", f: [220, 60], len: 0.14 }] },
  hitStrong:  { peak: 0.40, voices: [{ wave: "noise", f: [8000, 400], len: 0.3 }, { wave: "tri", f: [260, 40], len: 0.28, vol: 1.2 }, { wave: "square", f: [880, 110], len: 0.12, vol: 0.4 }] },
  hitWeak:    { peak: 0.18, voices: [{ wave: "noise", f: [1800, 500], len: 0.08 }, { wave: "tri", f: [180, 90], len: 0.08 }] },
  miss:       { peak: 0.12, voices: [{ wave: "noise", f: [7000, 2000], len: 0.18, attack: 0.03 }] },
  buff:       { peak: 0.17, voices: tune("pulse", [A4, D5, A5], 0.06, 0.11) },
  debuff:     { peak: 0.17, voices: tune("pulse", [A4, 349.2, 277.2], 0.07, 0.12) },
  faint:      { peak: 0.22, voices: [{ wave: "square", f: [520, 65], len: 0.5, decay: 1 }] },
  sendIn:     { peak: 0.16, voices: [{ wave: "tri", f: [260, 780], len: 0.18, decay: 1 }] },
  flee:       { peak: 0.15, voices: [0, 1, 2, 3].map(i => ({ wave: "noise" as Wave, f: 1800 + i * 500, at: i * 0.07, len: 0.05 })) },
  roar:       { peak: 0.36, voices: [{ wave: "square", f: [120, 48], len: 0.75, attack: 0.05, decay: 0.8 }, { wave: "pulse", f: [127, 45], len: 0.75, vol: 0.7, attack: 0.05, decay: 0.8 }, { wave: "noise", f: [1500, 300], len: 0.65, vol: 0.8, attack: 0.08 }] },
  charm:      { peak: 0.16, voices: [{ wave: "sine", f: [1800, 420], len: 0.34, attack: 0.02, decay: 0.8 }, { wave: "tri", f: [2400, 560], len: 0.34, vol: 0.4, decay: 0.8 }] },
  wobble:     { peak: 0.17, voices: tune("tri", [330, 262], 0.09, 0.08) },
  brokeFree:  { peak: 0.24, voices: [{ wave: "noise", f: [9000, 1500], len: 0.2 }, { wave: "square", f: [300, 900], len: 0.12, vol: 0.5 }] },
  tamed:      { peak: 0.22, voices: tune("square", [G5, C6, E6, G6], 0.09, 0.16) },
  victory:    { peak: 0.20, voices: tune("square", [C5, C5, G5], 0.09, 0.11) },
  bossVictory:{ peak: 0.25, voices: [...tune("square", [G4, C5, E5, G5, E5, G5, C6], 0.12, 0.17), ...tune("tri", [C4, G4 / 2, C4], 0.28, 0.3)] },
  levelUp:    { peak: 0.22, voices: tune("pulse", [C5, D5, E5, G5, C6], 0.065, 0.13) },
  defeat:     { peak: 0.20, voices: tune("tri", [E5, D5, C5, A4 / 2], 0.2, 0.3, { attack: 0.01 }) },
} satisfies Record<string, Sfx>;

export type SfxName = keyof typeof SFX;

function wave(kind: Wave, phase: number): number {
  const p = phase - Math.floor(phase);
  switch (kind) {
    case "square": return p < 0.5 ? 1 : -1;
    case "pulse":  return p < 0.25 ? 1.5 : -0.5; // 25% duty, balanced around zero
    case "tri":    return 1 - 4 * Math.abs(p - 0.5);
    default:       return Math.sin(p * Math.PI * 2);
  }
}

/** Renders an effect to mono samples in -1..1; the loudest sample equals the effect's `peak`. */
export function renderSfx(name: SfxName, sampleRate: number): Float32Array<ArrayBuffer> {
  const { peak, voices }: Sfx = SFX[name];
  const out = new Float32Array(Math.ceil(Math.max(...voices.map(v => (v.at ?? 0) + v.len)) * sampleRate));
  let seed = 0x2545f491;
  for (const v of voices) {
    const [f0, f1] = Array.isArray(v.f) ? v.f : [v.f, v.f];
    const start = Math.round((v.at ?? 0) * sampleRate), n = Math.min(Math.floor(v.len * sampleRate), out.length - start);
    const attack = v.attack ?? 0.003;
    let phase = v.wave === "tri" ? 0.25 : 0, held = 0, cell = -1;
    for (let i = 0; i < n; i++) {
      const p = i / n;
      phase += (f0 * Math.pow(f1 / f0, p)) / sampleRate;
      let s: number;
      if (v.wave === "noise") {
        if (Math.floor(phase) !== cell) {
          cell = Math.floor(phase);
          seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
          held = (seed >>> 0) / 0x80000000 - 1;
        }
        s = held;
      } else s = wave(v.wave, phase);
      out[start + i] += s * Math.min(1, i / sampleRate / attack) * Math.pow(1 - p, v.decay ?? 1.5) * (v.vol ?? 1);
    }
  }
  let max = 0;
  for (const s of out) max = Math.max(max, Math.abs(s));
  for (let i = 0; i < out.length; i++) out[i] *= peak / (max || 1);
  return out;
}

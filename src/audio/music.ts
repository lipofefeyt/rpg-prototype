import type Phaser from "phaser";
import { Preferences } from "@capacitor/preferences";
import { UNITS_PER_BAR, compileTrack, type CompiledTrack, type Drum, type Note, type TrackName } from "@/audio/tracks";
import { webAudio } from "@/audio/sound";

/**
 * Plays the looping background tracks with Web Audio oscillators. Notes are queued a fraction of a
 * second ahead on the audio clock, so timing stays steady when the game drops frames, and the
 * queue simply waits while the audio context is locked or suspended.
 */

const SETTING_KEY = "musicOn";
const LOOKAHEAD_S = 0.35;
const TICK_MS = 90;
const FADE_S = 0.35;
/** Overall level; keeps the tunes under the sound effects. */
const MUSIC_VOLUME = 0.5;

interface Player { name: TrackName; track: CompiledTrack; bus: GainNode; filter: BiquadFilterNode; index: number; loopStart: number; timer: number }

let musicOn = true;
let wanted: TrackName | null = null;
let player: Player | null = null;
/** Bar each track had reached when it was last interrupted, so a battle doesn't restart the zone's tune. */
const resumeBar = new Map<TrackName, number>();
const compiled = new Map<TrackName, CompiledTrack>();

let noise: AudioBuffer | null = null;
function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  if (!noise || noise.sampleRate !== ctx.sampleRate) {
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.25), ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  return noise;
}

/** Queues one melodic note or drum hit at audio time `when`. */
export function scheduleEvent(ctx: BaseAudioContext, out: AudioNode, ev: Note | Drum, when: number, unitSeconds: number): void {
  const gain = ctx.createGain();
  gain.connect(out);
  const g = gain.gain;
  let source: OscillatorNode | AudioBufferSourceNode;
  let end: number;

  if ("drum" in ev && ev.drum !== "kick") {
    const length = ev.drum === "snare" ? 0.13 : 0.035;
    source = ctx.createBufferSource();
    source.buffer = noiseBuffer(ctx);
    g.setValueAtTime(ev.vol * (ev.drum === "snare" ? 0.9 : 0.3), when);
    g.exponentialRampToValueAtTime(0.0005, when + length);
    end = when + length;
  } else {
    const osc = ctx.createOscillator();
    source = osc;
    if ("drum" in ev) {
      osc.type = "sine";
      osc.frequency.setValueAtTime(150, when);
      osc.frequency.exponentialRampToValueAtTime(45, when + 0.12);
      g.setValueAtTime(ev.vol * 1.8, when);
      g.exponentialRampToValueAtTime(0.0005, when + 0.16);
      end = when + 0.16;
    } else {
      osc.type = ev.wave;
      osc.frequency.setValueAtTime(ev.freq, when);
      const length = ev.len * unitSeconds * 0.94;
      g.setValueAtTime(0, when);
      g.linearRampToValueAtTime(ev.vol, when + 0.012);
      g.linearRampToValueAtTime(ev.vol * 0.6, when + length * 0.6);
      g.linearRampToValueAtTime(0, when + length);
      end = when + length;
    }
  }
  source.connect(gain);
  source.onended = () => gain.disconnect();
  source.start(when);
  source.stop(end + 0.02);
}

function tick(ctx: AudioContext, p: Player): void {
  const { events, units, unitSeconds } = p.track;
  for (;;) {
    if (p.index >= events.length) { p.index = 0; p.loopStart += units * unitSeconds; }
    const when = p.loopStart + events[p.index].at * unitSeconds;
    if (when > ctx.currentTime + LOOKAHEAD_S) return;
    // Fell behind (the timer was throttled): slide the tune along instead of playing a burst of notes.
    if (when < ctx.currentTime - 0.05) { p.loopStart += ctx.currentTime + 0.05 - when; continue; }
    scheduleEvent(ctx, p.bus, events[p.index], when, unitSeconds);
    p.index++;
  }
}

function stop(ctx: AudioContext): void {
  if (!player) return;
  const p = player;
  player = null;
  window.clearInterval(p.timer);
  const played = Math.max(0, ctx.currentTime - p.loopStart) / p.track.unitSeconds;
  resumeBar.set(p.name, Math.floor(played / UNITS_PER_BAR) % (p.track.units / UNITS_PER_BAR));
  p.bus.gain.cancelScheduledValues(ctx.currentTime);
  p.bus.gain.setTargetAtTime(0, ctx.currentTime, FADE_S / 4);
  window.setTimeout(() => { p.bus.disconnect(); p.filter.disconnect(); }, FADE_S * 1000 + 400);
}

function start(manager: Phaser.Sound.WebAudioSoundManager, name: TrackName): void {
  const ctx = manager.context;
  let track = compiled.get(name);
  if (!track) { track = compileTrack(name); compiled.set(name, track); }

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = track.cutoff;
  filter.connect(manager.destination);
  const bus = ctx.createGain();
  bus.gain.value = MUSIC_VOLUME;
  bus.connect(filter);

  // Battle themes always open from the top; zone tunes carry on from the bar they were in.
  const bar = name === "battle" || name === "boss" ? 0 : resumeBar.get(name) ?? 0;
  const from = bar * UNITS_PER_BAR;
  const p: Player = {
    name, track, bus, filter,
    index: track.events.findIndex(e => e.at >= from),
    loopStart: ctx.currentTime + 0.12 - from * track.unitSeconds,
    timer: window.setInterval(() => tick(ctx, p), TICK_MS),
  };
  player = p;
  tick(ctx, p);
}

function sync(game: Phaser.Game): void {
  const manager = webAudio(game);
  if (!manager) return;
  const target = musicOn ? wanted : null;
  if (target === (player?.name ?? null)) return;
  stop(manager.context);
  if (target) start(manager, target);
}

/** Switches to a track (null = silence). Asking for the one already playing changes nothing. */
export function playMusic(scene: Phaser.Scene, name: TrackName | null): void {
  wanted = name;
  sync(scene.game);
}

export function isMusicOn(): boolean {
  return musicOn;
}

export function setMusicOn(game: Phaser.Game, on: boolean): void {
  musicOn = on;
  sync(game);
  Preferences.set({ key: SETTING_KEY, value: on ? "1" : "0" }).catch(() => { /* best effort */ });
}

/** Applies the stored on/off choice (default on). */
export async function loadMusicSetting(): Promise<void> {
  const { value } = await Preferences.get({ key: SETTING_KEY });
  musicOn = value !== "0";
}

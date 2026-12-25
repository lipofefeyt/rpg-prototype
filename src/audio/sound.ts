import type Phaser from "phaser";
import { Preferences } from "@capacitor/preferences";
import { SFX, renderSfx, type SfxName } from "@/audio/sfx";

/**
 * Plays the synthesised effects through Phaser's sound manager, which already handles unlocking
 * audio on the first touch and suspending it while the app is in the background.
 */

const SETTING_KEY = "soundOn"; // kept apart from the save, so NEW GAME doesn't reset it
const MIN_GAP_MS = 30;         // the same effect twice within this is one sound

// Tracked here because Phaser's `sound.mute` still reads the old value right after it is set
// (the change is scheduled on the audio thread).
let soundOn = true;

const buffers = new Map<SfxName, AudioBuffer>();
const lastPlayed = new Map<SfxName, number>();

function webAudio(game: Phaser.Game): Phaser.Sound.WebAudioSoundManager | null {
  const manager = game.sound;
  return "context" in manager && "destination" in manager ? (manager as Phaser.Sound.WebAudioSoundManager) : null;
}

function bufferFor(context: AudioContext, name: SfxName): AudioBuffer {
  let buffer = buffers.get(name);
  if (!buffer) {
    const samples = renderSfx(name, context.sampleRate);
    buffer = context.createBuffer(1, samples.length, context.sampleRate);
    buffer.copyToChannel(samples, 0);
    buffers.set(name, buffer);
  }
  return buffer;
}

/** Synthesises every effect ahead of time, one per tick, so none causes a hitch on first use. */
export function prepareSfx(game: Phaser.Game): void {
  const context = webAudio(game)?.context;
  if (!context) return;
  const names = Object.keys(SFX) as SfxName[];
  const next = () => {
    const name = names.shift();
    if (!name) return;
    bufferFor(context, name);
    setTimeout(next, 30);
  };
  next();
}

/** Fire and forget. Does nothing if audio is off, still locked or unavailable. */
export function playSfx(scene: Phaser.Scene, name: SfxName): void {
  const manager = webAudio(scene.game);
  if (!manager || !soundOn || manager.context.state !== "running") return;

  const now = performance.now();
  if (now - (lastPlayed.get(name) ?? -Infinity) < MIN_GAP_MS) return;
  lastPlayed.set(name, now);

  const source = manager.context.createBufferSource();
  source.buffer = bufferFor(manager.context, name);
  source.connect(manager.destination);
  source.start();
}

export function isSoundOn(): boolean {
  return soundOn;
}

export function setSoundOn(game: Phaser.Game, on: boolean): void {
  soundOn = on;
  game.sound.mute = !on;
  Preferences.set({ key: SETTING_KEY, value: on ? "1" : "0" }).catch(() => { /* best effort */ });
}

/** Applies the stored on/off choice (default on). */
export async function loadSoundSetting(game: Phaser.Game): Promise<void> {
  const { value } = await Preferences.get({ key: SETTING_KEY });
  soundOn = value !== "0";
  game.sound.mute = !soundOn;
}

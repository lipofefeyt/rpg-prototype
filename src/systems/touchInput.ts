import type Phaser from "phaser";
import type { Direction } from "@/types";

/**
 * Shared touch-input state, held in the Phaser game registry so the
 * TouchControls overlay (drawn in UIScene) and the scenes that consume
 * input (WorldScene) can read/write the same object without a direct
 * scene reference. Mirrors the registry-backed pattern in playerState.ts.
 *
 * dirs and run are held state, read every frame like a keyboard key's isDown.
 * The rest is one-shot: TouchControls sets it, and the reader must clear it
 * after consuming it (mirrors Phaser.Input.Keyboard.JustDown's
 * single-frame-true semantics, which a plain field can't replicate on its own
 * without an owner to reset it).
 */
export interface TouchState {
  /** Where the stick points: its main direction, then the other one if it is held diagonally. */
  dirs: Direction[];
  /** The stick is pushed far out. */
  run: boolean;
  actionPressed: boolean;
  menuPressed: boolean;
  /** A short tap on the world itself, in canvas px. */
  tap: { x: number; y: number } | null;
}

export function getTouchState(game: Phaser.Game): TouchState {
  let state = game.registry.get("touchState") as TouchState | undefined;
  if (!state) {
    state = { dirs: [], run: false, actionPressed: false, menuPressed: false, tap: null };
    game.registry.set("touchState", state);
  }
  return state;
}

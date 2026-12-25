import type Phaser from "phaser";
import { WORLD_K } from "@/config";
import type { Direction } from "@/types";

/**
 * People and bosses as they appear in the world: public/sprites/world/<name>.png, built by
 * scripts/sprites/build.py. Each sheet has a row per direction and 10 columns: standing, the
 * 8 steps of the walk, and standing while breathing in.
 */
const FRAME = 64;
const COLS = 10;
const STEPS = 8;
const BREATH = COLS - 1;
const ROW: Record<Direction, number> = { up: 0, left: 1, down: 2, right: 3 };
/** Height of the feet in a frame; use as origin with the sprite placed where the feet stand. */
export const FEET_Y = 62 / FRAME;

const NAMES = [
  "knight", "mage", "ranger",
  "elder", "guard", "innkeeper", "merchant", "miner", "innkeeper2", "fisherman", "sailor", "hermit", "smith", "innkeeper3", "scout",
  "warden", "briarqueen", "grukk",
];
const HERO_SHEETS: Record<number, string> = { 1: "ranger", 4: "mage", 7: "knight" };

/** Canvas pixels per art pixel in the overworld: whole numbers only, so the art stays even and sharp. */
const CHAR_K = Math.max(1, Math.round(WORLD_K * 0.6));
export const CHAR_SCALE = CHAR_K / WORLD_K;
export const BOSS_SCALE = (CHAR_K + 1) / WORLD_K;

export const worldSheet = (name: string) => `world-${name}`;
/** The sheet of the class the player chose. */
export const heroSheet = (speciesId: number) => worldSheet(HERO_SHEETS[speciesId] ?? "mage");

export function loadWorldSprites(scene: Phaser.Scene): void {
  for (const n of NAMES) scene.load.spritesheet(worldSheet(n), `sprites/world/${n}.png`, { frameWidth: FRAME, frameHeight: FRAME });
}

export const standFrame = (dir: Direction) => ROW[dir] * COLS;
/** The walk frame after [px] logical px of walking: one full cycle (two steps) covers two tiles. */
export const walkFrame = (dir: Direction, px: number) => ROW[dir] * COLS + 1 + (Math.floor(px / 4) % STEPS);

/** Standing still, breathing slowly. Everyone gets their own pace so a crowd doesn't move in step. */
export function playStanding(scene: Phaser.Scene, sprite: Phaser.GameObjects.Sprite, dir: Direction): void {
  const key = `${sprite.texture.key}-stand-${dir}`;
  if (!scene.anims.exists(key)) {
    const base = standFrame(dir);
    scene.anims.create({
      key, repeat: -1,
      frames: [
        { key: sprite.texture.key, frame: base, duration: 900 },
        { key: sprite.texture.key, frame: base + BREATH, duration: 700 },
      ],
    });
  }
  sprite.play({ key, timeScale: 0.85 + Math.random() * 0.3 }, true);
}

/** Walking on the spot (class selection). */
export function playWalking(scene: Phaser.Scene, sprite: Phaser.GameObjects.Sprite, dir: Direction): void {
  const key = `${sprite.texture.key}-walk-${dir}`;
  if (!scene.anims.exists(key)) {
    const base = standFrame(dir);
    scene.anims.create({
      key, repeat: -1, frameRate: 11,
      frames: scene.anims.generateFrameNumbers(sprite.texture.key, { start: base + 1, end: base + STEPS }),
    });
  }
  sprite.play(key, true);
}

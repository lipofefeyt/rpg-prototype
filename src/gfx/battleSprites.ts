import type Phaser from "phaser";
import { SCREEN_K } from "@/config";
import BATTLE_ART from "@/data/battleArt.json";

/**
 * Fighters in battle: public/sprites/battle/<speciesId>.png, one row of frames facing right (idle
 * frames, then attack frames), built with their measurements by scripts/sprites/build.py.
 */
interface BattleArt {
  w: number; h: number;       // frame size
  idle: number; attack: number;
  hit: number;                // attack frame in which the blow lands
  fps: number;                // of the idle frames
  px: number;                 // size of its pixels relative to a person's
  feet: number;               // where the ground is, from the top of the frame (below it for what flies)
  bodyW: number; bodyH: number;
}
const ART = BATTLE_ART as Record<string, BattleArt>;

/** Canvas pixels per art pixel for a person in battle. */
const BATTLE_K = Math.max(1, Math.round((SCREEN_K * 4) / 3));

export const BATTLE_SPECIES = Object.keys(ART).map(Number);
const keyOf = (speciesId: number) => `battle-${speciesId}`;

export function loadBattleSprites(scene: Phaser.Scene): void {
  for (const [id, a] of Object.entries(ART)) {
    scene.load.spritesheet(keyOf(Number(id)), `sprites/battle/${id}.png`, { frameWidth: a.w, frameHeight: a.h });
  }
}

function ensureAnims(scene: Phaser.Scene, speciesId: number): void {
  const key = keyOf(speciesId), a = ART[speciesId];
  if (scene.anims.exists(`${key}-idle`)) return;
  const frames = (start: number, end: number) => scene.anims.generateFrameNumbers(key, { start, end });
  scene.anims.create({ key: `${key}-idle`, frames: frames(0, a.idle - 1), frameRate: a.fps, repeat: -1 });
  scene.anims.create({ key: `${key}-swing`, frames: frames(a.idle, a.idle + a.hit) });
  scene.anims.create({ key: `${key}-recover`, frames: frames(a.idle + a.hit, a.idle + a.attack - 1) });
}

/** Turns [sprite] into the given species, at the right size and with its feet on the sprite's position. */
export function setFighter(scene: Phaser.Scene, sprite: Phaser.GameObjects.Sprite, speciesId: number): void {
  const a = ART[speciesId];
  if (!a) throw new Error(`setFighter: no battle art for species ${speciesId}`);
  ensureAnims(scene, speciesId);
  sprite.anims.stop();
  sprite.setTexture(keyOf(speciesId), 0)
    .setOrigin(0.5, a.feet / a.h)
    .setScale(Math.max(1, Math.round(BATTLE_K * a.px)) / SCREEN_K);
}

/** The Ranger lets arrows fly instead of running up to the enemy. */
export const shootsFromAfar = (speciesId: number) => speciesId === 1;

/** Width of the species' body on screen in logical px, for its shadow. */
export const fighterWidth = (sprite: Phaser.GameObjects.Sprite, speciesId: number) => ART[speciesId].bodyW * sprite.scaleX;

/** Middle of the body, whatever the empty space in its frame (what flies stands clear of the ground). */
export const middleY = (sprite: Phaser.GameObjects.Sprite) => sprite.y + (0.5 - sprite.originY) * sprite.displayHeight;

export function playFighterAnim(sprite: Phaser.GameObjects.Sprite, part: "idle" | "swing" | "recover", duration?: number): void {
  const key = `${sprite.texture.key}-${part}`;
  sprite.play(duration ? { key, duration } : key);
}
